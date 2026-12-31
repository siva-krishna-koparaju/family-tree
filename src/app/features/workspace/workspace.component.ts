import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface FamilyMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  generation: number;
  tone: 'lavender' | 'peach' | 'mint' | 'blue';
}

@Component({
  selector: 'app-workspace',
  imports: [FormsModule],
  templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkspaceComponent {
  readonly members: FamilyMember[] = [
    { id: 'p1', name: 'Raghavendra Rao', role: 'Grandfather', initials: 'RR', generation: 0, tone: 'lavender' },
    { id: 'p2', name: 'Lakshmi Devi', role: 'Grandmother', initials: 'LD', generation: 0, tone: 'peach' },
    { id: 'p3', name: 'Srinivas Rao', role: 'Father', initials: 'SR', generation: 1, tone: 'mint' },
    { id: 'p4', name: 'Anuradha Rao', role: 'Mother', initials: 'AR', generation: 1, tone: 'peach' },
    { id: 'p5', name: 'Kiran Rao', role: 'You', initials: 'KR', generation: 2, tone: 'blue' },
    { id: 'p6', name: 'Meera Rao', role: 'Sister', initials: 'MR', generation: 2, tone: 'lavender' }
  ];

  selectedMemberId = 'p5';
  zoom = 100;
  searchTerm = '';
  isAddPersonOpen = false;
  newPersonName = '';
  newPersonRole = '';
  newPersonGeneration = 2;
  formError = '';

  get selectedMember(): FamilyMember | undefined {
    return this.members.find((member) => member.id === this.selectedMemberId);
  }

  get filteredMembers(): FamilyMember[] {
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

  addPerson(): void {
    const name = this.newPersonName.trim();
    const role = this.newPersonRole.trim();
    if (!name || !role) {
      this.formError = 'Enter a name and family role to continue.';
      return;
    }
    const tones: FamilyMember['tone'][] = ['lavender', 'peach', 'mint', 'blue'];
    const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase();
    const member: FamilyMember = {
      id: globalThis.crypto?.randomUUID?.() ?? 'person-' + Date.now(),
      name,
      role,
      initials,
      generation: this.newPersonGeneration,
      tone: tones[this.members.length % tones.length]
    };
    this.members.push(member);
    this.selectedMemberId = member.id;
    this.searchTerm = '';
    this.closeAddPerson();
  }

  zoomIn(): void { this.zoom = Math.min(150, this.zoom + 10); }
  zoomOut(): void { this.zoom = Math.max(60, this.zoom - 10); }
  resetZoom(): void { this.zoom = 100; }
}