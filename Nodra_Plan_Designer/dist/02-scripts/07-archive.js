const manifest='Plans/backup.json';
const validId=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,90}$/.test(value) && !(value in Object.prototype);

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
 requireValue(validId(backup.active)&&Object.hasOwn(backup.plans,backup.active));
 for(const [id,p] of Object.entries(backup.plans)){requireValue(validId(id));validatePlan(p)}
 return backup;
}
