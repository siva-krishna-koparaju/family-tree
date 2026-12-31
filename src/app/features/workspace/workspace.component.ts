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

  get selectedMember(): FamilyMember | undefined {
    return this.members.find((member) => member.id === this.selectedMemberId);
  }

  selectMember(memberId: string): void {
    this.selectedMemberId = memberId;
  }

  zoomIn(): void {
    this.zoom = Math.min(150, this.zoom + 10);
  }

  zoomOut(): void {
    this.zoom = Math.max(60, this.zoom - 10);
  }

  resetZoom(): void {
    this.zoom = 100;
  }
}