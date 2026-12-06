const encoder=new TextEncoder();
const manifest='Plans/backup.json';
const validId=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,90}$/.test(value) && !(value in Object.prototype);

function folderNamer(){
 const groups=new Map();
 return (parent,name)=>{
  if(!groups.has(parent))groups.set(parent,new Map());
  const group=groups.get(parent);
  if(group.has(name))return group.get(name);
  let base=name.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,64).replace(/[. ]+$/g,'')||'_';
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base))base='_'+base;
  const taken=new Set([...group.values()].map(s=>s.toLowerCase()));
  let segment=base;
  for(let n=2;taken.has(segment.toLowerCase());n++)segment=base+' ('+n+')';
  group.set(name,segment);
  return segment;
 };
}

function svgDrawing(plan){
 const hosts=wallHosts(plan);
 let art=enclosedRooms(plan)+(plan.sample?paths.sampleFloor:'');
 for(const w of plan.walls)art+=line(w.x,w.y,w.u,w.v,'stroke="var(--wall)" stroke-width="5.6" stroke-linecap="square"');
 art+=windowsArt(plan);
 for(const item of plan.items){
  if(item.opening){
   const host=hosts.find(w=>w.id===item.opening.wallId);
   if(host)art+=windowMark(hostSpan(host,item.opening),item.id,false);
  }else if(item.type==='shape'||item.type==='text')art+=annotationMark(item,false);
  else art+=(presets[item.type]?presetMarker:marker)(item,false);
 }
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const palette={wall:'#476766',ink:'#17393b',card:'#ffffff',canvas:'#f4f9f8',slab:'#e8f0ee',glass:'#699c9e',furn:'#94aaa6',furnfill:'#e2ebe7',cam:'#a56213',rack:'#426d9c',ap:'#127454',mint:'#007f6d',tint:'#dff2ec'};
 svg.innerHTML=art.replace(/var\(--([\w-]+)\)/g,(_,name)=>palette[name]??'#476766');
 svg.style.cssText='position:fixed;visibility:hidden;pointer-events:none';
 document.body.append(svg);
 try{
  const {x,y,width,height}=svg.getBBox();
  const box=width||height?[x-10,y-10,width+20,height+20]:[0,0,860,580];
  svg.setAttribute('viewBox',box.join(' '));
  svg.removeAttribute('style');
  return new XMLSerializer().serializeToString(svg);
 }finally{svg.remove()}
}

