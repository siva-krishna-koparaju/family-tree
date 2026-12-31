import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DeletedFamilyMemberSnapshot, FamilyTreeRepository, StoredFamilyMember, StoredRelationship } from '../../core/storage/family-tree.repository';
import { RelationshipType } from '../../core/models/relationship.model';

@Component({
  selector: 'app-workspace',
  imports: [FormsModule],
  templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkspaceComponent implements OnInit {
  readonly members: StoredFamilyMember[] = [];
  relationships: StoredRelationship[] = [];
  selectedMemberId = 'p5';
  zoom = 100;
  searchTerm = '';
  isAddPersonOpen = false;
  isEditPersonOpen = false;
  isDeletePersonOpen = false;
  isEditRelationshipOpen = false;
  editRelationshipId = '';
  editRelationshipType: RelationshipType = 'parent-child';
  editRelationshipSourceNote = '';
  relationshipPendingDeletion: { id: string; name: string; type: RelationshipType } | null = null;
  lastDeletedSnapshot: DeletedFamilyMemberSnapshot | null = null;
  editPersonName = '';
  editPersonRole = '';
  newPersonName = '';
  newPersonRole = '';
  newPersonGeneration = 2;
  relatedPersonId = 'p5';
  newRelationshipType: RelationshipType = 'parent-child';
  newRelationshipDirection: 'related-is-parent' | 'related-is-child' = 'related-is-parent';
  formError = '';
  isLoading = true;
  storageError = '';
  saveStatus = 'Loading local family data…';

  constructor(
    private readonly repository: FamilyTreeRepository,
    private readonly changeDetector: ChangeDetectorRef
  ) {}

  async ngOnInit(): Promise<void> {
    try {
      const [savedMembers, savedRelationships] = await Promise.all([
        this.repository.loadMembers(), this.repository.loadRelationships()
      ]);
      this.members.splice(0, this.members.length, ...savedMembers);
      this.relationships = savedRelationships;
      if (!this.members.some((member) => member.id === this.selectedMemberId)) {
        this.selectedMemberId = this.members[0]?.id ?? '';
      }
      this.relatedPersonId = this.members.find((member) => member.id !== this.selectedMemberId)?.id ?? '';
      this.saveStatus = 'Saved on this device';
    } catch {
      this.storageError = 'Local storage is unavailable. Your changes cannot be saved in this browser.';
      this.saveStatus = 'Storage unavailable';
    } finally {
      this.isLoading = false;
      this.changeDetector.markForCheck();
    }
  }

  get selectedMember(): StoredFamilyMember | undefined {
    return this.members.find((member) => member.id === this.selectedMemberId);
  }

  get selectedRelationships(): Array<{ member: StoredFamilyMember; label: string; id: string; type: RelationshipType; verification: 'unverified' | 'verified'; sourceNote?: string }> {
    const personId = this.selectedMemberId;
    return this.relationships.flatMap((relationship) => {
      const isFrom = relationship.fromPersonId === personId;
      const otherId = isFrom ? relationship.toPersonId : relationship.fromPersonId;
      if (!isFrom && relationship.toPersonId !== personId) return [];
      const member = this.members.find((item) => item.id === otherId);
      if (!member) return [];
      const label = relationship.type === 'partner' ? 'Partner' :
        relationship.type === 'adoptive-parent-child' ? 'Adoptive parent / child' :
        relationship.type === 'guardian-child' ? 'Guardian / child' :
        (isFrom ? 'Child' : 'Parent');
      return [{ member, label, id: relationship.id, type: relationship.type, verification: relationship.verification, sourceNote: relationship.sourceNote }];
    });
  }

  get filteredMembers(): StoredFamilyMember[] {
    const query = this.searchTerm.trim().toLocaleLowerCase();
    return query ? this.members.filter((member) =>
      member.name.toLocaleLowerCase().includes(query) ||
      member.role.toLocaleLowerCase().includes(query)
    ) : this.members;
  }

  isMemberFiltered(memberId: string): boolean {
    return this.filteredMembers.some((member) => member.id === memberId);
  }


  get generationCount(): number {
    return new Set(this.members.map((member) => member.generation)).size;
  }

  get availableGenerations(): number[] {
    const highestExisting = Math.max(0, ...this.members.map((member) => member.generation));
    const highestAvailable = Math.max(3, highestExisting + 1);
    return Array.from({ length: highestAvailable + 1 }, (_, generation) => generation);
  }

  generationLabel(generation: number): string {
    const labels = ['Grandparents', 'Parents', 'Children', 'Great-grandchildren'];
    return `${labels[generation] ?? `Generation ${generation + 1}`} (Generation ${generation + 1})`;
  }

  get treeGenerations(): number[] {
    return [...new Set(this.members.map((member) => member.generation))].sort((a, b) => a - b);
  }

  get treeHeight(): number {
    return Math.max(560, (Math.max(0, ...this.treeGenerations) + 1) * 165 + 150);
  }

  get treeWidth(): number {
    const rightmostNode = Math.max(0, ...this.treeNodes.map((node) => node.x));
    return Math.max(900, rightmostNode + 220);
  }

  get treeNodes(): Array<StoredFamilyMember & { x: number; y: number }> {
    const placed: Array<StoredFamilyMember & { x: number; y: number }> = [];
    const positions = new Map<string, number>();
    const parentLinks = this.relationships.filter((relationship) =>
      relationship.type === 'parent-child' || relationship.type === 'adoptive-parent-child'
    );

    for (const generation of this.treeGenerations) {
      const row = this.members.filter((member) => member.generation === generation);
      const groups = new Map<string, StoredFamilyMember[]>();

      for (const member of row) {
        const parents = parentLinks
          .filter((relationship) => relationship.toPersonId === member.id)
          .map((relationship) => relationship.fromPersonId)
          .sort();
        const key = parents.length ? parents.join('|') : 'unlinked:' + member.id;
        const group = groups.get(key) ?? [];
        group.push(member);
        groups.set(key, group);
      }

      const blocks = [...groups.entries()].map(([key, members]) => {
        const parentIds = key.startsWith('unlinked:') ? [] : key.split('|');
        const anchors = parentIds
          .map((id) => positions.get(id))
          .filter((position): position is number => position !== undefined);
        const desiredCenter = anchors.length
          ? anchors.reduce((sum, position) => sum + position, 0) / anchors.length
          : Number.POSITIVE_INFINITY;
        // Walk partner links within this sibling cluster so spouses stay adjacent.
        // A visited set keeps people with multiple partners in one stable position.
        const memberIds = new Set(members.map((member) => member.id));
        const partnerIds = (personId: string): string[] => this.relationships
          .filter((link) => link.type === 'partner' &&
            (link.fromPersonId === personId || link.toPersonId === personId))
          .map((link) => link.fromPersonId === personId ? link.toPersonId : link.fromPersonId)
          .filter((id) => memberIds.has(id))
          .sort((a, b) => {
            const aName = members.find((member) => member.id === a)?.name ?? '';
            const bName = members.find((member) => member.id === b)?.name ?? '';
            return aName.localeCompare(bName);
          });
        const orderedMembers: StoredFamilyMember[] = [];
        const visited = new Set<string>();
        const seeds = [...members].sort((a, b) => a.name.localeCompare(b.name));
        for (const seed of seeds) {
          if (visited.has(seed.id)) continue;
          const queue = [seed.id];
          visited.add(seed.id);
          while (queue.length) {
            const currentId = queue.shift()!;
            const current = members.find((member) => member.id === currentId);
            if (current) orderedMembers.push(current);
            for (const partnerId of partnerIds(currentId)) {
              if (!visited.has(partnerId)) {
                visited.add(partnerId);
                queue.push(partnerId);
              }
            }
          }
        }
        return { members: orderedMembers, desiredCenter, width: orderedMembers.length * 210 };
      }).sort((a, b) => a.desiredCenter - b.desiredCenter);

      let nextFreeCenter = 110;
      for (const block of blocks) {
        const halfWidth = block.width / 2;
        const desiredStart = Number.isFinite(block.desiredCenter)
          ? block.desiredCenter - halfWidth
          : nextFreeCenter;
        const start = Math.max(nextFreeCenter, desiredStart);
        block.members.forEach((member, index) => {
          const x = start + index * 210 + 105;
          placed.push({ ...member, x, y: 75 + generation * 165 });
          positions.set(member.id, x);
        });
        nextFreeCenter = start + block.width + 35;
      }
    }

    return placed;
  }

  get treeConnectors(): Array<{ path: string; type: RelationshipType }> {
    const nodes = this.treeNodes;
    const positions = new Map(nodes.map((node) => [node.id, node]));
    const connectors: Array<{ path: string; type: RelationshipType }> = [];
    const parentLinks = this.relationships.filter((relationship) =>
      relationship.type === 'parent-child' || relationship.type === 'adoptive-parent-child'
    );
    const childIds = [...new Set(parentLinks.map((link) => link.toPersonId))];
    const familyGroups = new Map<string, { parentIds: string[]; childIds: string[]; type: RelationshipType }>();

    for (const childId of childIds) {
      const links = parentLinks.filter((link) => link.toPersonId === childId);
      const parentIds = links.map((link) => link.fromPersonId).sort();
      const key = parentIds.join('|');
      const group = familyGroups.get(key) ?? {
        parentIds,
        childIds: [],
        type: links.some((link) => link.type === 'adoptive-parent-child')
          ? 'adoptive-parent-child' : 'parent-child'
      };
      group.childIds.push(childId);
      familyGroups.set(key, group);
    }

    for (const group of familyGroups.values()) {
      const parents = group.parentIds.map((id) => positions.get(id)).filter((node) => !!node);
      const children = group.childIds.map((id) => positions.get(id)).filter((node) => !!node);
      if (!parents.length || !children.length) continue;

      const parentBottom = Math.max(...parents.map((node) => node!.y + 59));
      const childTop = Math.min(...children.map((node) => node!.y));
      const busY = parentBottom + Math.max(12, (childTop - parentBottom) / 2);
      const parentXs = parents.map((node) => node!.x);
      const childXs = children.map((node) => node!.x);
      const busLeft = Math.min(...parentXs, ...childXs);
      const busRight = Math.max(...parentXs, ...childXs);

      for (const parent of parents) {
        connectors.push({
          path: `M ${parent!.x} ${parent!.y + 59} L ${parent!.x} ${busY}`,
          type: group.type
        });
      }
      connectors.push({
        path: `M ${busLeft} ${busY} L ${busRight} ${busY}`,
        type: group.type
      });
      for (const child of children) {
        connectors.push({
          path: `M ${child!.x} ${busY} L ${child!.x} ${child!.y}`,
          type: group.type
        });
      }
    }

    for (const relationship of this.relationships) {
      if (relationship.type === 'parent-child' || relationship.type === 'adoptive-parent-child') continue;
      const from = positions.get(relationship.fromPersonId);
      const to = positions.get(relationship.toPersonId);
      if (!from || !to) continue;
      if (relationship.type === 'partner') {
        const left = Math.min(from.x, to.x);
        const right = Math.max(from.x, to.x);
        connectors.push({
          path: `M ${left} ${from.y + 29} L ${right} ${from.y + 29}`,
          type: relationship.type
        });
      } else {
        const startY = from.y + 59;
        const endY = to.y;
        const midY = (startY + endY) / 2;
        connectors.push({
          path: `M ${from.x} ${startY} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${endY}`,
          type: relationship.type
        });
      }
    }
    return connectors;
  }

  selectMember(memberId: string): void { this.selectedMemberId = memberId; }

  searchMembers(): void {
    const firstMatch = this.filteredMembers[0];
    if (firstMatch) this.selectedMemberId = firstMatch.id;
  }

  openAddPerson(): void {
    this.formError = '';
    this.newPersonName = '';
    this.newPersonRole = '';
    this.newPersonGeneration = 2;
    this.relatedPersonId = this.members.find((member) => member.id !== this.selectedMemberId)?.id ?? '';
    this.newRelationshipType = 'parent-child';
    this.newRelationshipDirection = 'related-is-parent';
    this.isAddPersonOpen = true;
  }

  closeAddPerson(): void {
    this.isAddPersonOpen = false;
    this.formError = '';
  }

  openEditPerson(): void {
    const person = this.selectedMember;
    if (!person) return;
    this.editPersonName = person.name;
    this.editPersonRole = person.role;
    this.formError = '';
    this.isEditPersonOpen = true;
  }

  closeEditPerson(): void {
    this.isEditPersonOpen = false;
    this.formError = '';
  }

  openDeletePerson(): void {
    if (!this.selectedMember || this.members.length <= 1) return;
    this.formError = '';
    this.isDeletePersonOpen = true;
  }

  closeDeletePerson(): void {
    this.isDeletePersonOpen = false;
    this.formError = '';
  }

  async confirmDeletePerson(): Promise<void> {
    const person = this.selectedMember;
    if (!person || this.members.length <= 1) return;
    this.saveStatus = 'Deleting…';
    this.formError = '';
    try {
      this.lastDeletedSnapshot = await this.repository.deleteMember(person.id);
      const index = this.members.findIndex((member) => member.id === person.id);
      if (index >= 0) this.members.splice(index, 1);
      this.relationships = this.relationships.filter((relationship) =>
        relationship.fromPersonId !== person.id && relationship.toPersonId !== person.id
      );
      this.selectedMemberId = this.members[0]?.id ?? '';
      this.searchTerm = '';
      this.saveStatus = 'Saved on this device';
      this.closeDeletePerson();
    } catch {
      this.formError = 'Could not delete this person. Check browser storage and try again.';
      this.saveStatus = 'Delete failed';
    }
    this.changeDetector.markForCheck();
  }

  requestRelationshipDeletion(relationshipId: string, name: string, type: RelationshipType): void {
    this.relationshipPendingDeletion = { id: relationshipId, name, type };
    this.formError = '';
  }

  cancelRelationshipDeletion(): void {
    this.relationshipPendingDeletion = null;
    this.formError = '';
  }

  async confirmRelationshipDeletion(): Promise<void> {
    const pending = this.relationshipPendingDeletion;
    if (!pending) return;
    try {
      await this.repository.deleteRelationship(pending.id);
      this.relationships = this.relationships.filter((item) => item.id !== pending.id);
      this.relationshipPendingDeletion = null;
      this.saveStatus = 'Relationship removed';
    } catch (error) {
      this.formError = error instanceof Error ? error.message : 'Could not remove this relationship.';
    }
    this.changeDetector.markForCheck();
  }

  async toggleRelationshipVerification(relationshipId: string, verification: 'unverified' | 'verified'): Promise<void> {
    this.formError = '';
    try {
      const updated = await this.repository.updateRelationshipVerification(relationshipId, verification);
      const index = this.relationships.findIndex((item) => item.id === updated.id);
      if (index >= 0) this.relationships[index] = updated;
      this.saveStatus = verification === 'verified' ? 'Relationship verified' : 'Verification removed';
    } catch (error) {
      this.formError = error instanceof Error ? error.message : 'Could not update verification.';
    }
    this.changeDetector.markForCheck();
  }

  openEditRelationship(relationshipId: string, type: RelationshipType): void {
    this.editRelationshipId = relationshipId;
    this.editRelationshipType = type;
    this.editRelationshipSourceNote = this.relationships.find((item) => item.id === relationshipId)?.sourceNote ?? '';
    this.formError = '';
    this.isEditRelationshipOpen = true;
  }

  closeEditRelationship(): void {
    this.isEditRelationshipOpen = false;
    this.formError = '';
  }

  async saveRelationshipType(): Promise<void> {
    this.formError = '';
    try {
      const updated = await this.repository.updateRelationshipDetails(
        this.editRelationshipId, this.editRelationshipType, this.editRelationshipSourceNote
      );
      const index = this.relationships.findIndex((item) => item.id === updated.id);
      if (index >= 0) this.relationships[index] = updated;
      this.saveStatus = 'Relationship updated';
      this.closeEditRelationship();
    } catch (error) {
      this.formError = error instanceof Error ? error.message : 'Could not update this relationship.';
    }
    this.changeDetector.markForCheck();
  }

  async undoDeletePerson(): Promise<void> {
    const snapshot = this.lastDeletedSnapshot;
    if (!snapshot) return;
    this.saveStatus = 'Restoring…';
    try {
      const restored = await this.repository.restoreMember(snapshot);
      this.members.push(restored);
      this.relationships.push(...snapshot.relationships.map(({ id, fromPersonId, toPersonId, type, verification, sourceNote }) =>
        ({ id, fromPersonId, toPersonId, type, verification, sourceNote })
      ));
      this.selectedMemberId = restored.id;
      this.lastDeletedSnapshot = null;
      this.saveStatus = 'Deletion undone';
    } catch {
      this.saveStatus = 'Restore failed';
      this.formError = 'Could not restore this person. Their recovery data is still available; try again.';
    }
    this.changeDetector.markForCheck();
  }

  async savePersonDetails(): Promise<void> {
    const person = this.selectedMember;
    if (!person) return;
    if (!this.editPersonName.trim() || !this.editPersonRole.trim()) {
      this.formError = 'Enter both a name and family role.';
      return;
    }
    this.saveStatus = 'Saving…';
    this.formError = '';
    try {
      const updated = await this.repository.updateMemberDetails(
        person.id, this.editPersonName, this.editPersonRole
      );
      const index = this.members.findIndex((member) => member.id === person.id);
      if (index >= 0) this.members[index] = updated;
      this.saveStatus = 'Saved on this device';
      this.closeEditPerson();
    } catch {
      this.formError = 'Could not update this person. Check browser storage and try again.';
      this.saveStatus = 'Save failed';
    }
    this.changeDetector.markForCheck();
  }

  async addPerson(): Promise<void> {
    const name = this.newPersonName.trim();
    const role = this.newPersonRole.trim();
    if (!name || !role || !this.relatedPersonId) {
      this.formError = 'Enter a name, family role and choose a person to connect.';
      return;
    }

    const relatedPerson = this.members.find((person) => person.id === this.relatedPersonId);
    const generation = Number(this.newPersonGeneration);
    if (!relatedPerson || !Number.isInteger(generation) || generation < 0) {
      this.formError = 'Choose a valid family member and generation.';
      return;
    }
    if (this.newRelationshipType === 'partner' && generation !== relatedPerson.generation) {
      this.formError = 'Partners should be placed in the same generation.';
      return;
    }
    if (this.newRelationshipType !== 'partner') {
      const isRelatedPersonParent = this.newRelationshipDirection === 'related-is-parent';
      const validOrder = isRelatedPersonParent
        ? generation > relatedPerson.generation
        : generation < relatedPerson.generation;
      if (!validOrder) {
        this.formError = isRelatedPersonParent
          ? 'The new person must be in a later generation than their parent or guardian.'
          : 'The new person must be in an earlier generation than the connected child.';
        return;
      }
    }

    const tones: StoredFamilyMember['tone'][] = ['lavender', 'peach', 'mint', 'blue'];
    const member: StoredFamilyMember = {
      id: globalThis.crypto?.randomUUID?.() ?? 'person-' + Date.now(),
      name, role,
      initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase(),
      generation,
      tone: tones[this.members.length % tones.length]
    };
    this.saveStatus = 'Saving…';
    this.formError = '';
    try {
      const relationship = await this.repository.addMember(member, this.relatedPersonId, this.newRelationshipType, this.newRelationshipDirection);
      this.members.push(member);
      this.relationships.push(relationship);
      this.selectedMemberId = member.id;
      this.searchTerm = '';
      this.saveStatus = 'Saved on this device';
      this.closeAddPerson();
    } catch {
      this.formError = 'Could not save this person and relationship. Check browser storage and try again.';
      this.saveStatus = 'Save failed';
    }
    this.changeDetector.markForCheck();
  }

  zoomIn(): void { this.zoom = Math.min(150, this.zoom + 10); }
  zoomOut(): void { this.zoom = Math.max(60, this.zoom - 10); }
  resetZoom(): void { this.zoom = 100; }
}