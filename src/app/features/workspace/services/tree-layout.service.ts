import { Injectable } from '@angular/core';
import { StoredFamilyMember, StoredRelationship } from '../../../core/storage/family-tree.repository';
import { RelationshipType } from '../../../core/models/relationship.model';

@Injectable({ providedIn: 'root' })
export class TreeLayoutService {
  getTreeNodes(members: StoredFamilyMember[], relationships: StoredRelationship[], selectedMemberId: string): Array<StoredFamilyMember & {x:number;y:number}> {
    const levels=new Map<string,number>(),root=selectedMemberId&&members.some(person=>person.id===selectedMemberId)?selectedMemberId:members[0]?.id;
    const links=relationships.filter(link=>link.type==='parent-child'||link.type==='adoptive-parent-child');
    if(root){levels.set(root,0);const queue=[root];while(queue.length){const id=queue.shift()!,level=levels.get(id)??0;
      for(const link of links){let next:string|undefined,step=0;if(link.fromPersonId===id){next=link.toPersonId;step=1;}else if(link.toPersonId===id){next=link.fromPersonId;step=-1;}if(next&&!levels.has(next)){levels.set(next,level+step);queue.push(next);}}
      for(const link of relationships.filter(item=>item.type==='partner')){const next=link.fromPersonId===id?link.toPersonId:link.toPersonId===id?link.fromPersonId:undefined;if(next&&!levels.has(next)){levels.set(next,level);queue.push(next);}}
      const parentIds=links.filter(link=>link.toPersonId===id).map(link=>link.fromPersonId);for(const siblingLink of links.filter(link=>parentIds.includes(link.fromPersonId))){const next=siblingLink.toPersonId;if(next!==id&&!levels.has(next)){levels.set(next,level);queue.push(next);}}
    }}
    const disconnected=Math.max(0,...levels.values())+2;for(const person of members)if(!levels.has(person.id))levels.set(person.id,disconnected);
    const minLevel=Math.min(0,...levels.values()),rows=new Map<number,StoredFamilyMember[]>();
    for(const person of members){const level=levels.get(person.id)??0,row=rows.get(level)??[];row.push(person);rows.set(level,row);}
    const nodes:Array<StoredFamilyMember & {x:number;y:number}>=[];
    for(const [level,people] of rows){
      const byId=new Map(people.map(person=>[person.id,person])),parent=new Map(people.map(person=>[person.id,person.id]));
      const find=(id:string):string=>{const p=parent.get(id)??id;if(p===id)return id;const rootId=find(p);parent.set(id,rootId);return rootId;};
      for(const link of relationships.filter(item=>item.type==='partner'&&byId.has(item.fromPersonId)&&byId.has(item.toPersonId)))parent.set(find(link.toPersonId),find(link.fromPersonId));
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

  private getFamilyConnectorGroups(relationships: StoredRelationship[]): Array<{parents:string[];children:string[]}> {
    const links=relationships.filter(link=>link.type==='parent-child'||link.type==='adoptive-parent-child');
    const groups=new Map<string,{parents:string[];children:string[]}>();
    for(const link of links){
      const parents=[...new Set(links.filter(item=>item.toPersonId===link.toPersonId).map(item=>item.fromPersonId))].sort();
      const key=parents.join('|'),group=groups.get(key)??{parents,children:[]};
      if(!group.children.includes(link.toPersonId))group.children.push(link.toPersonId);
      groups.set(key,group);
    }
    // Keep each exact parent set separate. A shared parent with different partners
    // must have a separate junction and only the children of that parent set.
    return [...groups.values()];
  }

  getTreeConnectors(members: StoredFamilyMember[], relationships: StoredRelationship[], selectedMemberId: string): Array<{path:string;type:RelationshipType;color:string}> {
    const positions=new Map(this.getTreeNodes(members, relationships, selectedMemberId).map(node=>[node.id,node]));
    const palette=['#7886d8','#d49a62','#62a995','#b47bb8','#5b9ac5','#c47d83','#8c9d59','#9a83c7'];
    const paths:Array<{path:string;type:RelationshipType;color:string}>=[];
    this.getFamilyConnectorGroups(relationships).forEach((group,index)=>{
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
        if(children.length===1){
          // A single parent and single child need one clean edge-to-edge link.
          const child=children[0];
          paths.push({path:this.roundedOrthogonalPath([
            {x:parentX,y:parentBottom},{x:cardCenter(child),y:child.y}
          ],0),type:'parent-child',color});
          return;
        }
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

  getTreeJunctions(members: StoredFamilyMember[], relationships: StoredRelationship[], selectedMemberId: string): Array<{x:number;y:number;color:string;branchColor:string}> {
    const positions=new Map(this.getTreeNodes(members, relationships, selectedMemberId).map(node=>[node.id,node]));
    const palette=['#7886d8','#d49a62','#62a995','#b47bb8','#5b9ac5','#c47d83','#8c9d59','#9a83c7'];
    const points:Array<{x:number;y:number;color:string;branchColor:string}>=[];
    this.getFamilyConnectorGroups(relationships).forEach((group,index)=>{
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


}
