const UNIT=30;
const blank=()=>({walls:[],items:[],sample:false});
const segments=[[100,100,760,100],[100,100,100,490],[760,100,760,490],[100,490,580,490],[631,490,760,490],[300,100,300,267],[550,100,550,267],[100,267,219,267],[259,267,466,267],[507,267,669,267],[709,267,760,267],[100,325,332,325],[377,325,444,325],[444,325,444,490],[444,325,526,325],[571,325,760,325]];
const seed={sample:true,walls:segments.map(([x,y,u,v],i)=>({id:'w'+i,x,y,u,v})),items:[
{id:'camera1',type:'camera',x:100,y:339,mount:{wallId:'w1',t:239/390},angle:34,fov:66,range:5.7,show:true,n:1},
{id:'rack1',type:'rack',x:723,y:158,n:1},{id:'ap1',type:'ap',x:425,y:291,n:1},{id:'dome1',type:'dome',x:744,y:474,angle:218,fov:85,range:3.6,show:true,n:1}]};
const line=(x,y,u,v,attr='')=>'<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" '+attr+'/>';
const sampleGlazing={
 w0:[[35/660,159/660],[236/660,395/660],[490/660,604/660]],
 w1:[[69/390,122/390]],
 w2:[[263/390,325/390]],
 w3:[[63/480,192/480],[244/480,310/480]],
};
function wallGlazing(plan,wall){
 return wall.glazing??(plan.sample?sampleGlazing[wall.id]:null)??[];
}
function windowsArt(plan){
 return plan.walls.flatMap(wall=>wallGlazing(plan,wall).map(([from,to])=>{
  const {x,y,u,v}=wallSpan(wall,{from,to});
  return line(x,y,u,v,'stroke="var(--canvas)" stroke-width="4"')+
   line(x,y,u,v,'stroke="var(--glass)" stroke-width="1"');
 })).join('');
}
function wallSpan(wall,opening){
 const dx=wall.u-wall.x,dy=wall.v-wall.y;
 return {x:wall.x+dx*opening.from,y:wall.y+dy*opening.from,u:wall.x+dx*opening.to,v:wall.y+dy*opening.to};
}
function windowMark(span,id,highlight){
 if(span.edges?.length>1){
  const {edges}=span;
  const points=[[edges[0].x,edges[0].y],...edges.map(e=>[e.u,e.v])];
  return '<g '+(id?'data-item="'+id+'" data-wall-window':'pointer-events="none" data-window-preview')+'>'+
   shapeStroke(points,'stroke="transparent" stroke-width="13" vector-effect="non-scaling-stroke"')+
   shapeStroke(points,'stroke="var(--canvas)" stroke-width="6.4"')+
   shapeStroke(points,'stroke="'+(highlight?'var(--mint)':'var(--glass)')+'" stroke-width="3.4"')+
   shapeStroke(points,'stroke="var(--canvas)" stroke-width="1.7"')+'</g>';
 }
 const dx=span.u-span.x,dy=span.v-span.y;
 const width=Math.hypot(dx,dy),angle=Math.atan2(dy,dx)*180/Math.PI;
 const color=highlight?'var(--mint)':'var(--glass)';
 const hit=id?'<rect x="0" y="-7" width="'+width+'" height="14" fill="transparent"/>':'';
 return '<g '+(id?'data-item="'+id+'" data-wall-window':'pointer-events="none" data-window-preview')+' transform="translate('+span.x+' '+span.y+') rotate('+angle+')">'+hit+
  '<rect x="0" y="-3" width="'+width+'" height="6" fill="var(--canvas)" stroke="'+color+'" stroke-width=".8"/>'+
  line(0,0,width,0,'stroke="'+color+'" stroke-width="1"')+'</g>';
}
const isCam=t=>t==='camera'||t==='dome';
const rad=a=>a*Math.PI/180;
function columnEdges(items){
 const [width,height]=architecturalSizes.column;
 return items.filter(item=>item.type==='column').flatMap(item=>{
  const scale=(item.scale??100)/100;
  const angle=rad(item.rotation??0), cos=Math.cos(angle), sin=Math.sin(angle);
  const x=(width/2-1)*scale,y=(height/2-1)*scale;
  const corners=[[-x,-y],[x,-y],[x,y],[-x,y]].map(([u,v])=>({
   x:item.x+u*cos-v*sin,y:item.y+u*sin+v*cos,
  }));
  return corners.map((start,i)=>{
   const end=corners[(i+1)%corners.length];
   return {...start,u:end.x,v:end.y};
  });
 });
}
const apRange=item=>item.apRadius??5;
function accessPointCoverage(item){
 return '<circle data-ap-coverage="'+item.id+'" cx="'+item.x+'" cy="'+item.y+'" r="'+(apRange(item)*UNIT)+'" fill="var(--ap)" fill-opacity=".08" stroke="var(--ap)" stroke-opacity=".55" stroke-dasharray="2 5" stroke-linecap="round" stroke-width="1.3" vector-effect="non-scaling-stroke" pointer-events="none"/>';
}
function coverage(item,walls,interactive=false,active=false){
 const angles=[];
 const half=item.fov/2, max=item.range*UNIT;
 for(let angle=-half;angle<half;angle+=2)angles.push(angle);
 angles.push(half);

 // Rays just to either side of a corner capture the change in visibility.
 const obstacles=walls.map(wall=>{
  for(const [x,y] of [[wall.x,wall.y],[wall.u,wall.v]]){
   const bearing=Math.atan2(y-item.y,x-item.x)*180/Math.PI;
   const relative=((bearing-item.angle+540)%360+360)%360-180;
   if(Math.abs(relative)<half)angles.push(relative-.001,relative,relative+.001);
  }
  const sx=wall.u-wall.x, sy=wall.v-wall.y;
  const ax=wall.x-item.x, ay=wall.y-item.y;
  return {sx,sy,ax,ay,cross:ax*sy-ay*sx};
 });

 const points=angles.sort((a,b)=>a-b).map(angle=>{
  const radians=rad(item.angle+angle);
  const dx=Math.cos(radians), dy=Math.sin(radians);
  let length=max;
  for(const wall of obstacles){
   const denominator=dx*wall.sy-dy*wall.sx;
   if(Math.abs(denominator)<1e-8)continue;
   const distance=wall.cross/denominator;
   if(distance<=.01||distance>=length)continue;
   const position=(wall.ax*dy-wall.ay*dx)/denominator;
   if(position>=0&&position<=1)length=distance;
  }
  return (item.x+dx*length).toFixed(2)+','+(item.y+dy*length).toFixed(2);
 });
 const control=interactive?' data-coverage="'+item.id+'" pointer-events="visiblePainted" class="'+(active?'coverage-angle active-coverage':'coverage-angle')+'"':'';
 return '<g pointer-events="none"><radialGradient id="g'+item.id+'" gradientUnits="userSpaceOnUse" cx="'+item.x+'" cy="'+item.y+'" r="'+max+'"><stop stop-color="var(--cam)" stop-opacity=".38"/><stop offset="1" stop-color="var(--cam)" stop-opacity=".09"/></radialGradient><polygon'+control+' points="'+item.x+','+item.y+' '+points.join(' ')+'" fill="url(#g'+item.id+')" stroke="var(--cam)" stroke-opacity="'+(active?1:.68)+'" stroke-dasharray="4 3" stroke-width="'+(active?2:1.15)+'"/></g>';
}
function componentOpacity(o){return (100-(o.transparency??0))/100}

