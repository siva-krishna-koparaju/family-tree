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
  panX = 0;
  panY = 0;
  private panPointerId: number | null = null;
  private panStartX = 0;
  private panStartY = 0;
  private panOriginX = 0;
  private panOriginY = 0;
  searchTerm = '';
  isDetailsPanelOpen = true;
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
    for(const [level,people] of rows){
      const byId=new Map(people.map(person=>[person.id,person])),parent=new Map(people.map(person=>[person.id,person.id]));
      const find=(id:string):string=>{const p=parent.get(id)??id;if(p===id)return id;const rootId=find(p);parent.set(id,rootId);return rootId;};
      for(const link of this.relationships.filter(item=>item.type==='partner'&&byId.has(item.fromPersonId)&&byId.has(item.toPersonId)))parent.set(find(link.toPersonId),find(link.fromPersonId));
      const clusters=new Map<string,StoredFamilyMember[]>();
      for(const person of people){const key=find(person.id),cluster=clusters.get(key)??[];cluster.push(person);clusters.set(key,cluster);}
      const orderedClusters=[...clusters.values()].map(cluster=>cluster.sort((a,b)=>a.name.localeCompare(b.name))).sort((a,b)=>a[0].name.localeCompare(b[0].name));
      const povCluster=orderedClusters.findIndex(cluster=>cluster.some(person=>person.id===root));
      if(povCluster>=0){const [cluster]=orderedClusters.splice(povCluster,1);orderedClusters.splice(Math.floor(orderedClusters.length/2),0,cluster);}
      const ordered=orderedClusters.flat(),width=ordered.length*220,canvas=Math.max(980,width+240),left=(canvas-width)/2;
      ordered.forEach((person,index)=>nodes.push({...person,x:left+index*220+110,y:120+(level-minLevel)*190}));
    }
    return nodes;
  }
  private roundedOrthogonalPath(points:Array<{x:number;y:number}>,radius=9):string {
    if(points.length<2)return '';
    let d='M '+points[0].x+' '+points[0].y;
    for(let i=1;i<points.length-1;i++){
      const previous=points[i-1],corner=points[i],next=points[i+1];
      const beforeX=corner.x-previous.x,beforeY=corner.y-previous.y,afterX=next.x-corner.x,afterY=next.y-corner.y;
      const beforeLength=Math.hypot(beforeX,beforeY),afterLength=Math.hypot(afterX,afterY);
      if(!beforeLength||!afterLength){d+=' L '+corner.x+' '+corner.y;continue;}
      const r=Math.min(radius,beforeLength/2,afterLength/2);
      const entry={x:corner.x-beforeX/beforeLength*r,y:corner.y-beforeY/beforeLength*r};
      const exit={x:corner.x+afterX/afterLength*r,y:corner.y+afterY/afterLength*r};
      d+=' L '+entry.x+' '+entry.y+' Q '+corner.x+' '+corner.y+' '+exit.x+' '+exit.y;
    }
    const last=points[points.length-1];return d+' L '+last.x+' '+last.y;
  }

  private get familyConnectorGroups(): Array<{parents:string[];children:string[]}> {
    const links=this.relationships.filter(link=>link.type==='parent-child'||link.type==='adoptive-parent-child');
    const groups=new Map<string,{parents:string[];children:string[]}>();
    for(const link of links){
      const parents=[...new Set(links.filter(item=>item.toPersonId===link.toPersonId).map(item=>item.fromPersonId))].sort();
      const key=parents.join('|'),group=groups.get(key)??{parents,children:[]};
      if(!group.children.includes(link.toPersonId))group.children.push(link.toPersonId);
      groups.set(key,group);
    }
    // Merge parent groups that share at least one parent. In a multiple-partner
    // family, overlapping parent pairs belong to one family network and should
    // share a single junction rather than creating a junction for every pair.
    const merged:Array<{parents:Set<string>;children:Set<string>}>= [];
    for(const group of groups.values()){
      const parents=new Set(group.parents),children=new Set(group.children);
      const overlaps=merged.filter(existing=>[...parents].some(id=>existing.parents.has(id)));
      for(const existing of overlaps){
        for(const id of existing.parents)parents.add(id);
        for(const id of existing.children)children.add(id);
        merged.splice(merged.indexOf(existing),1);
      }
      merged.push({parents,children});
    }
    return merged.map(group=>({parents:[...group.parents],children:[...group.children]}));
  }

  get treeConnectors(): Array<{path:string;type:RelationshipType;color:string}> {
    const positions=new Map(this.treeNodes.map(node=>[node.id,node]));
    const palette=['#7886d8','#d49a62','#62a995','#b47bb8','#5b9ac5','#c47d83','#8c9d59','#9a83c7'];
    const paths:Array<{path:string;type:RelationshipType;color:string}>=[];
    this.familyConnectorGroups.forEach((group,index)=>{
      const color=palette[index%palette.length];
      const branchColor=palette[(index+1)%palette.length];
      const parents=group.parents.map(id=>positions.get(id)).filter((node):node is NonNullable<typeof node>=>!!node);
      const children=group.children.map(id=>positions.get(id)).filter((node):node is NonNullable<typeof node>=>!!node);
      if(!parents.length||!children.length)return;
      const cardCenter=(node:StoredFamilyMember & {x:number;y:number})=>node.x;
      const parentBottom=Math.max(...parents.map(node=>node.y+59));
      const childTop=Math.min(...children.map(node=>node.y));
      if(childTop<=parentBottom)return;
      const parentXs=parents.map(cardCenter),left=Math.min(...parentXs),right=Math.max(...parentXs);
      const center=(left+right)/2;
      if(parents.length===1){
        const parentX=parentXs[0];
        const childBusY=parentBottom+Math.max(28,(childTop-parentBottom)*0.48)+index*14;
        for(const child of children)paths.push({path:this.roundedOrthogonalPath([
          {x:parentX,y:parentBottom},{x:parentX,y:childBusY},
          {x:cardCenter(child),y:childBusY},{x:cardCenter(child),y:child.y}
        ],16),type:'parent-child',color});
        return;
      }
      // Give overlapping blended-family groups separate routing lanes.
      // This keeps distinct parent sets from drawing over the same horizontal bus.
      const laneOffset=index*16;
      const parentJoinY=parentBottom+18+laneOffset;
      const junctionY=parentBottom+Math.max(38,(childTop-parentBottom)*0.48)+laneOffset;
      // Draw each route as one continuous path so every 90-degree turn is rounded.
      for(const parent of parents)paths.push({path:this.roundedOrthogonalPath([
        {x:cardCenter(parent),y:parentBottom},{x:cardCenter(parent),y:parentJoinY},
        {x:center,y:parentJoinY},{x:center,y:junctionY}
      ],16),type:'parent-child',color});
      // The family junction is the visual hand-off: descendants continue in a
      // fresh color so the incoming parent line is distinct from child branches.
      for(const child of children)paths.push({path:this.roundedOrthogonalPath([
        {x:center,y:junctionY},{x:cardCenter(child),y:junctionY},{x:cardCenter(child),y:child.y}
      ],16),type:'parent-child',color:branchColor});
    });
    return paths;
  }

  get treeJunctions(): Array<{x:number;y:number;color:string;branchColor:string}> {
    const positions=new Map(this.treeNodes.map(node=>[node.id,node]));
    const palette=['#7886d8','#d49a62','#62a995','#b47bb8','#5b9ac5','#c47d83','#8c9d59','#9a83c7'];
    const points:Array<{x:number;y:number;color:string;branchColor:string}>=[];
    this.familyConnectorGroups.forEach((group,index)=>{
      if(group.parents.length<2)return;
      const parents=group.parents.map(id=>positions.get(id)).filter((node):node is NonNullable<typeof node>=>!!node);
      const children=group.children.map(id=>positions.get(id)).filter((node):node is NonNullable<typeof node>=>!!node);
      if(parents.length<2||!children.length)return;
      const bottom=Math.max(...parents.map(node=>node.y+59)),top=Math.min(...children.map(node=>node.y));
      if(top<=bottom)return;
      points.push({x:(Math.min(...parents.map(node=>node.x))+Math.max(...parents.map(node=>node.x)))/2,y:bottom+Math.max(38,(top-bottom)*0.48)+index*16,color:palette[index%palette.length],branchColor:palette[(index+1)%palette.length]});
    });
    return points;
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