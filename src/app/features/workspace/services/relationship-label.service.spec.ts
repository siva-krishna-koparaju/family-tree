import { describe, expect, it } from 'vitest';
import { RelationshipLabelService } from './relationship-label.service';
import { StoredFamilyMember, StoredRelationship } from '../../../core/storage/family-tree.repository';

function person(id: string, gender: StoredFamilyMember['gender'] = 'unknown'): StoredFamilyMember {
  return { id, name: id, gender, initials: id.slice(0, 1).toUpperCase(), tone: 'blue' };
}

function link(id: string, fromPersonId: string, toPersonId: string, type: StoredRelationship['type'] = 'parent-child'): StoredRelationship {
  return { id, fromPersonId, toPersonId, type, verification: 'unverified' };
}

describe('RelationshipLabelService', () => {
  it('prefers a direct recorded partner relationship', () => {
    const service = new RelationshipLabelService();
    const people = [person('a'), person('b')];
    const links = [link('parent', 'a', 'b'), link('partner', 'a', 'b', 'partner')];
    expect(service.relationshipToPov('b', 'a', people, links)).toBe('Spouse / partner');
  });

  it('labels parent and child from the selected point of view', () => {
    const service = new RelationshipLabelService();
    const people = [person('parent', 'female'), person('child', 'male')];
    const links = [link('pc', 'parent', 'child')];
    expect(service.relationshipToPov('parent', 'child', people, links)).toBe('Mother');
    expect(service.relationshipToPov('child', 'parent', people, links)).toBe('Son');
  });

  it('distinguishes full and half siblings', () => {
    const service = new RelationshipLabelService();
    const people = [person('p1'), person('p2'), person('a'), person('b', 'female'), person('c')];
    const links = [
      link('a1', 'p1', 'a'), link('a2', 'p2', 'a'),
      link('b1', 'p1', 'b'), link('b2', 'p2', 'b'),
      link('c1', 'p1', 'c')
    ];
    expect(service.relationshipToPov('b', 'a', people, links)).toBe('sister');
    expect(service.relationshipToPov('c', 'a', people, links)).toBe('Half sibling');
  });

  it('resolves first cousins through a shared grandparent', () => {
    const service = new RelationshipLabelService();
    const people = [person('g'), person('p1'), person('p2'), person('a'), person('b')];
    const links = [
      link('gp1', 'g', 'p1'), link('gp2', 'g', 'p2'),
      link('pa', 'p1', 'a'), link('pb', 'p2', 'b')
    ];
    expect(service.relationshipToPov('b', 'a', people, links)).toBe('first cousin');
  });

  it('infers a step-parent through a recorded parent partnership', () => {
    const service = new RelationshipLabelService();
    const people = [person('parent'), person('step', 'female'), person('child')];
    const links = [link('pc', 'parent', 'child'), link('sp', 'parent', 'step', 'partner')];
    expect(service.relationshipToPov('step', 'child', people, links)).toBe('Step-mother');
  });

  it('resolves a gendered sibling-in-law through the selected person’s spouse', () => {
    const service = new RelationshipLabelService();
    const people = [person('pov'), person('spouse'), person('sibling', 'female'), person('parent')];
    const links = [
      link('marriage', 'pov', 'spouse', 'partner'),
      link('parent1', 'parent', 'spouse'),
      link('parent2', 'parent', 'sibling')
    ];
    expect(service.relationshipToPov('sibling', 'pov', people, links)).toBe('Sister-in-law');
  });
});