function marker(o,active){
 const [,,color]=equipment[o.type];
 const outline=active?'<rect x="-18" y="-18" width="36" height="36" rx="10" fill="none" stroke="currentColor" stroke-dasharray="3 2"/>':'';
 return '<g data-item="'+o.id+'" transform="translate('+o.x+' '+o.y+') scale('+((o.scale??100)/100)+')" style="color:var(--'+color+');cursor:grab"><title>'+englishName(o.type)+' '+o.n+'</title>'+
 outline+'<g opacity="'+componentOpacity(o)+'">'+
 '<rect x="-13.5" y="-13.5" width="27" height="27" rx="6" fill="var(--card)" stroke="currentColor" stroke-width="1.5"/>'+
 '<g transform="translate(-9 -9) scale(.75)" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">'+paths[o.type]+'</g></g></g>';
}


function presetMarker(o,active){
 const [,,color,width,height]=presets[o.type];
 const rotation=(o.gap?.angle??0)+(o.rotation??0);
 const scale=o.gap?o.gap.width/width:(o.scale??100)/100;
 const top=o.gap?0:-height/2;
 const mirror=o.mirrored?-1:1;
 const office=officeSymbols.has(o.type);
 const meeting=Boolean(meetingWidths[o.type]);
 const architectural=Boolean(architecturalSizes[o.type]);
 const strokeWidth=meeting?1.4:architectural?1.35:1.25;
 const sizing=meeting||architectural?'':' scale('+(width/24)+' '+(height/24)+')';
 return '<g data-item="'+o.id+'" transform="translate('+o.x+' '+o.y+') rotate('+rotation+') scale('+(mirror===1?scale:-scale+' '+scale)+')"  style="color:var(--'+(office?'furn':color)+');cursor:grab"><title>'+englishName(o.type)+'</title>'+
 '<rect x="'+(-width/2)+'" y="'+top+'" width="'+width+'" height="'+height+'" fill="transparent" stroke="'+(active?'var(--mint)':'none')+'" stroke-dasharray="3 2" rx="3"/>'+
 '<g transform="translate('+(-width/2)+' '+top+')'+sizing+'" opacity="'+componentOpacity(o)+'" class="'+(office?'office-symbol':'')+(meeting?' meeting-plan':'')+'" fill="none" stroke="currentColor" stroke-width="'+strokeWidth+'" stroke-linecap="round" stroke-linejoin="round">'+paths[o.type]+'</g></g>';
}
function roomWalls(a,b){
 return [
  {...a,u:b.x,v:a.y},{x:b.x,y:a.y,u:b.x,v:b.y},
  {...b,u:a.x,v:b.y},{x:a.x,y:b.y,u:a.x,v:a.y},
 ];
}

