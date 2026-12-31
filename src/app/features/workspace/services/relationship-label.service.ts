import { Injectable } from '@angular/core';
import { StoredFamilyMember, StoredRelationship } from '../../../core/storage/family-tree.repository';

@Injectable({ providedIn: 'root' })
export class RelationshipLabelService {
  private ancestorDistances(personId: string, relationships: StoredRelationship[]): Map<string, number> {
    const distances=new Map<string,number>(),queue:[string,number][]=[[personId,0]];
    while(queue.length){
      const [current,distance]=queue.shift()!;
      for(const link of relationships.filter(item=>(item.type==='parent-child'||item.type==='adoptive-parent-child')&&item.toPersonId===current)){
        if(!distances.has(link.fromPersonId)){distances.set(link.fromPersonId,distance+1);queue.push([link.fromPersonId,distance+1]);}
      }
    }
    return distances;
  }

  private gendered(term: string, gender: StoredFamilyMember['gender']): string {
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

  private bloodRelationship(fromId: string, toId: string, members: StoredFamilyMember[], relationships: StoredRelationship[]): string | null {
    if(fromId===toId)return 'Point of view';
    const target=members.find(person=>person.id===toId),fromAncestors=this.ancestorDistances(fromId, relationships),toAncestors=this.ancestorDistances(toId, relationships);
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
      const sharedLinks=relationships.filter(link=>(link.type==='parent-child'||link.type==='adoptive-parent-child')&&link.toPersonId===fromId&&relationships.some(other=>(other.type==='parent-child'||other.type==='adoptive-parent-child')&&other.toPersonId===toId&&other.fromPersonId===link.fromPersonId));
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

  relationshipToPov(memberId: string, selectedMemberId: string, members: StoredFamilyMember[], relationships: StoredRelationship[]): string {
    if(memberId===selectedMemberId)return 'Point of view';
    const direct=relationships.find(link=>(link.fromPersonId===selectedMemberId&&link.toPersonId===memberId)||(link.toPersonId===selectedMemberId&&link.fromPersonId===memberId));
    const member=members.find(person=>person.id===memberId);
    if(direct?.type==='partner')return 'Spouse / partner';
    if(direct?.type==='guardian-child')return direct.fromPersonId===selectedMemberId?'Ward':'Guardian';
    if(direct?.type==='adoptive-parent-child')return direct.fromPersonId===memberId?'Adoptive parent':'Adoptive child';
    const blood=this.bloodRelationship(selectedMemberId, memberId, members, relationships);
    if(blood)return blood;
    // Relatives of the selected person's spouse are in-laws.
    const povPartner=relationships.find(link=>link.type==='partner'&&(link.fromPersonId===selectedMemberId||link.toPersonId===selectedMemberId));
    if(povPartner){
      const spouseId=povPartner.fromPersonId===selectedMemberId?povPartner.toPersonId:povPartner.fromPersonId;
      const spouseBlood=this.bloodRelationship(spouseId, memberId, members, relationships);
      if(spouseBlood){
        if(['Father','Mother','Parent'].includes(spouseBlood))return this.gendered('parent',member?.gender).replace('Parent','Parent')+'-in-law';
        if(['Son','Daughter','Child'].includes(spouseBlood))return this.gendered('child',member?.gender)==='Son'?'Son-in-law':this.gendered('child',member?.gender)==='Daughter'?'Daughter-in-law':'Child-in-law';
        if(['Grandfather','Grandmother','Grandparent'].includes(spouseBlood))return 'Grandparent-in-law';
        return spouseBlood.toLocaleLowerCase().replace(/s$/,'')+'-in-law';
      }
    }
    // A spouse of one of the POV's blood relatives is also an in-law.
    const targetPartner=relationships.find(link=>link.type==='partner'&&(link.fromPersonId===memberId||link.toPersonId===memberId));
    if(targetPartner){
      const spouseId=targetPartner.fromPersonId===memberId?targetPartner.toPersonId:targetPartner.fromPersonId;
      const spouseBlood=this.bloodRelationship(spouseId, memberId, members, relationships);
      if(spouseBlood){
        if(['Father','Mother','Parent'].includes(spouseBlood))return 'Step-parent';
        if(['Son','Daughter','Child'].includes(spouseBlood))return this.gendered('child',member?.gender)==='Son'?'Son-in-law':this.gendered('child',member?.gender)==='Daughter'?'Daughter-in-law':'Child-in-law';
        return spouseBlood.toLocaleLowerCase().replace(/s$/,'')+'-in-law';
      }
    }
    return 'Relative';
  }



}
