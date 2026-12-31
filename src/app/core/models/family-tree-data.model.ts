import { Family } from './family.model';
import { Person } from './person.model';
import { Relationship } from './relationship.model';

export interface FamilyTreeData {
  schemaVersion: 1;
  family: Family;
  people: Person[];
  relationships: Relationship[];
  exportedAt?: string;
}