function shapeEdges(points){
 return points.slice(1).map(([u,v],i)=>({x:points[i][0],y:points[i][1],u,v}));
}
function circularPoints(x,y,r,angle,sweep){
 const count=Math.max(2,Math.ceil(Math.abs(sweep)*24));
 return Array.from({length:count+1},(_,i)=>{
  const a=angle+sweep*i/count;
  return [x+r*Math.cos(a),y+r*Math.sin(a)];
 });
}
function arcPoints(a,b,handle){
 const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
 const nx=-dy/length,ny=dx/length;
 const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
 const h=(handle.x-mx)*nx+(handle.y-my)*ny;
 if(Math.abs(h)<.1)return [[a.x,a.y],[b.x,b.y]];
 const offset=(h*h-length*length/4)/(2*h);
 const x=mx+nx*offset,y=my+ny*offset;
 const points=circularPoints(x,y,Math.hypot(a.x-x,a.y-y),Math.atan2(a.y-y,a.x-x),-4*Math.atan2(h,length/2));
 points[0]=[a.x,a.y];
 points[points.length-1]=[b.x,b.y];
 return points;
}
function drawingStroke(item,active){
 const width=Number.isFinite(item.strokeWidth)&&item.strokeWidth>=.3&&item.strokeWidth<=18?item.strokeWidth:5.6;
 const color=active?'var(--mint)':/^#[0-9a-f]{6}$/i.test(item.color)?item.color:'var(--wall)';
 return 'stroke="'+color+'" stroke-width="'+width+'"';
}
function shapeStroke(points,attributes){
 return '<polyline points="'+points.map(point=>point.join(',')).join(' ')+'" fill="none" stroke-linecap="round" stroke-linejoin="round" '+attributes+'/>';
}
function segmentOutsideBrush(edge,point,radius){
 const dx=edge.u-edge.x,dy=edge.v-edge.y,lengthSquared=dx*dx+dy*dy;
 if(!lengthSquared)return [[0,1]];
 const x=point.x-edge.x,y=point.y-edge.y;
 const projection=(x*dx+y*dy)/lengthSquared;
 const side=(x*dy-y*dx)**2/lengthSquared;
 if(side>=radius*radius)return [[0,1]];
 const delta=Math.sqrt((radius*radius-side)/lengthSquared);
 const from=Math.max(0,projection-delta),to=Math.min(1,projection+delta);
 if(from>=to)return [[0,1]];
 return [[0,from],[to,1]].filter(([a,b])=>(b-a)*Math.sqrt(lengthSquared)>.01);
}
function sightWalls(plan){
 const openings=new Map();
 for(const item of plan.items){
  if(!item.opening)continue;
  const {wallId,from,to}=item.opening;
  if(!openings.has(wallId))openings.set(wallId,[]);
  openings.get(wallId).push({from,to});
 }
 return wallHosts(plan).flatMap(wall=>{
  const gaps=[...(openings.get(wall.id)??[]),...wallGlazing(plan,wall).map(([from,to])=>({from,to}))];
  if(!gaps.length)return hostSection(wall,0,1);
  const visible=[];
  let from=0;
  for(const gap of gaps.sort((a,b)=>a.from-b.from)){
   if(gap.from>from)visible.push(...hostSection(wall,from,gap.from));
   from=Math.max(from,gap.to);
  }
  if(from<1)visible.push(...hostSection(wall,from,1));
  return visible;
 });
}
const escapeText=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function annotationMark(item,active){
 const transform='translate('+item.x+' '+item.y+')';
 if(item.type==='shape'){
  const points=item.points.map(([x,y])=>[item.x+x,item.y+y]);
  return '<g data-item="'+item.id+'"><title>Shape</title>'+
   shapeStroke(points,drawingStroke(item,active))+
   shapeStroke(points,'stroke="transparent" stroke-width="13" vector-effect="non-scaling-stroke"')+'</g>';
 }
 const color=/^#[0-9a-f]{6}$/i.test(item.color)?item.color:'var(--ink)';
 const body=item.text.split('\n').map((text,i)=>'<tspan x="0" dy="'+(i?'1.25em':'0')+'">'+escapeText(text||' ')+'</tspan>').join('');
 return '<g data-item="'+item.id+'" transform="'+transform+'"><title>Text</title><text direction="rtl" text-anchor="middle" pointer-events="bounding-box" font-size="'+item.fontSize+'" font-family="Vazir, sans-serif" fill="'+color+'" font-weight="'+(item.bold?'bold':'normal')+'" font-style="'+(item.italic?'italic':'normal')+'" text-decoration="'+(item.underline?'underline':'none')+'" '+(active?'style="paint-order:stroke;stroke:var(--tint);stroke-width:3"':'')+'>'+body+'</text></g>';
}

