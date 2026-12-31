import { Injectable } from '@angular/core';
import { Family } from '../models/family.model';
import { Person } from '../models/person.model';
import { Relationship, RelationshipType } from '../models/relationship.model';
import { IndexedDbService } from './indexed-db.service';

export interface StoredFamilyMember {
  id: string;
  name: string;
  gender?: Person['gender'];
  initials: string;
  tone: 'lavender' | 'peach' | 'mint' | 'blue';
}
export interface DeletedFamilyMemberSnapshot {
  person: Person;
  relationships: Relationship[];
}
export interface StoredRelationship {
  id: string;
  fromPersonId: string;
  toPersonId: string;
  type: RelationshipType;
  verification: 'unverified' | 'verified';
  sourceNote?: string;
}
const FAMILY_ID = 'rao-family';
const TONES: StoredFamilyMember['tone'][] = ['lavender', 'peach', 'mint', 'blue'];

@Injectable({ providedIn: 'root' })
export class FamilyTreeRepository {
  constructor(private readonly database: IndexedDbService) {}

  async loadMembers(): Promise<StoredFamilyMember[]> {
    const [families, people] = await Promise.all([
      this.database.getAll<Family>('families'),
      this.database.getAll<Person>('people')
    ]);
    if (!families.some((family) => family.id === FAMILY_ID)) {
      const now = new Date().toISOString();
      await this.database.put('families', {
        id: FAMILY_ID, name: 'Rao family', description: 'Private family tree',
        createdAt: now, updatedAt: now
      } satisfies Family);
    }
    let familyPeople = people.filter((person) => person.familyId === FAMILY_ID);
    if (familyPeople.length === 0) {
      const seed = this.createInitialPeople();
      for (const person of seed) await this.database.put('people', person);
      familyPeople = seed;
    }
    const seedGenders: Record<string, Person['gender']> = { p1: 'male', p2: 'female', p3: 'male', p4: 'female', p6: 'female' };
    for (const person of familyPeople) {
      const gender = seedGenders[person.id];
      if (gender && person.gender === 'unknown') {
        const updated = { ...person, gender, updatedAt: new Date().toISOString() };
        await this.database.put('people', updated);
        Object.assign(person, updated);
      }
    }
    const savedRelationships = await this.database.getAll<Relationship>('relationships');
    const obsoleteSeedSiblingLink = savedRelationships.find((relationship) =>
      relationship.familyId === FAMILY_ID &&
      relationship.id === 'rel-p5-p6-guardian-child');
    if (obsoleteSeedSiblingLink) {
      await this.database.delete('relationships', obsoleteSeedSiblingLink.id);
    }
    if (!savedRelationships.some((relationship) => relationship.familyId === FAMILY_ID)) {
      await this.seedRelationships();
    }
    return familyPeople.map((person, index) => this.toMember(person, index));
  }

  async loadRelationships(): Promise<StoredRelationship[]> {
    const relationships = await this.database.getAll<Relationship>('relationships');
    return relationships.filter((relationship) => relationship.familyId === FAMILY_ID)
      .map(({ id, fromPersonId, toPersonId, type, verification, sourceNote }) => ({ id, fromPersonId, toPersonId, type, verification, sourceNote }));
  }

