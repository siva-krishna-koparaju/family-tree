import { Injectable } from '@angular/core';
import { StoredFamilyMember, StoredRelationship } from '../../../core/storage/family-tree.repository';
type Gender = StoredFamilyMember['gender'];
@Injectable({ providedIn: 'root' })
export class RelationshipLabelService {\n  private cachedKey = '';\n  private cachedLabels = new Map<string, string>();
  private parents(id: string, links: StoredRelationship[]) { return links.filter(r => ['parent-child','adoptive-parent-child'].includes(r.type) && r.toPersonId === id); }
  private partners(id: string, links: StoredRelationship[]) { return links.filter(r => r.type === 'partner' && (r.fromPersonId === id || r.toPersonId === id)).map(r => r.fromPersonId === id ? r.toPersonId : r.fromPersonId); }
  private gender(g: Gender, neutral: string, male: string, female: string) { return g === 'male' ? male : g === 'female' ? female : neutral; }
  private ancestors(id: string, links: StoredRelationship[]) {
    const result = new Map<string,number>(), queue: Array<[string,number]> = [[id,0]];
    while(queue.length) { const [current,depth] = queue.shift()!; for(const p of this.parents(current,links)) if(!result.has(p.fromPersonId)) { result.set(p.fromPersonId,depth+1); queue.push([p.fromPersonId,depth+1]); } }
    return result;
  }
  private blood(from: string, to: string, people: StoredFamilyMember[], links: StoredRelationship[]): string | null {
    const target = people.find(p => p.id === to), g = target?.gender;
    if(from === to) return 'Self';
    const aMap = this.ancestors(from,links), bMap = this.ancestors(to,links);
    const aDirect = aMap.get(to), bDirect = bMap.get(from);
    if(aDirect !== undefined) return aDirect === 1 ? this.gender(g,'Parent','Father','Mother') : aDirect === 2 ? this.gender(g,'Grandparent','Grandfather','Grandmother') : 'Great-'.repeat(aDirect-2)+this.gender(g,'grandparent','grandfather','grandmother');
    if(bDirect !== undefined) return bDirect === 1 ? this.gender(g,'Child','Son','Daughter') : bDirect === 2 ? this.gender(g,'Grandchild','Grandson','Granddaughter') : 'Great-'.repeat(bDirect-2)+this.gender(g,'grandchild','grandson','granddaughter');
    const common = [...aMap.entries()].filter(([id])=>bMap.has(id)).map(([id,a])=>({a,b:bMap.get(id)!})).sort((x,y)=>x.a+x.b-y.a-y.b)[0];
    if(!common) return null;
    const {a,b}=common;
    if(a===1&&b===1) {
      const shared=this.parents(from,links).filter(p=>this.parents(to,links).some(q=>q.fromPersonId===p.fromPersonId));
      const adoptive=shared.length>0&&shared.every(p=>p.type==='adoptive-parent-child');
      return (adoptive?'Adoptive ':shared.length===1?'Half ':'')+this.gender(g,'sibling','brother','sister');
    }
    if(a===1&&b===2)return this.gender(g,'Aunt / uncle','Uncle','Aunt');
    if(a===2&&b===1)return this.gender(g,'Niece / nephew','Nephew','Niece');
    if(a===1&&b>2)return 'Great-'.repeat(b-2)+this.gender(g,'niece / nephew','nephew','niece');
    if(a>2&&b===1)return 'Great-'.repeat(a-2)+this.gender(g,'aunt / uncle','uncle','aunt');
    const degree=Math.min(a,b)-1, removed=Math.abs(a-b), ordinal=['','first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'][degree]??degree+'th';
    return ordinal+' cousin'+(removed?' '+removed+(removed===1?' time':' times')+' removed':'');
  }
  private resolve(memberId: string, povId: string, people: StoredFamilyMember[], links: StoredRelationship[]): string {
    if(memberId===povId)return 'Point of view';
    const person=people.find(p=>p.id===memberId), direct=links.find(r=>(r.fromPersonId===povId&&r.toPersonId===memberId)||(r.toPersonId===povId&&r.fromPersonId===memberId));
    if(direct?.type==='partner')return 'Spouse / partner';
    if(direct?.type==='guardian-child')return direct.fromPersonId===povId?'Ward':'Guardian';
    if(direct?.type==='adoptive-parent-child')return direct.fromPersonId===memberId?'Adoptive parent':'Adopted child';
    const blood=this.blood(povId,memberId,people,links); if(blood)return blood;
    for(const parent of this.parents(povId,links)) for(const spouse of this.partners(parent.fromPersonId,links)) {
      if(spouse===memberId)return this.gender(person?.gender,'Step-parent','Step-father','Step-mother');
      if(this.parents(memberId,links).some(p=>p.fromPersonId===spouse))return 'Step-'+this.gender(person?.gender,'sibling','brother','sister');
    }
    for(const spouse of this.partners(povId,links)) if(this.parents(memberId,links).some(p=>p.fromPersonId===spouse))return this.gender(person?.gender,'Step-child','Step-son','Step-daughter');
    for(const spouse of this.partners(povId,links)) {
      const rel=this.blood(spouse,memberId,people,links); if(!rel)continue;
      if(['Father','Mother','Parent'].includes(rel))return this.gender(person?.gender,'Parent-in-law','Father-in-law','Mother-in-law');
      if(['Son','Daughter','Child'].includes(rel))return this.gender(person?.gender,'Child-in-law','Son-in-law','Daughter-in-law');
      if(['Brother','Sister','sibling'].includes(rel))return this.gender(person?.gender,'Sibling-in-law','Brother-in-law','Sister-in-law');
      if(['Grandfather','Grandmother','Grandparent'].includes(rel))return 'Grandparent-in-law';
      if(['Uncle','Aunt','Aunt / uncle'].includes(rel))return this.gender(person?.gender,'Aunt / uncle-in-law','Uncle-in-law','Aunt-in-law');
      if(['Nephew','Niece','Niece / nephew'].includes(rel))return this.gender(person?.gender,'Niece / nephew-in-law','Nephew-in-law','Niece-in-law');
      return rel+'-in-law';
    }
    for(const spouse of this.partners(memberId,links)) { const rel=this.blood(povId,spouse,people,links); if(rel)return rel+'-in-law'; }
    return 'Relationship unknown';
  }
  relationshipToPov(memberId: string, povId: string, people: StoredFamilyMember[], links: StoredRelationship[]): string {
    const key = povId + '|' + people.map(person => person.id + ':' + person.gender).join(',') + '|' +
      links.map(link => link.id + ':' + link.fromPersonId + ':' + link.toPersonId + ':' + link.type).join(',');
    if (key !== this.cachedKey) {
      this.cachedKey = key;
      this.cachedLabels = new Map(people.map(person => [
        person.id, this.resolve(person.id, povId, people, links)
      ]));
    }
    return this.cachedLabels.get(memberId) ?? 'Relationship unknown';
  }
}