function doorFit(point,walls,tolerance){
 // Facing, collinear wall tips bound the same open span.
 const nearby=walls.filter(w=>Math.min(Math.hypot(w.x-point.x,w.y-point.y),Math.hypot(w.u-point.x,w.v-point.y))<=150+tolerance);
 const tips=nearby.flatMap(w=>[
  {x:w.x,y:w.y,dx:w.u-w.x,dy:w.v-w.y,id:w.id},
  {x:w.u,y:w.v,dx:w.x-w.u,dy:w.y-w.v,id:w.id},
 ]);
 let best=null, nearest=tolerance;
 for(const a of tips)for(const b of tips){
  if(a.id===b.id||b.x<a.x||(b.x===a.x&&b.y<=a.y))continue;
  const dx=b.x-a.x,dy=b.y-a.y,width=Math.hypot(dx,dy);
  if(width<12||width>150)continue;
  const ux=dx/width,uy=dy/width;
  const faces=(tip,sign)=>{
   const length=Math.hypot(tip.dx,tip.dy);
   return (tip.dx*ux+tip.dy*uy)*sign>length*.998&&Math.abs(tip.dx*uy-tip.dy*ux)*width<=2*length;
  };
  if(!faces(a,-1)||!faces(b,1))continue;
  const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
  const fraction=Math.max(0,Math.min(width,(point.x-a.x)*ux+(point.y-a.y)*uy));
  const distance=Math.hypot(point.x-a.x-fraction*ux,point.y-a.y-fraction*uy);
  if(distance>nearest)continue;
  const covered=nearby.some(w=>{
   const ax=w.x-a.x,ay=w.y-a.y,bx=w.u-a.x,by=w.v-a.y;
   if(Math.abs(ax*uy-ay*ux)>2||Math.abs(bx*uy-by*ux)>2)return false;
   const lo=ax*ux+ay*uy,hi=bx*ux+by*uy;
   return Math.min(width,Math.max(lo,hi))-Math.max(0,Math.min(lo,hi))>2;
  });
  if(covered)continue;
  nearest=distance;
  best={x,y,gap:{width,angle:Math.atan2(dy,dx)*180/Math.PI}};
 }
 return best;
}

