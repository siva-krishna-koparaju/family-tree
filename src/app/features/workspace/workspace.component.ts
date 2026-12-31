import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FamilyTreeRepository, StoredFamilyMember } from '../../core/storage/family-tree.repository';

@Component({
  selector: 'app-workspace',
  imports: [FormsModule],
  templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkspaceComponent implements OnInit {
  readonly members: StoredFamilyMember[] = [];
  selectedMemberId = 'p5';
  zoom = 100;
  searchTerm = '';
  isAddPersonOpen = false;
  newPersonName = '';
  newPersonRole = '';
  newPersonGeneration = 2;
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
      const savedMembers = await this.repository.loadMembers();
      this.members.splice(0, this.members.length, ...savedMembers);
      if (!this.members.some((member) => member.id === this.selectedMemberId)) {
        this.selectedMemberId = this.members[0]?.id ?? '';
      }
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
    this.isAddPersonOpen = true;
  }

  closeAddPerson(): void {
    this.isAddPersonOpen = false;
    this.formError = '';
  }

  async addPerson(): Promise<void> {
    const name = this.newPersonName.trim();
    const role = this.newPersonRole.trim();
    if (!name || !role) {
      this.formError = 'Enter a name and family role to continue.';
      return;
    }

    const tones: StoredFamilyMember['tone'][] = ['lavender', 'peach', 'mint', 'blue'];
    const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase();
    const member: StoredFamilyMember = {
      id: globalThis.crypto?.randomUUID?.() ?? 'person-' + Date.now(),
      name,
      role,
      initials,
      generation: Number(this.newPersonGeneration),
      tone: tones[this.members.length % tones.length]
    };

    this.saveStatus = 'Saving…';
    this.formError = '';
    try {
      await this.repository.addMember(member);
      this.members.push(member);
      this.selectedMemberId = member.id;
      this.searchTerm = '';
      this.saveStatus = 'Saved on this device';
      this.closeAddPerson();
    } catch {
      this.formError = 'Could not save this person. Check browser storage and try again.';
      this.saveStatus = 'Save failed';
    }
    this.changeDetector.markForCheck();
  }

  zoomIn(): void { this.zoom = Math.min(150, this.zoom + 10); }
  zoomOut(): void { this.zoom = Math.max(60, this.zoom - 10); }
  resetZoom(): void { this.zoom = 100; }
}