  async addMember(
    member: StoredFamilyMember,
    selections: { motherId?: string; fatherId?: string; spouseIds?: string[] },
    gender: Person['gender'] = 'unknown'
  ): Promise<StoredRelationship[]> {
    const [people, families, savedRelationships] = await Promise.all([
      this.database.getAll<Person>('people'),
      this.database.getAll<Family>('families'),
      this.database.getAll<Relationship>('relationships')
    ]);
    if (!families.some(family => family.id === FAMILY_ID)) throw new Error('The family record is unavailable.');
    if (!member.name.trim() || people.some(person => person.id === member.id)) throw new Error('Enter a name and use a new person record.');
    const selected = [
      { id: selections.motherId, type: 'mother' },
      { id: selections.fatherId, type: 'father' },
      ...(selections.spouseIds ?? []).map(id => ({ id, type: 'spouse' as const }))
    ].filter((item): item is { id: string; type: 'mother' | 'father' | 'spouse' } => !!item.id);
    if (new Set(selected.map(item => item.id)).size !== selected.length) throw new Error('Choose a different person for each relationship.');
    for (const item of selected) {
      if (item.id === member.id) throw new Error('A person cannot be related to themselves.');
      if (!people.some(person => person.id === item.id && person.familyId === FAMILY_ID)) throw new Error('A selected family member could not be found.');
    }
    const now = new Date().toISOString();
    const person: Person = { id:member.id, familyId:FAMILY_ID, givenName:member.name, displayName:member.name, gender, createdAt:now, updatedAt:now };
    const relationships: Relationship[] = selected.map(item => ({
      id: globalThis.crypto?.randomUUID?.() ?? 'relationship-' + Date.now() + '-' + item.type,
      familyId: FAMILY_ID,
      fromPersonId: item.type === 'spouse' ? item.id : item.id,
      toPersonId: member.id,
      type: item.type === 'spouse' ? 'partner' : 'parent-child',
      verification: 'unverified',
      sourceRecordIds: [],
      createdAt: now,
      updatedAt: now
    }));
    for (const relationship of relationships) {
      const duplicate = savedRelationships.some(existing =>
        existing.familyId === FAMILY_ID &&
        existing.type === relationship.type &&
        ((existing.fromPersonId === relationship.fromPersonId && existing.toPersonId === relationship.toPersonId) ||
         (relationship.type === 'partner' && existing.fromPersonId === relationship.toPersonId && existing.toPersonId === relationship.fromPersonId))
      );
      if (duplicate) throw new Error('That relationship already exists.');
    }
    await this.database.addPersonAndRelationships(person, relationships);
    return relationships.map(({ id, fromPersonId, toPersonId, type, verification, sourceNote }) =>
      ({ id, fromPersonId, toPersonId, type, verification, sourceNote })
    );
  }

  async updateMemberDetails(memberId: string, name: string): Promise<StoredFamilyMember> {
    const trimmedName = name.trim();
    if (!trimmedName) throw new Error('A name is required.');
    const people = await this.database.getAll<Person>('people');
    const person = people.find(item => item.id === memberId && item.familyId === FAMILY_ID);
    if (!person) throw new Error('The family member could not be found.');
    const updated: Person = {...person,givenName:trimmedName,displayName:trimmedName,updatedAt:new Date().toISOString()};
    await this.database.put('people',updated);
    return this.toMember(updated,people.findIndex(item => item.id === memberId));
  }

  async updateRelationshipType(relationshipId: string, type: RelationshipType): Promise<StoredRelationship> {
    const [relationships, people] = await Promise.all([
      this.database.getAll<Relationship>('relationships'),
      this.database.getAll<Person>('people')
    ]);
    const current = relationships.find((item) => item.id === relationshipId && item.familyId === FAMILY_ID);
    if (!current) throw new Error('The relationship could not be found.');
    const from = people.find((person) => person.id === current.fromPersonId && person.familyId === FAMILY_ID);
    const to = people.find((person) => person.id === current.toPersonId && person.familyId === FAMILY_ID);
    if (!from || !to) throw new Error('Both people in this relationship must exist.');
    const updated: Relationship = { ...current, type, updatedAt: new Date().toISOString() };
    await this.database.put('relationships', updated);
    return { id: updated.id, fromPersonId: updated.fromPersonId, toPersonId: updated.toPersonId, type, verification: updated.verification, sourceNote: updated.sourceNote };
  }

  async updateRelationshipDetails(relationshipId: string, type: RelationshipType, sourceNote: string): Promise<StoredRelationship> {
    const [relationships, people] = await Promise.all([
      this.database.getAll<Relationship>('relationships'),
      this.database.getAll<Person>('people')
    ]);
    const current = relationships.find((item) => item.id === relationshipId && item.familyId === FAMILY_ID);
    if (!current) throw new Error('The relationship could not be found.');
    const from = people.find((person) => person.id === current.fromPersonId && person.familyId === FAMILY_ID);
    const to = people.find((person) => person.id === current.toPersonId && person.familyId === FAMILY_ID);
    if (!from || !to) throw new Error('Both people in this relationship must exist.');
    const updated: Relationship = { ...current, type, sourceNote: sourceNote.trim(), updatedAt: new Date().toISOString() };
    await this.database.put('relationships', updated);
    return { id: updated.id, fromPersonId: updated.fromPersonId, toPersonId: updated.toPersonId, type: updated.type, verification: updated.verification, sourceNote: updated.sourceNote };
  }