function wallHosts(plan){
 return [...plan.walls,...plan.items.filter(item=>item.type==='shape')];
}
function hostEdges(host){
 if(host.type!=='shape')return [{x:host.x,y:host.y,u:host.u,v:host.v,from:0,to:1}];
 const edges=shapeEdges(host.points.map(([x,y])=>[x+host.x,y+host.y]));
 const lengths=edges.map(edge=>Math.hypot(edge.u-edge.x,edge.v-edge.y));
 const total=lengths.reduce((sum,value)=>sum+value,0);
 if(!total)return [];
 let distance=0;
 return edges.flatMap((edge,index)=>{
  if(lengths[index]<1e-8)return [];
  const from=distance/total;
  distance+=lengths[index];
  return [{...edge,from,to:distance/total}];
 });
}
function measurementExtension(pointer,hosts,scale){
 const tolerance=8/scale,reach=90/scale;
 let best=null,bestScore=Infinity;
 for(const host of hosts){
  const edges=hostEdges(host);
  for(const [index,edge] of edges.entries()){
   const dx=edge.u-edge.x,dy=edge.v-edge.y,length=Math.hypot(dx,dy);
   if(length<1e-8)continue;
   const vx=dx/length,vy=dy/length;
   const along=(pointer.x-edge.x)*vx+(pointer.y-edge.y)*vy;
   const side=Math.abs((pointer.x-edge.x)*vy-(pointer.y-edge.y)*vx);
   if(side>tolerance||along< -reach||along>length+reach)continue;
   const first=along<=length/2;
   if(host.type==='shape'&&(first?index!==0:index!==edges.length-1))continue;
   const endpoint=first?{x:edge.x,y:edge.y}:{x:edge.u,y:edge.v};
   const direction=first?-1:1;
   const beyond=Math.max(0,-along,along-length);
   const score=side+beyond*.12;
   if(score>=bestScore)continue;
   bestScore=score;
   best={from:endpoint,to:{x:endpoint.x+direction*vx*reach,y:endpoint.y+direction*vy*reach},
    point:{x:edge.x+vx*along,y:edge.y+vy*along}};
  }
 }
 return best;
}
function hostSection(host,from,to){
 return hostEdges(host).flatMap(edge=>{
  const a=Math.max(from,edge.from),b=Math.min(to,edge.to);
  if(a>=b)return [];
  const rate=edge.to-edge.from;
  return [wallSpan(edge,{from:(a-edge.from)/rate,to:(b-edge.from)/rate})];
 });
}
function hostSpan(host,opening){
 const edges=hostSection(host,opening.from,opening.to);
 const first=edges[0],last=edges.at(-1);
 if(!first){const {x,y}=mountPoint(host,opening.from);return {x,y,u:x,v:y,edges,length:0}}
 return {x:first.x,y:first.y,u:last.u,v:last.v,edges,length:edges.reduce((sum,e)=>sum+Math.hypot(e.u-e.x,e.v-e.y),0)};
}
function mountPoint(host,t){
 const edges=hostEdges(host);
 const edge=edges.find(e=>e.to>=t)??edges.at(-1);
 const fraction=Math.max(0,Math.min(1,(t-edge.from)/(edge.to-edge.from)));
 return {x:edge.x+(edge.u-edge.x)*fraction,y:edge.y+(edge.v-edge.y)*fraction};
}

