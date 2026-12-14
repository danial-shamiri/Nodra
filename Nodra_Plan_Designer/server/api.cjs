const {transaction,check,allow,permissions,audit}=require('./db.cjs');
const {listPlans,savePlan,locationSql}=require('./plans.cjs');
const {login,current,directory,updateDirectory}=require('./auth.cjs');
const {cameras,configure}=require('./cameras.cjs');
async function dispatch(client,request,response,route,body){
 const get=request.method==='GET';
 if(get&&route==='health'){
  await client.query('SELECT 1 FROM plans LIMIT 1');
  return {ok:true};
 }
 if(!get&&(route==='setup'||route==='login'))return login(client,body,response,route==='setup');
 const user=await current(client,request);
 if(!user&&get&&route==='session')return {setup:!(await client.query('SELECT 1 FROM users LIMIT 1')).rowCount};
 check(user,401,'برای ادامه دوباره وارد شوید.');
 const can=await permissions(client,user.id);
 if(get&&route==='session'){
  const prefs=(await client.query('SELECT theme,language,last_plan_id FROM user_preferences WHERE user_id=$1',[user.id])).rows[0]||{};
  const plans=await listPlans(client,can);
  return {user,prefs,plans,create:can('plan.create')&&can('plan.view')&&can('plan.edit'),admin:can('users.manage'),audit:can('audit.view'),
   cameraAccess:can('camera.manage')||can('snapshot.view')||(await cameras(client,can)).length>0};
 }
 if(!get&&route==='logout'){
  await client.query('DELETE FROM user_sessions WHERE id=$1',[user.session_id]);
  response.setHeader('Set-Cookie','nodra=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0');
  await audit(client,user.id,'logout');
  return {ok:true};
 }
 if(!get&&route==='preferences'){
  if(body.last_plan_id){
   const target=(await client.query(locationSql+' AND plans.id=$1',[body.last_plan_id])).rows[0];
   allow(target&&can('plan.view',target));
  }
  await client.query(`INSERT INTO user_preferences(user_id,theme,language,last_plan_id) VALUES($1,COALESCE($2,'dark'),COALESCE($3,'fa'),$4)
   ON CONFLICT(user_id) DO UPDATE SET theme=COALESCE($2,user_preferences.theme),language=COALESCE($3,user_preferences.language),last_plan_id=COALESCE($4,user_preferences.last_plan_id)`,[user.id,body.theme,body.language,body.last_plan_id]);
  return {ok:true};
 }
 if(!get&&route==='plans'){
  check(Array.isArray(body.changes)&&body.changes.length>0&&body.changes.length<=500);
  const saved=[];
  for(const change of body.changes){
   if(change.version===0)allow(can('plan.create')&&can('plan.view')&&can('plan.edit'));
   saved.push(await savePlan(client,user.id,can,change));
  }
  return {saved};
 }
 if(!get&&route==='remove'){
  const target=(await client.query(locationSql+' AND plans.id=$1 FOR UPDATE OF plans',[body.id])).rows[0];
  allow(target&&can('plan.delete',target));
  check(target.version===body.version,409,'نسخه تغییر کرده است.');
  await client.query('UPDATE plans SET deleted_at=now() WHERE id=$1',[body.id]);
  await audit(client,user.id,'plan.remove',body.id);
  return {ok:true};
 }
 if(route==='directory'){
  allow(can('users.manage'));
  return get?directory(client):updateDirectory(client,user.id,body);
 }
 if(get&&route==='audit'){
  allow(can('audit.view'));
  return (await client.query(`SELECT username,action,subject,audit_logs.created_at FROM audit_logs LEFT JOIN users ON users.id=user_id ORDER BY audit_logs.id DESC LIMIT 150`)).rows;
 }
 if(route==='cameras')return get?cameras(client,can):configure(client,user.id,can,body);
 if(get&&route.startsWith('snapshot/')){
  const id=route.slice(9);
  allow((await cameras(client,can)).some(camera=>camera.camera_id===id&&camera.view));
  const image=(await client.query('SELECT image_data FROM camera_snapshots WHERE camera_id=$1 ORDER BY captured_at DESC LIMIT 1',[id])).rows[0];
  check(image,404,'هنوز تصویری ثبت نشده است.');
  return image.image_data;
 }
 check(false,404,'مسیر پیدا نشد.');
}
async function api(request,response){
 response.setHeader('Cache-Control','no-store');
 response.setHeader('Content-Type','application/json; charset=utf-8');
 try{
  check(['GET','POST'].includes(request.method),405);
  let body={};
  if(request.method==='POST'){
   allow(request.headers['x-nodra']==='1'&&request.headers['content-type']==='application/json');
   if(request.headers.origin)allow(new URL(request.headers.origin).host===request.headers.host);
   const chunks=[];
   let size=0;
   for await(const chunk of request){size+=chunk.length;check(size<=16777216,413);chunks.push(chunk)}
   try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{check(false)}
   check(body&&typeof body==='object');
  }
  const result=await transaction(client=>dispatch(client,request,response,request.url.slice(5).split('?')[0],body));
  if(Buffer.isBuffer(result)){
   response.setHeader('Content-Type','image/jpeg');
   response.end(result);
  }else response.end(JSON.stringify(result));
 }catch(error){
  const status=error.status||(error.code==='23505'?409:/^(22|23)/.test(error.code)?400:500);
  if(status===500)console.error('API error',error.code||error.name,error.stack?.split('\n')[1]);
  response.removeHeader('Set-Cookie');
  response.writeHead(status).end(JSON.stringify({error:error.status?error.message:status===409?'این مورد قبلاً ثبت شده است.':status===400?'مقادیر را بررسی کنید.':'ارتباط با سرور دچار مشکل شد.'}));
 }
}
module.exports=api;
