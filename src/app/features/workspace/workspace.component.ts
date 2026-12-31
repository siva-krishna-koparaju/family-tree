import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FamilyTreeRepository, StoredFamilyMember, StoredRelationship } from '../../core/storage/family-tree.repository';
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
  newPersonName = '';
  newPersonRole = '';
  newPersonGeneration = 2;
  relatedPersonId = 'p5';
  newRelationshipType: RelationshipType = 'parent-child';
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

  get selectedRelationships(): Array<{ member: StoredFamilyMember; label: string }> {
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
      return [{ member, label }];
    });
  }

  get filteredMembers(): StoredFamilyMember[] {
    const query = this.searchTerm.trim().toLocaleLowerCase();
    return query ? this.members.filter((member) =>
      member.name.toLocaleLowerCase().includes(query) ||
      member.role.toLocaleLowerCase().includes(query)
    ) : this.members;
  }

  get generationCount(): number {
    return new Set(this.members.map((member) => member.generation)).size;
  }

  get treeGenerations(): number[] {
    return [...new Set(this.members.map((member) => member.generation))].sort((a, b) => a - b);
  }

  get treeHeight(): number {
    return Math.max(560, (Math.max(0, ...this.treeGenerations) + 1) * 165 + 150);
  }

  get treeWidth(): number {
    const widestGeneration = Math.max(1, ...this.treeGenerations.map((generation) =>
      this.members.filter((member) => member.generation === generation).length));
    return Math.max(900, widestGeneration * 210 + 160);
  }

  get treeNodes(): Array<StoredFamilyMember & { x: number; y: number }> {
    const placed: Array<StoredFamilyMember & { x: number; y: number }> = [];
    const previousPositions = new Map<string, number>();

    for (const generation of this.treeGenerations) {
      const row = this.members.filter((member) => member.generation === generation);
      const parentKey = (member: StoredFamilyMember): string => {
        const parentIds = this.relationships
          .filter((relationship) =>
            (relationship.type === 'parent-child' || relationship.type === 'adoptive-parent-child') &&
            relationship.toPersonId === member.id)
          .map((relationship) => relationship.fromPersonId)
          .sort();
        return parentIds.length ? parentIds.join('|') : 'unlinked:' + member.id;
      };
      const parentAnchor = (member: StoredFamilyMember): number => {
        const parentPositions = this.relationships
          .filter((relationship) =>
            (relationship.type === 'parent-child' || relationship.type === 'adoptive-parent-child') &&
            relationship.toPersonId === member.id &&
            previousPositions.has(relationship.fromPersonId))
          .map((relationship) => previousPositions.get(relationship.fromPersonId)!);
        return parentPositions.length
          ? parentPositions.reduce((sum, position) => sum + position, 0) / parentPositions.length
          : Number.POSITIVE_INFINITY;
      };

      const siblingGroups = new Map<string, StoredFamilyMember[]>();
      for (const member of row) {
        const key = parentKey(member);
        const group = siblingGroups.get(key) ?? [];
        group.push(member);
        siblingGroups.set(key, group);
      }

      const ordered: StoredFamilyMember[] = [];
      const groups = [...siblingGroups.entries()].sort((a, b) =>
        parentAnchor(a[1][0]) - parentAnchor(b[1][0]));
      for (const [, group] of groups) {
        const remaining = new Map(group.map((member) => [member.id, member]));
        while (remaining.size) {
          const member = remaining.values().next().value as StoredFamilyMember;
          remaining.delete(member.id);
          ordered.push(member);
          const partnerLink = this.relationships.find((relationship) =>
            relationship.type === 'partner' &&
            (relationship.fromPersonId === member.id || relationship.toPersonId === member.id));
          if (partnerLink) {
            const partnerId = partnerLink.fromPersonId === member.id
              ? partnerLink.toPersonId : partnerLink.fromPersonId;
            const partner = remaining.get(partnerId);
            if (partner) {
              ordered.push(partner);
              remaining.delete(partnerId);
            }
          }
        }
      }

      ordered.forEach((member, index) => {
        const x = 110 + index * 210;
        placed.push({ ...member, x, y: 75 + generation * 165 });
        previousPositions.set(member.id, x);
      });
    }
    return placed;
  }

  get treeConnectors(): Array<{ path: string; type: RelationshipType }> {
    const positions = new Map(this.treeNodes.map((node) => [node.id, node]));
    return this.relationships.flatMap((relationship) => {
      const from = positions.get(relationship.fromPersonId);
      const to = positions.get(relationship.toPersonId);
      if (!from || !to) return [];
      const x1 = from.x;
      const x2 = to.x;
      const y1 = from.y + 59;
      const y2 = to.y;
      if (relationship.type === 'partner') {
        const left = Math.min(from.x, to.x);
        const right = Math.max(from.x, to.x);
        const y = from.y + 29;
        return [{ path: `M ${left} ${y} L ${right} ${y}`, type: relationship.type }];
      }
      const midY = (y1 + y2) / 2;
      return [{ path: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`, type: relationship.type }];
    });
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
    this.isAddPersonOpen = true;
  }

  closeAddPerson(): void {
    this.isAddPersonOpen = false;
    this.formError = '';
  }

  async addPerson(): Promise<void> {
    const name = this.newPersonName.trim();
    const role = this.newPersonRole.trim();
    if (!name || !role || !this.relatedPersonId) {
      this.formError = 'Enter a name, family role and choose a person to connect.';
      return;
    }
    const tones: StoredFamilyMember['tone'][] = ['lavender', 'peach', 'mint', 'blue'];
    const member: StoredFamilyMember = {
      id: globalThis.crypto?.randomUUID?.() ?? 'person-' + Date.now(),
      name, role,
      initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase(),
      generation: Number(this.newPersonGeneration),
      tone: tones[this.members.length % tones.length]
    };
    this.saveStatus = 'Saving…';
    this.formError = '';
    try {
      const relationship = await this.repository.addMember(member, this.relatedPersonId, this.newRelationshipType);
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