function roomBoundary(plan){
 const edges=wallHosts(plan).flatMap(host=>hostSection(host,0,1));
 for(const item of plan.items){
  if(item.type!=='door'||!item.gap)continue;
  const angle=rad(item.gap.angle),half=item.gap.width/2;
  const dx=Math.cos(angle)*half,dy=Math.sin(angle)*half;
  edges.push({x:item.x-dx,y:item.y-dy,u:item.x+dx,v:item.y+dy});
 }
 return edges;
}
let lastRoomBoundary='',lastRoomFill='';
function enclosedRooms(plan){
 const edges=roomBoundary(plan);
 const key=JSON.stringify(edges);
 if(key===lastRoomBoundary)return lastRoomFill;
 lastRoomBoundary=key;
 lastRoomFill=roomFaces(edges).map(points=>'<polygon data-room-fill points="'+points.map(p=>p.join(',')).join(' ')+'" fill="var(--slab)" pointer-events="none"/>').join('');
 return lastRoomFill;
}
function roomFaces(edges){
 // Node crossings and T-junctions before tracing each bounded face.
 const tolerance=1.5;
 const spans=edges.map(edge=>{
  const dx=edge.u-edge.x,dy=edge.v-edge.y;
  return {...edge,dx,dy,lengthSquared:dx*dx+dy*dy,cuts:[0,1]};
 }).filter(edge=>edge.lengthSquared>1e-8);
 function addNearbyPoint(edge,x,y){
  const px=x-edge.x,py=y-edge.y;
  const t=(px*edge.dx+py*edge.dy)/edge.lengthSquared;
  if(t>0&&t<1&&Math.hypot(px-edge.dx*t,py-edge.dy*t)<=tolerance)edge.cuts.push(t);
 }
 for(let i=0;i<spans.length;i++)for(let j=i+1;j<spans.length;j++){
  const a=spans[i],b=spans[j];
  if(Math.max(a.x,a.u)+tolerance<Math.min(b.x,b.u)||Math.max(b.x,b.u)+tolerance<Math.min(a.x,a.u)||
     Math.max(a.y,a.v)+tolerance<Math.min(b.y,b.v)||Math.max(b.y,b.v)+tolerance<Math.min(a.y,a.v))continue;
  const det=a.dx*b.dy-a.dy*b.dx;
  if(Math.abs(det)>1e-8){
   if([[a.x,a.y],[a.u,a.v]].some(([x,y])=>Math.hypot(x-b.x,y-b.y)<1e-7||Math.hypot(x-b.u,y-b.v)<1e-7))continue;
   const x=b.x-a.x,y=b.y-a.y;
   const t=(x*b.dy-y*b.dx)/det,s=(x*a.dy-y*a.dx)/det;
   if(t>0&&t<1&&s>0&&s<1){a.cuts.push(t);b.cuts.push(s)}
  }
  addNearbyPoint(a,b.x,b.y);addNearbyPoint(a,b.u,b.v);
  addNearbyPoint(b,a.x,a.y);addNearbyPoint(b,a.u,a.v);
 }
 const nodes=[],cells=new Map();
 function nodeAt(x,y){
  const col=Math.floor(x/tolerance),row=Math.floor(y/tolerance);
  let nearest=tolerance,best=-1;
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
   for(const id of cells.get((col+dx)+','+(row+dy))??[]){
    const node=nodes[id],distance=Math.hypot(node.x-x,node.y-y);
    if(distance<=nearest){nearest=distance;best=id}
   }
  }
  if(best>=0)return best;
  const id=nodes.length,cell=col+','+row;
  nodes.push({x,y,neighbors:new Set()});
  if(!cells.has(cell))cells.set(cell,[]);
  cells.get(cell).push(id);
  return id;
 }
 for(const edge of spans){
  const ids=edge.cuts.sort((a,b)=>a-b).map(t=>nodeAt(edge.x+t*edge.dx,edge.y+t*edge.dy));
  for(let i=1;i<ids.length;i++){
   const a=ids[i-1],b=ids[i];
   if(a===b)continue;
   nodes[a].neighbors.add(b);nodes[b].neighbors.add(a);
  }
 }
 for(const node of nodes){
  node.order=[...node.neighbors].sort((a,b)=>Math.atan2(nodes[a].y-node.y,nodes[a].x-node.x)-Math.atan2(nodes[b].y-node.y,nodes[b].x-node.x));
 }
 const visited=new Set(),faces=[];
 for(let a=0;a<nodes.length;a++)for(const b of nodes[a].order){
  if(visited.has(a+','+b))continue;
  const path=[];
  let from=a,to=b,area=0;
  while(!visited.has(from+','+to)){
   visited.add(from+','+to);
   const p=nodes[from],q=nodes[to];
   path.push([p.x,p.y]);
   area+=p.x*q.y-q.x*p.y;
   const next=q.order[(q.order.indexOf(from)+q.order.length-1)%q.order.length];
   from=to;to=next;
  }
  if(from===a&&to===b&&area>40)faces.push(path);
 }
 return faces;
}
