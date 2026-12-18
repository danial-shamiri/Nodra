const fs=require('node:fs');
const {transaction,check,name,allow,audit,partitions}=require('./db.cjs');
const {initializeExports,backfillExports,storePlanExport}=require('./plan-exports.cjs');
const validId=value=>typeof value==='string'&&/^[\w-]{1,90}$/.test(value)&&!(value in Object.prototype);
const number=Number.isFinite;
const kinds=new Set('camera dome rack ap switch router printer clientPC rackServer desk deskL executiveDesk diningTable chair armchair sofa sofaL plant plantTall plantBox wasteBin cabinet rackPlan door window stairs column meeting4 meeting5 meeting6 meeting7 meeting8 shape text'.split(' '));
const locationSql=`SELECT plans.id AS plan_id,plans.legacy_id,plans.version,plans.floor_id,floors.building_id,
 buildings.name AS building,floors.name AS storey,plans.name FROM plans JOIN floors ON floors.id=plans.floor_id
 JOIN buildings ON buildings.id=floors.building_id WHERE plans.deleted_at IS NULL`;
async function listPlans(client,can){
 const {rows}=await client.query(`${locationSql} ORDER BY plans.created_at,plans.legacy_id`);
 const visible=rows.filter(row=>can('plan.view',row));
 const docs=await client.query(`SELECT document,plan_id FROM plan_revisions JOIN plans ON plans.id=plan_id AND plans.version=plan_revisions.version
 WHERE plan_id=ANY($1::uuid[])`,[visible.map(row=>row.plan_id)]);
 return visible.map(row=>({...row,document:docs.rows.find(doc=>doc.plan_id===row.plan_id).document,
  editable:can('plan.edit',row),removable:can('plan.delete',row),downloadable:can('plan.export',row)}));
}
function validate(key,doc){
 check(validId(key)&&doc&&Array.isArray(doc.walls)&&Array.isArray(doc.items));
 check(doc.items.length+doc.walls.length<=30000);
 check(doc.ceilingHeight==null||number(doc.ceilingHeight)&&doc.ceilingHeight>0);
 const ids=new Set(),hosts=new Set();
 for(const item of [...doc.walls,...doc.items]){
  check(item&&validId(item.id)&&!ids.has(item.id)&&number(item.x)&&number(item.y));
  ids.add(item.id);
  for(const field of ['n','rotation','scale','transparency','angle','fov','range','apRadius','tilt','fontSize','ceilingOffset','length'])check(item[field]===undefined||number(item[field]));
  if(item.fov!=null)check(item.fov>=0&&item.fov<=360);
  if(item.parts)check(Array.isArray(item.parts)&&item.parts.every(part=>['switch','patch','ups','router'].includes(part)));
  if(item.gap)check(number(item.gap.angle)&&number(item.gap.width));
  if(item.glazing)check(Array.isArray(item.glazing)&&item.glazing.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(number)));
  if(item.technical)check(Object.values(item.technical).every(value=>typeof value==='string'||number(value)));
  if(item.color)check(/^#[0-9a-f]{6}$/i.test(item.color));
  if(item.strokeWidth!==undefined)check(number(item.strokeWidth)&&item.strokeWidth>=.3&&item.strokeWidth<=18);
 }
 for(const wall of doc.walls){
  check(number(wall.u)&&number(wall.v)&&!wall.type);
  hosts.add(wall.id);
 }
 for(const item of doc.items){
  check(kinds.has(item.type));
  if(item.type==='shape'){
   check(Array.isArray(item.points)&&item.points.length>=2&&item.points.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(number)));
   hosts.add(item.id);
  }
  if(item.type==='text')check(typeof item.text==='string'&&number(item.fontSize));
 }
 for(const item of doc.items){
  if(item.mount)check(hosts.has(item.mount.wallId)&&number(item.mount.t)&&item.mount.t>=0&&item.mount.t<=1);
  if(item.opening)check(hosts.has(item.opening.wallId)&&[item.opening.from,item.opening.to].every(number)&&item.opening.from>=0&&item.opening.from<item.opening.to&&item.opening.to<=1);
 }
}
async function savePlan(client,user,can,{key,document:doc,version}){
 validate(key,doc);
 const previous=(await client.query(`${locationSql} AND legacy_id=$1 FOR UPDATE OF plans`,[key])).rows[0];
 const building=name(doc.building??'ساختمان مرکزی');
 const title=name(doc.name??({'1':'طبقه اول','2':'طبقه دوم'}[key]||key));
 const storey=name(doc.storey??title);
 const moved=!previous||building!==previous.building||storey!==previous.storey;
 if(previous)allow(can('plan.edit',previous)&&can('plan.view',previous));
 if(moved)allow(can('plan.create'));
 check((previous?.version??0)===version,409,'نسخهٔ پلان تغییر کرده؛ برای جلوگیری از بازنویسی، ذخیره متوقف شد.');
 let floorId=previous?.floor_id,buildingId=previous?.building_id;
 if(moved){
  const result=await client.query(`INSERT INTO buildings(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id`,[building]);
  buildingId=result.rows[0].id;
  floorId=(await client.query(`INSERT INTO floors(building_id,name) VALUES($1,$2) ON CONFLICT(building_id,name) DO UPDATE SET name=EXCLUDED.name RETURNING id`,[buildingId,storey])).rows[0].id;
 }
 Object.assign(doc,{name:title,building,storey});
 const values=[key,floorId,title,doc.ceilingHeight,!!doc.sample];
 const saved=previous?await client.query(`UPDATE plans SET floor_id=$2,name=$3,ceiling_height=$4,is_sample=$5,version=version+1,updated_at=now() WHERE legacy_id=$1 RETURNING id,version`,values):
 await client.query('INSERT INTO plans(legacy_id,floor_id,name,ceiling_height,is_sample,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,version',[...values,user]);
 const plan=saved.rows[0];
 await indexPlan(client,plan.id,doc);
 await client.query('INSERT INTO plan_revisions(plan_id,version,document,saved_by) VALUES($1,$2,$3,$4)',[plan.id,plan.version,doc,user]);
 await storePlanExport(client,{...plan,legacy_id:key,document:doc});
 await audit(client,user,previous?'plan.update':'plan.create',key);
 const resource={plan_id:plan.id,building_id:buildingId,floor_id:floorId};
 return {...plan,key,editable:can('plan.view',resource)&&can('plan.edit',resource),
  downloadable:can('plan.view',resource)&&can('plan.export',resource),removable:can('plan.delete',resource)};
}
async function indexPlan(client,planId,doc){
 await client.query('DELETE FROM plan_elements WHERE plan_id=$1',[planId]);
 const elements=[...doc.walls.map(wall=>({...wall,type:'wall'})),...doc.items];
 const entries=elements.map(({id,type,x,y,rotation,scale,transparency,n,...properties},sort_order)=>({id,type,x,y,rotation,scale,transparency,number:n,properties,sort_order}));
 await client.query(`INSERT INTO plan_elements(plan_id,id,type,sort_order,x,y,rotation,scale,transparency,number,properties)
 SELECT $1,element.* FROM jsonb_to_recordset($2) element(id text,type text,sort_order int,x float8,y float8,rotation float8,scale float8,transparency float8,number int,properties jsonb)`,[planId,JSON.stringify(entries)]);
 for(const item of doc.items){
  for(const kind of ['mount','opening']){
   const link=item[kind];
   if(link)await client.query(`INSERT INTO element_connections VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[planId,item.id,link.wallId,kind,link.t,link.from,link.to,link.side]);
  }
  if(item.type==='rack'){
   const parts=item.parts??(item.id==='rack1'?['switch','patch','ups']:[]);
   await client.query(`INSERT INTO rack_components SELECT $1,$2,ordinality-1,part FROM unnest($3::text[]) WITH ORDINALITY AS parts(part,ordinality)`,[planId,item.id,parts]);
  }
  if(['camera','dome'].includes(item.type)){
   const code=`${planId}:${item.id}`;
   const camera=await client.query(`INSERT INTO cameras(code,name,camera_type,brand,model) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(code) DO UPDATE SET camera_type=excluded.camera_type RETURNING id`,[code,`${item.type} ${item.n??item.id}`,item.type,item.technical?.manufacturer,item.technical?.model]);
   const height=(doc.ceilingHeight??2.8)-(item.ceilingOffset??(item.type==='dome'?0:0.3));
   await client.query('INSERT INTO camera_placements VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[camera.rows[0].id,planId,item.id,height,item.angle,item.fov,item.tilt??20,item.range]);
  }
 }
}
async function initialize(){
 await transaction(async client=>{
  await client.query('SELECT pg_advisory_xact_lock(4808788)');
  const fresh=!(await client.query("SELECT to_regclass('public.plans') AS existing")).rows[0].existing;
  if(fresh){
   await client.query(fs.readFileSync(__dirname+'/schema.sql','utf8'));
  }
  await initializeExports(client);
  if(fresh){
   await require('./auth.cjs').provisionAdmin(client);
   const backup=JSON.parse(fs.readFileSync(__dirname+'/../04-maps/Plans/backup.json','utf8'));
   for(const [key,document] of Object.entries(backup.plans))await savePlan(client,null,()=>true,{key,document,version:0});
  }
  await partitions(client);
  await backfillExports(client);
 });
}
module.exports={initialize,listPlans,savePlan,locationSql};
