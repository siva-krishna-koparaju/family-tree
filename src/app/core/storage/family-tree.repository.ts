import { Injectable } from '@angular/core';
import { Family } from '../models/family.model';
import { Person } from '../models/person.model';
import { Relationship, RelationshipType } from '../models/relationship.model';
import { IndexedDbService } from './indexed-db.service';

export interface StoredFamilyMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  generation: number;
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
    relatedPersonId: string,
    type: RelationshipType,
    direction: 'related-is-parent' | 'related-is-child' = 'related-is-parent'
  ): Promise<StoredRelationship> {
    const [people, families] = await Promise.all([
      this.database.getAll<Person>('people'),
      this.database.getAll<Family>('families')
    ]);
    const relatedPerson = people.find((person) =>
      person.id === relatedPersonId && person.familyId === FAMILY_ID
    );
    if (!relatedPerson) throw new Error('The connected family member does not exist.');
    if (member.id === relatedPersonId || people.some((person) => person.id === member.id)) {
      throw new Error('This person already exists or cannot be connected to themselves.');
    }
    if (!families.some((family) => family.id === FAMILY_ID)) {
      throw new Error('The family record is unavailable.');
    }
    if (!member.name.trim() || !member.role.trim() ||
        !Number.isInteger(member.generation) || member.generation < 0) {
      throw new Error('A name, family role and non-negative whole-number generation are required.');
    }
    const supportedTypes: RelationshipType[] = [
      'parent-child', 'partner', 'adoptive-parent-child', 'guardian-child'
    ];
    if (!supportedTypes.includes(type)) throw new Error('Unsupported relationship type.');
    if (type === 'partner' && member.generation !== relatedPerson.generation) {
      throw new Error('Partners must be in the same generation.');
    }
    if (type !== 'partner') {
      const validOrder = direction === 'related-is-parent'
        ? member.generation > (relatedPerson.generation ?? 0)
        : member.generation < (relatedPerson.generation ?? 0);
      if (!validOrder) throw new Error('Parent-child relationships must follow generation order.');
    }

    const now = new Date().toISOString();
    const person: Person = {
      id: member.id, familyId: FAMILY_ID, givenName: member.name, displayName: member.name,
      gender: 'unknown', familyRole: member.role, generation: member.generation,
      createdAt: now, updatedAt: now
    };
    const relationship: Relationship = {
      id: globalThis.crypto?.randomUUID?.() ?? 'relationship-' + Date.now(),
      familyId: FAMILY_ID,
      fromPersonId: type === 'partner' || direction === 'related-is-child' ? member.id : relatedPersonId,
      toPersonId: type === 'partner' || direction === 'related-is-child' ? relatedPersonId : member.id,
      type, verification: 'unverified', sourceRecordIds: [], createdAt: now, updatedAt: now
    };
    await this.database.put('people', person);
    try {
      await this.database.put('relationships', relationship);
    } catch (error) {
      await this.database.delete('people', person.id);
      throw error;
    }
    return { id: relationship.id, fromPersonId: relationship.fromPersonId, toPersonId: relationship.toPersonId, type, verification: relationship.verification, sourceNote: relationship.sourceNote };
  }

  async updateMemberDetails(memberId: string, name: string, role: string): Promise<StoredFamilyMember> {
    const trimmedName = name.trim();
    const trimmedRole = role.trim();
    if (!trimmedName || !trimmedRole) {
      throw new Error('A name and family role are required.');
    }
    const people = await this.database.getAll<Person>('people');
    const person = people.find((item) => item.id === memberId && item.familyId === FAMILY_ID);
    if (!person) throw new Error('The family member could not be found.');

    const updated: Person = {
      ...person,
      givenName: trimmedName,
      displayName: trimmedName,
      familyRole: trimmedRole,
      updatedAt: new Date().toISOString()
    };
    await this.database.put('people', updated);
    return this.toMember(updated, people.findIndex((item) => item.id === memberId));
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
    if (type === 'partner' && from.generation !== to.generation) {
      throw new Error('Partners must be in the same generation.');
    }
    if (type !== 'partner' && (from.generation ?? 0) >= (to.generation ?? 0)) {
      throw new Error('Parent or guardian relationships must point from an earlier to a later generation.');
    }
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
    if (type === 'partner' && from.generation !== to.generation) throw new Error('Partners must be in the same generation.');
    if (type !== 'partner' && (from.generation ?? 0) >= (to.generation ?? 0)) {
      throw new Error('Parent or guardian relationships must point from an earlier to a later generation.');
    }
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
      id: person.id, name,
      role: person.familyRole || 'Family member',
      initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase(),
      generation: person.generation ?? 0, tone: TONES[index % TONES.length]
    };
  }

  private createInitialPeople(): Person[] {
    const names = [
      ['p1', 'Raghavendra Rao', 'Grandfather', 0], ['p2', 'Lakshmi Devi', 'Grandmother', 0],
      ['p3', 'Srinivas Rao', 'Father', 1], ['p4', 'Anuradha Rao', 'Mother', 1],
      ['p5', 'Kiran Rao', 'You', 2], ['p6', 'Meera Rao', 'Sister', 2]
    ] as const;
    const now = new Date().toISOString();
    return names.map(([id, name, role, generation]): Person => ({
      id, familyId: FAMILY_ID, givenName: name, displayName: name,
      gender: 'unknown', familyRole: role, generation, createdAt: now, updatedAt: now
    }));
  }
}