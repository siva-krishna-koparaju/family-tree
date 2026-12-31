import { Injectable } from '@angular/core';
import { Family } from '../models/family.model';
import { Person } from '../models/person.model';
import { IndexedDbService } from './indexed-db.service';

export interface StoredFamilyMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  generation: number;
  tone: 'lavender' | 'peach' | 'mint' | 'blue';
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
      const family: Family = {
        id: FAMILY_ID,
        name: 'Rao family',
        description: 'Private family tree',
        createdAt: now,
        updatedAt: now
      };
      await this.database.put('families', family);
    }

    const familyPeople = people.filter((person) => person.familyId === FAMILY_ID);
    if (familyPeople.length === 0) {
      const seed = this.createInitialPeople();
      for (const person of seed) await this.database.put('people', person);
      return seed.map((person, index) => this.toMember(person, index));
    }

    return familyPeople.map((person, index) => this.toMember(person, index));
  }

  async addMember(member: StoredFamilyMember): Promise<void> {
    const now = new Date().toISOString();
    const person: Person = {
      id: member.id,
      familyId: FAMILY_ID,
      givenName: member.name,
      displayName: member.name,
      gender: 'unknown',
      familyRole: member.role,
      generation: member.generation,
      createdAt: now,
      updatedAt: now
    };
    await this.database.put('people', person);
  }

  private toMember(person: Person, index: number): StoredFamilyMember {
    const name = person.displayName || [person.givenName, person.middleName, person.familyName].filter(Boolean).join(' ');
    const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase();
    return {
      id: person.id,
      name,
      role: person.familyRole || 'Family member',
      initials,
      generation: person.generation ?? 0,
      tone: TONES[index % TONES.length]
    };
  }

  private createInitialPeople(): Person[] {
    const names = [
      ['p1', 'Raghavendra Rao', 'Grandfather', 0],
      ['p2', 'Lakshmi Devi', 'Grandmother', 0],
      ['p3', 'Srinivas Rao', 'Father', 1],
      ['p4', 'Anuradha Rao', 'Mother', 1],
      ['p5', 'Kiran Rao', 'You', 2],
      ['p6', 'Meera Rao', 'Sister', 2]
    ] as const;
    const now = new Date().toISOString();
    return names.map(([id, name, role, generation]): Person => ({
      id,
      familyId: FAMILY_ID,
      givenName: name,
      displayName: name,
      gender: 'unknown',
      familyRole: role,
      generation,
      createdAt: now,
      updatedAt: now
    }));
  }
}