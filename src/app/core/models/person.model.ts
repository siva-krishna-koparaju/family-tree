export type Gender = 'female' | 'male' | 'other' | 'unknown';

export interface Person {
  id: string;
  familyId: string;
  givenName: string;
  middleName?: string;
  familyName?: string;
  displayName: string;
  gender: Gender;
  birthDate?: string;
  deathDate?: string;
  notes?: string;
  familyRole?: string;
  generation?: number;
  photoDataUrl?: string;
  createdAt: string;
  updatedAt: string;
}