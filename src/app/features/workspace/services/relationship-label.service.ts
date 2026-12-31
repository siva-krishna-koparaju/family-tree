import { Injectable } from '@angular/core';
import { StoredFamilyMember, StoredRelationship } from '../../../core/storage/family-tree.repository';

type Gender = StoredFamilyMember['gender'];

@Injectable({ providedIn: 'root' })
export class RelationshipLabelService {
  private cacheKey = '';
  private labels = new Map<string, string>();

  private gendered(gender: Gender, neutral: string, male: string, female: string): string {
    return gender === 'male' ? male : gender === 'female' ? female : neutral;
  }

  private parentsOf(id: string, links: StoredRelationship[]): StoredRelationship[] {
    return links.filter(link =>
      (link.type === 'parent-child' || link.type === 'adoptive-parent-child') &&
      link.toPersonId === id
    );
  }

  private partnersOf(id: string, links: StoredRelationship[]): string[] {
    return links.filter(link => link.type === 'partner' &&
      (link.fromPersonId === id || link.toPersonId === id))
      .map(link => link.fromPersonId === id ? link.toPersonId : link.fromPersonId);
  }

  private ancestorsOf(id: string, links: StoredRelationship[]): Map<string, number> {
    const distances = new Map<string, number>();
    const queue: Array<{ id: string; depth: number }> = [{ id, depth: 0 }];
    while (queue.length) {
      const current = queue.shift()!;
      for (const parent of this.parentsOf(current.id, links)) {
        if (!distances.has(parent.fromPersonId)) {
          distances.set(parent.fromPersonId, current.depth + 1);
          queue.push({ id: parent.fromPersonId, depth: current.depth + 1 });
        }
      }
    }
    return distances;
  }

