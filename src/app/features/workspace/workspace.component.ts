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
  newPersonName = '';
  newParentType: 'mother' | 'father' | 'none' = 'none';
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
  get treeNodes(): Array<StoredFamilyMember & {x:number;y:number}> {
    const levels=new Map<string,number>(),root=this.selectedMemberId&&this.members.some(person=>person.id===this.selectedMemberId)?this.selectedMemberId:this.members[0]?.id;
    const links=this.relationships.filter(link=>link.type==='parent-child'||link.type==='adoptive-parent-child');
    if(root){levels.set(root,0);const queue=[root];while(queue.length){const id=queue.shift()!,level=levels.get(id)??0;
      for(const link of links){let next:string|undefined,step=0;if(link.fromPersonId===id){next=link.toPersonId;step=1;}else if(link.toPersonId===id){next=link.fromPersonId;step=-1;}if(next&&!levels.has(next)){levels.set(next,level+step);queue.push(next);}}
      for(const link of this.relationships.filter(item=>item.type==='partner')){const next=link.fromPersonId===id?link.toPersonId:link.toPersonId===id?link.fromPersonId:undefined;if(next&&!levels.has(next)){levels.set(next,level);queue.push(next);}}
      const parentIds=links.filter(link=>link.toPersonId===id).map(link=>link.fromPersonId);for(const siblingLink of links.filter(link=>parentIds.includes(link.fromPersonId))){const next=siblingLink.toPersonId;if(next!==id&&!levels.has(next)){levels.set(next,level);queue.push(next);}}
    }}
    const disconnected=Math.max(0,...levels.values())+2;for(const person of this.members)if(!levels.has(person.id))levels.set(person.id,disconnected);
    const minLevel=Math.min(0,...levels.values()),rows=new Map<number,StoredFamilyMember[]>();
    for(const person of this.members){const level=levels.get(person.id)??0,row=rows.get(level)??[];row.push(person);rows.set(level,row);}
    const nodes:Array<StoredFamilyMember & {x:number;y:number}>=[];
    for(const [level,people] of rows){people.sort((a,b)=>a.name.localeCompare(b.name));const rootIndex=people.findIndex(person=>person.id===root);if(rootIndex>=0){const [pov]=people.splice(rootIndex,1);people.splice(Math.floor(people.length/2),0,pov);}const width=people.length*220,canvas=Math.max(980,width+240),left=(canvas-width)/2;people.forEach((person,index)=>nodes.push({...person,x:left+index*220+110,y:120+(level-minLevel)*190}));}
    return nodes;
  }
  get treeConnectors(): Array<{path:string;type:RelationshipType}> {
    const positions=new Map(this.treeNodes.map(node=>[node.id,node]));
    const links=this.relationships.filter(link=>positions.has(link.fromPersonId)&&positions.has(link.toPersonId));
    const paths:Array<{path:string;type:RelationshipType}>=[];
    // Partner links are drawn independently so a couple reads as one parental unit.
    for(const link of links.filter(item=>item.type==='partner')){
      const left=positions.get(link.fromPersonId)!,right=positions.get(link.toPersonId)!;
      if(Math.abs(left.y-right.y)>1)continue;
      const x1=Math.min(left.x,right.x),x2=Math.max(left.x,right.x),y=left.y+29;
      paths.push({path:'M '+x1+' '+y+' L '+x2+' '+y,type:'partner'});
    }
    const parentLinks=links.filter(link=>link.type==='parent-child'||link.type==='adoptive-parent-child');
    const childGroups=new Map<string,{parents:string[];children:string[]}>();
    for(const link of parentLinks){
      const parents=[...new Set(parentLinks.filter(item=>item.toPersonId===link.toPersonId).map(item=>item.fromPersonId))].sort();
      const key=parents.join('|'),group=childGroups.get(key)??{parents,children:[]};
      if(!group.children.includes(link.toPersonId))group.children.push(link.toPersonId);
      childGroups.set(key,group);
    }
    for(const group of childGroups.values()){
      const parents=group.parents.map(id=>positions.get(id)).filter((node):node is NonNullable<typeof node>=>!!node);
      const children=group.children.map(id=>positions.get(id)).filter((node):node is NonNullable<typeof node>=>!!node);
      if(!parents.length||!children.length)continue;
      const parentBottom=Math.max(...parents.map(node=>node.y+58));
      const childTop=Math.min(...children.map(node=>node.y));
      if(childTop<=parentBottom)continue;
      const coupleCenter=(Math.min(...parents.map(node=>node.x))+Math.max(...parents.map(node=>node.x)))/2;
      const childBusY=parentBottom+Math.max(22,(childTop-parentBottom)*0.48);
      const childXs=children.map(node=>node.x),left=Math.min(...childXs),right=Math.max(...childXs);
      // Join the parents as one unit, then drop from the centre to the sibling bus.
      if(parents.length>1){
        const parentXs=parents.map(node=>node.x),pLeft=Math.min(...parentXs),pRight=Math.max(...parentXs);
        paths.push({path:'M '+pLeft+' '+(parents[0].y+58)+' L '+pLeft+' '+(parents[0].y+86),type:'partner'});
        paths.push({path:'M '+pLeft+' '+(parents[0].y+86)+' L '+pRight+' '+(parents[0].y+86),type:'partner'});
      }
      paths.push({path:'M '+coupleCenter+' '+parentBottom+' L '+coupleCenter+' '+childBusY,type:'parent-child'});
      if(children.length>1)paths.push({path:'M '+left+' '+childBusY+' L '+right+' '+childBusY,type:'parent-child'});
      for(const child of children)paths.push({path:'M '+child.x+' '+childBusY+' L '+child.x+' '+child.y,type:'parent-child'});
    }
    return paths;
  }

  relationshipToPov(memberId:string):string {
    if(memberId===this.selectedMemberId)return 'Point of view';
    const direct=this.relationships.find(link=>(link.fromPersonId===this.selectedMemberId&&link.toPersonId===memberId)||(link.toPersonId===this.selectedMemberId&&link.fromPersonId===memberId));
    if(direct?.type==='partner')return 'Spouse / partner';
    const relative=this.members.find(person=>person.id===memberId);
    if(direct?.type==='parent-child')return direct.fromPersonId===memberId?(relative?.gender==='female'?'Mother':relative?.gender==='male'?'Father':'Parent'):(relative?.gender==='female'?'Daughter':relative?.gender==='male'?'Son':'Child');
    if(direct?.type==='adoptive-parent-child')return direct.fromPersonId===memberId?'Adoptive parent':'Adoptive child';
    const mine=this.relationships.filter(link=>link.toPersonId===this.selectedMemberId&&(link.type==='parent-child'||link.type==='adoptive-parent-child')).map(link=>link.fromPersonId),theirs=this.relationships.filter(link=>link.toPersonId===memberId&&(link.type==='parent-child'||link.type==='adoptive-parent-child')).map(link=>link.fromPersonId);
    if(mine.some(id=>theirs.includes(id)))return 'Sibling';
    if(mine.some(id=>this.relationships.some(link=>link.fromPersonId===memberId&&link.toPersonId===id&&link.type==='parent-child')))return 'Grandparent';
    const myChildren=this.relationships.filter(link=>link.fromPersonId===this.selectedMemberId&&link.type==='parent-child').map(link=>link.toPersonId);
    if(myChildren.some(id=>this.relationships.some(link=>link.fromPersonId===id&&link.toPersonId===memberId&&link.type==='parent-child')))return 'Grandchild';
    return 'Relative';
  }

  selectMember(memberId: string): void { this.selectedMemberId = memberId; }

  searchMembers(): void {
    const firstMatch = this.filteredMembers[0];
    if (firstMatch) this.selectedMemberId = firstMatch.id;
  }

  openAddPerson(): void {
    this.formError = '';
    this.newPersonName = '';
    this.newParentType = 'none';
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
    const name=this.newPersonName.trim();if(!name){this.formError='Enter a name.';return;}
    const tones:StoredFamilyMember['tone'][]=['lavender','peach','mint','blue'];
    const gender=this.newParentType==='mother'?'female':this.newParentType==='father'?'male':'unknown';
    const member:StoredFamilyMember={id:globalThis.crypto?.randomUUID?.()??'person-'+Date.now(),name,gender,initials:name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toLocaleUpperCase(),tone:tones[this.members.length%tones.length]};
    const povId=this.selectedMemberId;
    this.saveStatus='Saving…';this.formError='';
    try{const relationship=await this.repository.addMember(member,this.newParentType==='none'?'':povId,'parent-child','related-is-parent',gender);this.members.push(member);if(relationship)this.relationships.push(relationship);this.selectedMemberId=povId;this.searchTerm='';this.saveStatus='Saved on this device';this.closeAddPerson();}
    catch(error){this.formError=error instanceof Error?error.message:'Could not save this person.';this.saveStatus='Save failed';}
    this.changeDetector.markForCheck();
  }

  zoomIn(): void { this.zoom = Math.min(150, this.zoom + 10); }
  zoomOut(): void { this.zoom = Math.max(60, this.zoom - 10); }
  resetZoom(): void { this.zoom = 100; }
}