  async updateRelationshipVerification(relationshipId: string, verification: 'unverified' | 'verified'): Promise<StoredRelationship> {
    const relationships = await this.database.getAll<Relationship>('relationships');
    const current = relationships.find((item) => item.id === relationshipId && item.familyId === FAMILY_ID);
    if (!current) throw new Error('The relationship could not be found.');
    const updated: Relationship = { ...current, verification, updatedAt: new Date().toISOString() };
    await this.database.put('relationships', updated);
    return {
      id: updated.id, fromPersonId: updated.fromPersonId, toPersonId: updated.toPersonId,
      type: updated.type, verification: updated.verification, sourceNote: updated.sourceNote
    };
  }

  async deleteRelationship(relationshipId: string): Promise<void> {
    const relationships = await this.database.getAll<Relationship>('relationships');
    const relationship = relationships.find((item) =>
      item.id === relationshipId && item.familyId === FAMILY_ID
    );
    if (!relationship) throw new Error('The relationship could not be found.');
    await this.database.delete('relationships', relationshipId);
  }

  async deleteMember(memberId: string): Promise<DeletedFamilyMemberSnapshot> {
    const people = await this.database.getAll<Person>('people');
    const familyPeople = people.filter((person) => person.familyId === FAMILY_ID);
    if (!familyPeople.some((person) => person.id === memberId)) {
      throw new Error('The family member could not be found.');
    }
    if (familyPeople.length <= 1) {
      throw new Error('The last person in a family cannot be deleted.');
    }
    const person = familyPeople.find((item) => item.id === memberId)!;
    const allRelationships = await this.database.getAll<Relationship>('relationships');
    const relationships = allRelationships.filter((item) =>
      item.fromPersonId === memberId || item.toPersonId === memberId
    );
    await this.database.deletePersonAndRelationships(memberId);
    return { person, relationships };
  }

  async restoreMember(snapshot: DeletedFamilyMemberSnapshot): Promise<StoredFamilyMember> {
    const people = await this.database.getAll<Person>('people');
    if (people.some((person) => person.id === snapshot.person.id)) {
      throw new Error('A person with this record ID already exists.');
    }
    if (snapshot.person.familyId !== FAMILY_ID) {
      throw new Error('This person belongs to a different family.');
    }
    await this.database.restorePersonAndRelationships(snapshot.person, snapshot.relationships);
    return this.toMember(snapshot.person, people.filter((person) => person.familyId === FAMILY_ID).length);
  }

  private async seedRelationships(): Promise<void> {
    const now = new Date().toISOString();
    const links: Array<[string, string, RelationshipType]> = [
      ['p1', 'p2', 'partner'],
      ['p1', 'p3', 'parent-child'], ['p2', 'p3', 'parent-child'],
      ['p3', 'p4', 'partner'],
      ['p3', 'p5', 'parent-child'], ['p4', 'p5', 'parent-child'],
      ['p3', 'p6', 'parent-child'], ['p4', 'p6', 'parent-child'],
    ];
    for (const [fromPersonId, toPersonId, type] of links) {
      const relationship: Relationship = {
        id: 'rel-' + fromPersonId + '-' + toPersonId + '-' + type,
        familyId: FAMILY_ID, fromPersonId, toPersonId, type,
        verification: 'unverified', sourceRecordIds: [], createdAt: now, updatedAt: now
      };
      await this.database.put('relationships', relationship);
    }
  }

  private toMember(person: Person, index: number): StoredFamilyMember {
    const name = person.displayName || [person.givenName, person.middleName, person.familyName].filter(Boolean).join(' ');
    return {
      id: person.id, name, gender: person.gender,
      initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase(),
      tone: TONES[index % TONES.length]
    };
  }

  private createInitialPeople(): Person[] {
    const names = [
      ['p1', 'Raghavendra Rao'], ['p2', 'Lakshmi Devi'],
      ['p3', 'Srinivas Rao'], ['p4', 'Anuradha Rao'],
      ['p5', 'Kiran Rao'], ['p6', 'Meera Rao']
    ] as const;
    const now = new Date().toISOString();
    return names.map(([id, name]): Person => ({
      id, familyId: FAMILY_ID, givenName: name, displayName: name,
      gender: 'unknown', createdAt: now, updatedAt: now
    }));
  }
}