  private bloodRelation(fromId: string, toId: string, people: StoredFamilyMember[], links: StoredRelationship[]): string | null {
    if (fromId === toId) return 'Self';
    const targetGender = people.find(person => person.id === toId)?.gender;
    const fromAncestors = this.ancestorsOf(fromId, links);
    const toAncestors = this.ancestorsOf(toId, links);
    const targetIsAncestor = fromAncestors.get(toId);
    if (targetIsAncestor !== undefined) {
      if (targetIsAncestor === 1) return this.gendered(targetGender, 'Parent', 'Father', 'Mother');
      if (targetIsAncestor === 2) return this.gendered(targetGender, 'Grandparent', 'Grandfather', 'Grandmother');
      return 'Great-'.repeat(targetIsAncestor - 2) + this.gendered(targetGender, 'grandparent', 'grandfather', 'grandmother');
    }
    const targetIsDescendant = toAncestors.get(fromId);
    if (targetIsDescendant !== undefined) {
      if (targetIsDescendant === 1) return this.gendered(targetGender, 'Child', 'Son', 'Daughter');
      if (targetIsDescendant === 2) return this.gendered(targetGender, 'Grandchild', 'Grandson', 'Granddaughter');
      return 'Great-'.repeat(targetIsDescendant - 2) + this.gendered(targetGender, 'grandchild', 'grandson', 'granddaughter');
    }

    const commonAncestors = [...fromAncestors.entries()]
      .filter(([ancestor]) => toAncestors.has(ancestor))
      .map(([ancestor, a]) => ({ ancestor, a, b: toAncestors.get(ancestor)! }))
      .sort((left, right) => left.a + left.b - right.a - right.b ||
        Math.max(left.a, left.b) - Math.max(right.a, right.b));
    const nearest = commonAncestors[0];
    if (!nearest) return null;
    const { a, b } = nearest;

    if (a === 1 && b === 1) {
      const fromParents = this.parentsOf(fromId, links);
      const toParents = this.parentsOf(toId, links);
      const shared = fromParents.filter(parent => toParents.some(other => other.fromPersonId === parent.fromPersonId));
      const allAdoptive = shared.length > 0 && shared.every(parent => parent.type === 'adoptive-parent-child');
      const prefix = allAdoptive ? 'Adoptive ' : shared.length === 1 ? 'Half ' : '';
      return prefix + this.gendered(targetGender, 'sibling', 'brother', 'sister');
    }
    if (a === 1 && b === 2) return this.gendered(targetGender, 'Aunt / uncle', 'Uncle', 'Aunt');
    if (a === 2 && b === 1) return this.gendered(targetGender, 'Niece / nephew', 'Nephew', 'Niece');
    if (a === 1 && b > 2) return 'Great-'.repeat(b - 2) + this.gendered(targetGender, 'niece / nephew', 'nephew', 'niece');
    if (a > 2 && b === 1) return 'Great-'.repeat(a - 2) + this.gendered(targetGender, 'aunt / uncle', 'uncle', 'aunt');

    const degree = Math.max(1, Math.min(a, b) - 1);
    const removed = Math.abs(a - b);
    const ordinal = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][degree] ?? degree + 'th';
    return ordinal + ' cousin' + (removed ? ' ' + removed + (removed === 1 ? ' time' : ' times') + ' removed' : '');
  }

  private resolve(memberId: string, povId: string, people: StoredFamilyMember[], links: StoredRelationship[]): string {
    if (memberId === povId) return 'Point of view';
    const target = people.find(person => person.id === memberId);
    const direct = links.filter(link =>
      (link.fromPersonId === povId && link.toPersonId === memberId) ||
      (link.toPersonId === povId && link.fromPersonId === memberId));

    // A direct, explicitly recorded relationship always wins over an inferred path.
    const directPartner = direct.find(link => link.type === 'partner');
    if (directPartner) return 'Spouse / partner';
    const directGuardian = direct.find(link => link.type === 'guardian-child');
    if (directGuardian) return directGuardian.fromPersonId === povId ? 'Ward' : 'Guardian';
    const directAdoption = direct.find(link => link.type === 'adoptive-parent-child');
    if (directAdoption) return directAdoption.fromPersonId === memberId ? 'Adoptive parent' : 'Adopted child';

    const blood = this.bloodRelation(povId, memberId, people, links);
    if (blood) return blood;

    // Step relationships are only inferred from a recorded partner plus a recorded parent link.
    for (const parent of this.parentsOf(povId, links)) {
      for (const parentsPartner of this.partnersOf(parent.fromPersonId, links)) {
        if (parentsPartner === memberId) return this.gendered(target?.gender, 'Step-parent', 'Step-father', 'Step-mother');
        if (this.parentsOf(memberId, links).some(link => link.fromPersonId === parentsPartner)) {
          return 'Step-' + this.gendered(target?.gender, 'sibling', 'brother', 'sister');
        }
      }
    }
    for (const spouse of this.partnersOf(povId, links)) {
      if (this.parentsOf(memberId, links).some(link => link.fromPersonId === spouse)) {
        return this.gendered(target?.gender, 'Step-child', 'Step-son', 'Step-daughter');
      }
    }

    // In-law labels are derived from the shortest known blood relationship through a spouse.
    const inLawCandidates: Array<{ distance: number; label: string }> = [];
    for (const spouse of this.partnersOf(povId, links)) {
      const relation = this.bloodRelation(spouse, memberId, people, links);
      if (!relation) continue;
      const map: Record<string, [string, string, string]> = {
        Father: ['Parent-in-law', 'Father-in-law', 'Mother-in-law'],
        Mother: ['Parent-in-law', 'Father-in-law', 'Mother-in-law'],
        Parent: ['Parent-in-law', 'Father-in-law', 'Mother-in-law'],
        Son: ['Child-in-law', 'Son-in-law', 'Daughter-in-law'],
        Daughter: ['Child-in-law', 'Son-in-law', 'Daughter-in-law'],
        Child: ['Child-in-law', 'Son-in-law', 'Daughter-in-law'],
        Brother: ['Sibling-in-law', 'Brother-in-law', 'Sister-in-law'],
        Sister: ['Sibling-in-law', 'Brother-in-law', 'Sister-in-law'],
        brother: ['Sibling-in-law', 'Brother-in-law', 'Sister-in-law'],
        sister: ['Sibling-in-law', 'Brother-in-law', 'Sister-in-law'],
        sibling: ['Sibling-in-law', 'Brother-in-law', 'Sister-in-law']
      };
      const forms = map[relation];
      const label = forms ? this.gendered(target?.gender, forms[0], forms[1], forms[2]) : relation + '-in-law';
      inLawCandidates.push({ distance: 2, label });
    }
    for (const spouse of this.partnersOf(memberId, links)) {
      const relation = this.bloodRelation(povId, spouse, people, links);
      if (relation) inLawCandidates.push({ distance: 2, label: relation + '-in-law' });
    }
    inLawCandidates.sort((a, b) => a.distance - b.distance);
    return inLawCandidates[0]?.label ?? 'Relationship unknown';
  }

  relationshipToPov(memberId: string, povId: string, people: StoredFamilyMember[], links: StoredRelationship[]): string {
    const key = povId + '|' +
      people.map(person => person.id + ':' + person.gender).join(',') + '|' +
      links.map(link => link.id + ':' + link.fromPersonId + ':' + link.toPersonId + ':' + link.type).sort().join(',');
    if (key !== this.cacheKey) {
      this.cacheKey = key;
      this.labels = new Map(people.map(person => [
        person.id, this.resolve(person.id, povId, people, links)
      ]));
    }
    return this.labels.get(memberId) ?? 'Relationship unknown';
  }
}
