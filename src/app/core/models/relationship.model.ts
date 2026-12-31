export type RelationshipType =
  | 'parent-child'
  | 'partner'
  | 'adoptive-parent-child'
  | 'guardian-child';

export interface Relationship {
  id: string;
  familyId: string;
  fromPersonId: string;
  toPersonId: string;
  type: RelationshipType;
  verification: 'unverified' | 'verified';
  sourceRecordIds: string[];
  sourceNote?: string;
  createdAt: string;
  updatedAt: string;
}