const {check,name,audit,secret,allow}=require('./db.cjs');
const {isIPv4}=require('node:net');
const cameraSql=`SELECT cam.id AS camera_id,cam.name,cam.camera_type,cam.brand,cam.model,cam.serial_number,cam.latitude,cam.longitude,cam.altitude,
 cam.status,cam.last_seen_at,cam.is_enabled,cp.position_x,cp.position_y,cp.position_z,cp.element_id,plans.name AS plan,plans.legacy_id,
 plans.id AS plan_id,floors.id AS floor_id,buildings.id AS building_id,buildings.name AS building,floors.name AS floor,
 conn.endpoint,conn.interval_seconds,conn.retention_days FROM cameras cam LEFT JOIN camera_coordinates cp ON cp.camera_id=cam.id
 LEFT JOIN plans ON plans.id=cp.plan_id AND plans.deleted_at IS NULL LEFT JOIN floors ON floors.id=plans.floor_id
 LEFT JOIN buildings ON buildings.id=floors.building_id LEFT JOIN camera_connections conn ON conn.camera_id=cam.id`;
function endpoint(value){
 let url;
 try{url=new URL(value)}catch{check(false,400,'نشانی دوربین معتبر نیست.')}
 check(['http:','https:','rtsp:'].includes(url.protocol)&&!url.username&&!url.password&&!url.hash&&value.length<=2048);
 check(isIPv4(url.hostname)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname),400,'نشانی باید IP خصوصی دوربین یا NVR باشد.');
 for(const key of url.searchParams.keys())check(!/pass|token|secret|auth/i.test(key),400,'رمز را جداگانه وارد کنید.');
 return url.href;
}
async function cameras(client,can){
 const {rows}=await client.query(cameraSql+' ORDER BY plans.name,cam.name');
 return rows.filter(row=>can('camera.manage',row)||can('snapshot.view',row)).map(row=>{
  const manage=can('camera.manage',row);
  if(!manage)delete row.endpoint;
  return {...row,manage,view:can('snapshot.view',row)};
 });
}
async function configure(client,user,can,body){
 const camera=(await client.query(cameraSql+' WHERE cam.id=$1 FOR UPDATE OF cam',[body.id])).rows[0];
 allow(camera&&can('camera.manage',camera));
 const coord=value=>{if(value===''||value==null)return null;check(Number.isFinite(Number(value)));return Number(value)};
 const enabled=!!body.enabled;
 const url=body.endpoint?endpoint(body.endpoint):null;
 check(!enabled||url,400,'برای فعال‌سازی، نشانی دوربین را وارد کنید.');
 await client.query(`UPDATE cameras SET name=$2,latitude=$3,longitude=$4,altitude=$5,is_enabled=$6,brand=$7,model=$8,serial_number=$9,
 status=CASE WHEN $6 THEN 'pending' ELSE 'disabled' END WHERE id=$1`,[body.id,name(body.name),coord(body.latitude),coord(body.longitude),coord(body.altitude),enabled,body.brand,body.model,body.serial_number]);
 if(url){
  const keep=!!camera.endpoint&&camera.endpoint===url&&!body.username&&!body.password&&!body.clear;
  const sealed=secret({username:body.username||'',password:body.password||''});
  await client.query(`INSERT INTO camera_connections(camera_id,endpoint,credentials,interval_seconds,retention_days) VALUES($1,$2,$3,$4,$5)
   ON CONFLICT(camera_id) DO UPDATE SET endpoint=$2,credentials=CASE WHEN $6 THEN camera_connections.credentials ELSE $3 END,
   interval_seconds=$4,retention_days=$5,next_capture_at=now(),updated_at=clock_timestamp()`,[body.id,url,sealed,Number(body.interval||300),body.retention||null,keep]);
 }else await client.query('DELETE FROM camera_connections WHERE camera_id=$1',[body.id]);
 await audit(client,user,'camera.update',body.id);
 return {ok:true};
}
module.exports={cameras,configure,endpoint};