// R12 ASCII entities, with one drawing unit per metre and CAD's upward Y axis.
function dxfDrawing(plan){
 const pairs=[];
 const emit=(...values)=>pairs.push(...values);
 const metres=n=>Number((n/UNIT).toFixed(8));
 const edge=(layer,w)=>emit(0,'LINE',8,layer,10,metres(w.x),20,metres(-w.y),30,0,11,metres(w.u),21,metres(-w.v),31,0);
 const label=(layer,x,y,height,value)=>emit(0,'TEXT',8,layer,10,metres(x),20,metres(-y),30,0,40,metres(height),1,
  String(value).replace(/[\x00-\x1f]/g,' ').replace(/[^\x20-\x7e]/g,c=>'\\U+'+c.charCodeAt(0).toString(16).padStart(4,'0')));
 emit(0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1009',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LAYER',70,6);
 for(const [name,color] of [['0',7],['WALLS',7],['SHAPES',7],['WINDOWS',4],['ITEMS',3],['TEXT',7]])emit(0,'LAYER',2,name,70,0,62,color,6,'CONTINUOUS');
 emit(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
 const hosts=wallHosts(plan);
 for(const w of plan.walls){
  edge('WALLS',w);
  for(const [from,to] of wallGlazing(plan,w))edge('WINDOWS',wallSpan(w,{from,to}));
 }
 for(const i of plan.items){
  if(i.type==='shape'){for(const w of hostEdges(i))edge('SHAPES',w)}
  else if(i.opening){
   const host=hosts.find(w=>w.id===i.opening.wallId);
   if(host)for(const w of hostSection(host,i.opening.from,i.opening.to))edge('WINDOWS',w);
  }else if(i.type==='text'){
   i.text.split('\n').forEach((s,n)=>label('TEXT',i.x,i.y+n*i.fontSize*1.25,i.fontSize,s));
  }else{
   emit(0,'POINT',8,'ITEMS',10,metres(i.x),20,metres(-i.y),30,0);
   label('ITEMS',i.x,i.y,5,i.type+' '+(i.n??''));
  }
 }
 emit(0,'ENDSEC',0,'EOF');
 return pairs.join('\r\n')+'\r\n';
}

export function makeArchive(plans,active,{buildingOf,storeyOf,floorName}){
 const folder=folderNamer();
 const files={};
 for(const [id,p] of Object.entries(plans)){
  const building='Plans/Buildings/'+folder('buildings',buildingOf(id));
  const storey=building+'/Floors/'+folder(building,storeyOf(id));
  const path=storey+'/'+folder(storey,floorName(id)+' ('+id+')');
  files[path+'/plan.svg']=encoder.encode(svgDrawing(p));
  files[path+'/plan.dxf']=encoder.encode(dxfDrawing(p));
 }
 files[manifest]=encoder.encode(JSON.stringify({format:'eitc-plan-archive',version:1,active,plans}));
 return fflate.zipSync(files,{level:3});
}

function requireValue(value){if(!value)throw new Error('Invalid plan archive')}
const finite=Number.isFinite;
const numbers=(object,keys)=>keys.every(k=>finite(object[k]));
const numericOptionals=(object,keys)=>keys.every(k=>object[k]===undefined||finite(object[k]));
function validatePlan(p){
 requireValue(p && Array.isArray(p.walls) && Array.isArray(p.items));
 for(const k of ['name','building','storey'])requireValue(p[k]===undefined||typeof p[k]==='string');
 requireValue(numericOptionals(p,['ceilingHeight']));
 const ids=new Set();
 for(const o of [...p.walls,...p.items]){
  requireValue(o && validId(o.id) && !ids.has(o.id) && numbers(o,['x','y']));
  ids.add(o.id);
 }
 for(const w of p.walls){
  requireValue(numbers(w,['u','v'])&&numericOptionals(w,['length']));
  if(w.glazing!==undefined)requireValue(Array.isArray(w.glazing)&&w.glazing.every(a=>Array.isArray(a)&&a.length===2&&a.every(finite)));
 }
 for(const i of p.items){
  requireValue(i.type==='shape'||i.type==='text'||Object.hasOwn(placeables,i.type));
  requireValue(numericOptionals(i,['n','rotation','angle','range','fov','apRadius','scale','transparency','fontSize','tilt','ceilingOffset']));
  if(i.type==='shape')requireValue(Array.isArray(i.points)&&i.points.length>=2&&i.points.every(a=>Array.isArray(a)&&a.length===2&&a.every(finite)));
  if(i.type==='text')requireValue(typeof i.text==='string'&&finite(i.fontSize));
  if(i.parts!==undefined)requireValue(Array.isArray(i.parts)&&i.parts.every(k=>Object.hasOwn(rackParts,k)));
  if(i.gap)requireValue(numbers(i.gap,['width','angle']));
  if(i.opening)requireValue(validId(i.opening.wallId)&&numbers(i.opening,['from','to'])&&i.opening.from>=0&&i.opening.from<i.opening.to&&i.opening.to<=1);
  if(i.mount)requireValue(validId(i.mount.wallId)&&numbers(i.mount,['t'])&&numericOptionals(i.mount,['side']));
 }
}
export async function readArchive(file){
 requireValue(file.size<=128*1024*1024);
 const bytes=new Uint8Array(await file.arrayBuffer());
 let count=0;
 const files=fflate.unzipSync(bytes,{filter:entry=>{
  if(entry.name!==manifest)return false;
  requireValue(++count===1&&entry.originalSize<=16*1024*1024);
  return true;
 }});
 requireValue(count===1);
 const backup=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files[manifest]));
 requireValue(backup.format==='eitc-plan-archive'&&backup.version===1&&backup.plans&&!Array.isArray(backup.plans));
 requireValue(Object.hasOwn(backup.plans,'1')&&Object.hasOwn(backup.plans,'2')&&validId(backup.active)&&Object.hasOwn(backup.plans,backup.active));
 for(const [id,p] of Object.entries(backup.plans)){requireValue(validId(id));validatePlan(p)}
 return backup;
}
