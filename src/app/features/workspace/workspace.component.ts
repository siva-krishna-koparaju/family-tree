import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DeletedFamilyMemberSnapshot, FamilyTreeRepository, StoredFamilyMember, StoredRelationship } from '../../core/storage/family-tree.repository';
import { RelationshipType } from '../../core/models/relationship.model';
import { TreeLayoutService } from './services/tree-layout.service';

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
  panX = 0;
  panY = 0;
  private panPointerId: number | null = null;
  private panStartX = 0;
  private panStartY = 0;
  private panOriginX = 0;
  private panOriginY = 0;
  searchTerm = '';
  isDetailsPanelOpen = true;
  isSidebarOpen = true;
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
  newPersonName = '';
  newMotherId = '';
  newFatherId = '';
  newSpouseIds: string[] = [];
  formError = '';
  isLoading = true;
  storageError = '';
  saveStatus = 'Loading local family data…';

  constructor(
    private readonly repository: FamilyTreeRepository,
    private readonly changeDetector: ChangeDetectorRef,
    private readonly treeLayout: TreeLayoutService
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
      const label = relationship.type === 'guardian-child'
        ? (isFrom ? 'Ward' : 'Guardian')
        : this.relationshipToPov(otherId);
      return [{ member, label, id: relationship.id, type: relationship.type, verification: relationship.verification, sourceNote: relationship.sourceNote }];
    });
  }

  get filteredMembers(): StoredFamilyMember[] {
    const query = this.searchTerm.trim().toLocaleLowerCase();
    return query ? this.members.filter((member) =>
      member.name.toLocaleLowerCase().includes(query)
    ) : this.members;
  }

  isMemberFiltered(memberId: string): boolean {
    return this.filteredMembers.some((member) => member.id === memberId);
  }


  get generationCount(): number { return this.members.length; }
  get treeHeight(): number { return Math.max(620,...this.treeNodes.map(node => node.y + 150)); }
  get treeWidth(): number { return Math.max(980,...this.treeNodes.map(node => node.x + 230)); }
  get treeHeight(): number { return Math.max(620, ...this.treeNodes.map(node => node.y + 150)); }
  get treeWidth(): number { return Math.max(980, ...this.treeNodes.map(node => node.x + 230)); }
  get treeNodes(): Array<StoredFamilyMember & { x: number; y: number }> {
    return this.treeLayout.getTreeNodes(this.members, this.relationships, this.selectedMemberId);
  }
  get treeConnectors(): Array<{ path: string; type: RelationshipType; color: string }> {
    return this.treeLayout.getTreeConnectors(this.members, this.relationships, this.selectedMemberId);
  }
  get treeJunctions(): Array<{ x: number; y: number; color: string; branchColor: string }> {
    return this.treeLayout.getTreeJunctions(this.members, this.relationships, this.selectedMemberId);
  }

  onCanvasPointerDown(event:PointerEvent):void {
    if(event.button!==0 || (event.target as HTMLElement).closest('.dynamic-person-node'))return;
    const canvas=event.currentTarget as HTMLElement;
    this.panPointerId=event.pointerId;this.panStartX=event.clientX;this.panStartY=event.clientY;
    this.panOriginX=this.panX;this.panOriginY=this.panY;canvas.setPointerCapture(event.pointerId);
  }
  onCanvasPointerMove(event:PointerEvent):void {
    if(this.panPointerId!==event.pointerId)return;
    this.panX=this.panOriginX+event.clientX-this.panStartX;
    this.panY=this.panOriginY+event.clientY-this.panStartY;
  }
  onCanvasPointerUp(event:PointerEvent):void {
    if(this.panPointerId!==event.pointerId)return;
    this.panPointerId=null;
    const canvas=event.currentTarget as HTMLElement;
    if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
  }
  onCanvasWheel(event:WheelEvent):void {
    if(!event.ctrlKey)return;
    event.preventDefault();
    this.zoom=Math.max(60,Math.min(150,this.zoom+(event.deltaY<0?5:-5)));
  }

  private ancestorDistances(personId:string):Map<string,number>{
    const distances=new Map<string,number>(),queue:[string,number][]=[[personId,0]];
    while(queue.length){
      const [current,distance]=queue.shift()!;
      for(const link of this.relationships.filter(item=>(item.type==='parent-child'||item.type==='adoptive-parent-child')&&item.toPersonId===current)){
        if(!distances.has(link.fromPersonId)){distances.set(link.fromPersonId,distance+1);queue.push([link.fromPersonId,distance+1]);}
      }
    }
    return distances;
  }

  private gendered(term:string,gender:StoredFamilyMember['gender']):string{
    const forms:Record<string,[string,string,string]>={
      parent:['Parent','Father','Mother'],child:['Child','Son','Daughter'],
      sibling:['Sibling','Brother','Sister'],grandparent:['Grandparent','Grandfather','Grandmother'],
      grandchild:['Grandchild','Grandson','Granddaughter'],auntuncle:['Aunt / uncle','Uncle','Aunt'],
      nieceNephew:['Niece / nephew','Nephew','Niece']
    };
    const form=forms[term];
    if(!form)return term;
    return gender==='male'?form[1]:gender==='female'?form[2]:form[0];
  }

  private bloodRelationship(fromId:string,toId:string):string|null{
    if(fromId===toId)return 'Point of view';
    const target=this.members.find(person=>person.id===toId),fromAncestors=this.ancestorDistances(fromId),toAncestors=this.ancestorDistances(toId);
    const targetGender=target?.gender;
    const fromDistance=fromAncestors.get(toId);
    if(fromDistance!==undefined){
      if(fromDistance===1)return this.gendered('parent',targetGender);
      if(fromDistance===2)return this.gendered('grandparent',targetGender);
      return 'Great-'.repeat(Math.max(1,fromDistance-2))+this.gendered('grandparent',targetGender).toLocaleLowerCase();
    }
    const toDistance=toAncestors.get(fromId);
    if(toDistance!==undefined){
      if(toDistance===1)return this.gendered('child',targetGender);
      if(toDistance===2)return this.gendered('grandchild',targetGender);
      return 'Great-'.repeat(Math.max(1,toDistance-2))+this.gendered('grandchild',targetGender).toLocaleLowerCase();
    }
    const common=[...fromAncestors.entries()].filter(([id])=>toAncestors.has(id))
      .map(([id,distance])=>({id,from:distance,to:toAncestors.get(id)!}))
      .sort((a,b)=>(a.from+a.to)-(b.from+b.to)||Math.max(a.from,a.to)-Math.max(b.from,b.to));
    if(!common.length)return null;
    const nearest=common[0],a=nearest.from,b=nearest.to;
    if(a===1&&b===1){
      const sharedLinks=this.relationships.filter(link=>(link.type==='parent-child'||link.type==='adoptive-parent-child')&&link.toPersonId===fromId&&this.relationships.some(other=>(other.type==='parent-child'||other.type==='adoptive-parent-child')&&other.toPersonId===toId&&other.fromPersonId===link.fromPersonId));
      const label=this.gendered('sibling',targetGender);
      if(sharedLinks.some(link=>link.type==='adoptive-parent-child'))return 'Adoptive '+label.toLocaleLowerCase();
      return sharedLinks.length===1?'Half '+label.toLocaleLowerCase():label;
    }
    if(a===1&&b===2)return this.gendered('auntuncle',targetGender);
    if(a===2&&b===1)return this.gendered('nieceNephew',targetGender);
    if(a===1&&b>2)return 'Great-'.repeat(b-2)+this.gendered('nieceNephew',targetGender).toLocaleLowerCase();
    if(a>2&&b===1)return 'Great-'.repeat(a-2)+this.gendered('auntuncle',targetGender).toLocaleLowerCase();
    const degree=Math.min(a,b)-1,removal=Math.abs(a-b);
    const ordinal=['','first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'][degree]??(degree+'th');
    return ordinal+' cousin'+(removal?' '+removal+' time'+(removal===1?'':'s')+' removed':'');
  }

  relationshipToPov(memberId:string):string{
    if(memberId===this.selectedMemberId)return 'Point of view';
    const direct=this.relationships.find(link=>(link.fromPersonId===this.selectedMemberId&&link.toPersonId===memberId)||(link.toPersonId===this.selectedMemberId&&link.fromPersonId===memberId));
    const member=this.members.find(person=>person.id===memberId);
    if(direct?.type==='partner')return 'Spouse / partner';
    if(direct?.type==='guardian-child')return direct.fromPersonId===this.selectedMemberId?'Ward':'Guardian';
    if(direct?.type==='adoptive-parent-child')return direct.fromPersonId===memberId?'Adoptive parent':'Adoptive child';
    const blood=this.bloodRelationship(this.selectedMemberId,memberId);
    if(blood)return blood;
    // Relatives of the selected person's spouse are in-laws.
    const povPartner=this.relationships.find(link=>link.type==='partner'&&(link.fromPersonId===this.selectedMemberId||link.toPersonId===this.selectedMemberId));
    if(povPartner){
      const spouseId=povPartner.fromPersonId===this.selectedMemberId?povPartner.toPersonId:povPartner.fromPersonId;
      const spouseBlood=this.bloodRelationship(spouseId,memberId);
      if(spouseBlood){
        if(['Father','Mother','Parent'].includes(spouseBlood))return this.gendered('parent',member?.gender).replace('Parent','Parent')+'-in-law';
        if(['Son','Daughter','Child'].includes(spouseBlood))return this.gendered('child',member?.gender)==='Son'?'Son-in-law':this.gendered('child',member?.gender)==='Daughter'?'Daughter-in-law':'Child-in-law';
        if(['Grandfather','Grandmother','Grandparent'].includes(spouseBlood))return 'Grandparent-in-law';
        return spouseBlood.toLocaleLowerCase().replace(/s$/,'')+'-in-law';
      }
    }
    // A spouse of one of the POV's blood relatives is also an in-law.
    const targetPartner=this.relationships.find(link=>link.type==='partner'&&(link.fromPersonId===memberId||link.toPersonId===memberId));
    if(targetPartner){
      const spouseId=targetPartner.fromPersonId===memberId?targetPartner.toPersonId:targetPartner.fromPersonId;
      const spouseBlood=this.bloodRelationship(this.selectedMemberId,spouseId);
      if(spouseBlood){
        if(['Father','Mother','Parent'].includes(spouseBlood))return 'Step-parent';
        if(['Son','Daughter','Child'].includes(spouseBlood))return this.gendered('child',member?.gender)==='Son'?'Son-in-law':this.gendered('child',member?.gender)==='Daughter'?'Daughter-in-law':'Child-in-law';
        return spouseBlood.toLocaleLowerCase().replace(/s$/,'')+'-in-law';
      }
    }
    return 'Relative';
  }


  selectMember(memberId: string): void { this.selectedMemberId = memberId; }

  searchMembers(): void {
    const firstMatch = this.filteredMembers[0];
    if (firstMatch) this.selectedMemberId = firstMatch.id;
  }

  toggleSidebar(): void {
    this.isSidebarOpen = !this.isSidebarOpen;
    this.changeDetector.markForCheck();
  }

  toggleDetailsPanel(): void {
    this.isDetailsPanelOpen = !this.isDetailsPanelOpen;
    this.changeDetector.markForCheck();
  }

  openAddPerson(): void {
    this.formError = '';
    this.newPersonName = '';
    this.newMotherId = '';
    this.newFatherId = '';
    this.newSpouseIds = [];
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
    if (!this.editPersonName.trim()) {
      this.formError = 'Enter a name.';
      return;
    }
    this.saveStatus = 'Saving…';
    this.formError = '';
    try {
      const updated = await this.repository.updateMemberDetails(
        person.id, this.editPersonName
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
    const name=this.newPersonName.trim();
    if(!name){this.formError='Enter a name.';return;}
    if(this.newMotherId && this.newMotherId===this.newFatherId){this.formError='Choose different people for mother and father.';return;}
    const tones:StoredFamilyMember['tone'][]=['lavender','peach','mint','blue'];
    const member:StoredFamilyMember={id:globalThis.crypto?.randomUUID?.()??'person-'+Date.now(),name,gender:'unknown',initials:name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toLocaleUpperCase(),tone:tones[this.members.length%tones.length]};
    this.saveStatus='Saving…';this.formError='';
    try{
      const relationships=await this.repository.addMember(member,{motherId:this.newMotherId||undefined,fatherId:this.newFatherId||undefined,spouseIds:this.newSpouseIds});
      this.members.push(member);this.relationships.push(...relationships);
      this.selectedMemberId=member.id;this.searchTerm='';this.saveStatus='Saved on this device';this.closeAddPerson();
    }catch(error){this.formError=error instanceof Error?error.message:'Could not save this person.';this.saveStatus='Save failed';}
    this.changeDetector.markForCheck();
  }

  zoomIn(): void { this.zoom = Math.min(150, this.zoom + 10); }
  zoomOut(): void { this.zoom = Math.max(60, this.zoom - 10); }
  resetZoom(): void { this.zoom = 100; this.panX = 0; this.panY = 0; }
}