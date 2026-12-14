const crypto=require('node:crypto');
const scrypt=require('node:util').promisify(crypto.scrypt);
const {name,check,allow,audit}=require('./db.cjs');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const initialHash='6decc7973ce22a1da47b6c27a2cf4605:6faa8e2ce82b5f41cfc97c49468bc03ec13c1ea88cb6331e0d1774ac4af8107bb600b3d4331f67be6c861e09c9ee569fcacf838b026306e48a828d5df7d32d0f';
async function passwordHash(value,salt=crypto.randomBytes(16).toString('hex'),verify=false){
 check(typeof value==='string'&&value.length>=(verify?1:8)&&value.length<=256,400,'رمز عبور باید ۸ تا ۲۵۶ نویسه باشد.');
 const result=await scrypt(value,salt,64,{N:32768,maxmem:67108864});
 return salt+':'+result.toString('hex');
}
const attempts=new Map();
async function provisionAdmin(client,body){
 await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
 if((await client.query('SELECT 1 FROM users LIMIT 1')).rowCount)return false;
 const username=body?name(body.username):"admin";
 const role=(await client.query("SELECT id FROM roles WHERE name='مدیر کل' AND builtin")).rows[0];
 check(role,500);
 const digest=body?await passwordHash(body.password):initialHash;
 const user=(await client.query('INSERT INTO users(username,display_name,password_hash) VALUES($1,$1,$2) RETURNING id',[username,digest])).rows[0];
 await client.query('INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)',[user.id,role.id]);
 await audit(client,user.id,'admin.create');
 return true;
}
async function login(client,body,response){
 const username=name(body.username);
 const key=username.toLowerCase();
 const recent=(attempts.get(key)||[]).filter(time=>time>Date.now()-300000);
 check(recent.length<10,429,'تعداد تلاش‌ها زیاد است. پنج دقیقه صبر کنید.');
 attempts.set(key,[...recent,Date.now()]);
 const user=(await client.query(`SELECT id,password_hash FROM users WHERE enabled AND lower(username)=lower($1)`,[username])).rows[0];
 const digest=await passwordHash(body.password,user?.password_hash.split(':')[0],true);
 check(user&&crypto.timingSafeEqual(Buffer.from(user.password_hash),Buffer.from(digest)),401,'نام کاربری یا رمز اشتباه است.');
 attempts.delete(key);
 if(user.password_hash===initialHash){
  if(body.newPassword===undefined)return {changeRequired:true};
  const replacement=await passwordHash(body.newPassword);
  const changed=await client.query('UPDATE users SET password_hash=$1 WHERE id=$2 AND password_hash=$3 AND enabled',[replacement,user.id,initialHash]);
  check(changed.rowCount===1,409,'رمز اولیه دیگر معتبر نیست.');
  await audit(client,user.id,'password.change');
 }
 const token=crypto.randomBytes(32).toString('hex');
 await client.query("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '12 hours')",[hash(token),user.id]);
 await audit(client,user.id,'login');
 response.setHeader('Set-Cookie',`nodra=${token}; Path=/; HttpOnly; SameSite=Strict`);
 return {ok:true};
}
async function current(client,request){
 const token=request.headers.cookie?.match(/(?:^|;\s*)nodra=([a-f0-9]{64})\b/)?.[1];
 if(!token)return;
 return (await client.query(`SELECT users.id,username,display_name,user_sessions.id AS session_id FROM user_sessions JOIN users ON users.id=user_id
 WHERE token_hash=$1 AND expires_at>now() AND enabled`,[hash(token)])).rows[0];
}
async function directory(client){
 const sources={
  users:'SELECT id,username,display_name,enabled FROM users ORDER BY username',
  groups:'SELECT * FROM groups ORDER BY name',members:'SELECT * FROM user_groups',
  roles:'SELECT * FROM roles ORDER BY name', permissions:'SELECT * FROM permissions ORDER BY code',
  grants:'SELECT * FROM role_permissions',userRoles:'SELECT * FROM user_roles',groupRoles:'SELECT * FROM group_roles',
  sessions:`SELECT user_sessions.id,username,created_at_time,expires_at FROM
    (SELECT id,user_id,created_at AS created_at_time,expires_at FROM user_sessions WHERE expires_at>now()) user_sessions JOIN users ON users.id=user_id`,
  scopes:`SELECT * FROM access_scopes`,
  buildings:'SELECT id,name FROM buildings',floors:`SELECT floors.id,buildings.name||' / '||floors.name AS name FROM floors JOIN buildings ON building_id=buildings.id`,
  plans:`SELECT plans.id,buildings.name||' / '||floors.name||' / '||plans.name AS name FROM plans JOIN floors ON floor_id=floors.id JOIN buildings ON building_id=buildings.id WHERE deleted_at IS NULL`,
  cameras:`SELECT id,name||' · '||left(code,8) AS name FROM cameras`
 };
 const result={};
 for(const [key,query] of Object.entries(sources))result[key]=(await client.query(query)).rows;
 return result;
}
async function updateDirectory(client,user,body){
 await client.query('SELECT pg_advisory_xact_lock(4808789)');
 const {kind,id}=body;
 if(kind==='user'){
  const pwd=body.password?await passwordHash(body.password):null;
  const username=name(body.username),label=name(body.display_name||username);
  if(!id){
   check(pwd);
   await client.query(`INSERT INTO users(username,display_name,password_hash) VALUES($1,$2,$3)`,[username,label,pwd]);
  }else{
   check(id!==user||body.enabled,400,'حساب خودتان را غیرفعال نکنید.');
   await client.query(`UPDATE users SET username=$1,display_name=$2,password_hash=COALESCE($3,password_hash),enabled=$4 WHERE id=$5`,[username,label,pwd,!!body.enabled,id]);
   if(pwd||!body.enabled)await client.query('DELETE FROM user_sessions WHERE user_id=$1',[id]);
  }
 }else if(kind==='group'){
  if(id)await client.query('UPDATE groups SET name=$1 WHERE id=$2',[name(body.name),id]);
  else await client.query('INSERT INTO groups(name) VALUES($1)',[name(body.name)]);
 }else if(kind==='role'){
  check(Array.isArray(body.permissions));
  const row=(await client.query(id?'UPDATE roles SET name=$1 WHERE id=$2 AND NOT builtin RETURNING id':'INSERT INTO roles(name) VALUES($1) RETURNING id',id?[name(body.name),id]:[name(body.name)])).rows[0];
  allow(row);
  await client.query('DELETE FROM role_permissions WHERE role_id=$1',[row.id]);
  await client.query('INSERT INTO role_permissions SELECT $1,unnest($2::text[])',[row.id,body.permissions]);
 }else if(kind==='member'){
  await client.query(body.remove?'DELETE FROM user_groups WHERE user_id=$1 AND group_id=$2':'INSERT INTO user_groups VALUES($1,$2) ON CONFLICT DO NOTHING',[body.user,body.group]);
 }else if(kind==='revoke'){
  await client.query('DELETE FROM user_sessions WHERE id=$1',[id]);
 }else if(kind==='grant'){
  const group=body.target==='group',table=group?'group_roles':'user_roles',column=group?'group_id':'user_id';
  let scope=null;
  if(body.scope){
   check(['building','floor','plan','camera'].includes(body.scope));
   const field=body.scope+'_id';
   check(body.resource);
   scope=(await client.query(`INSERT INTO access_scopes(${field}) VALUES($1) ON CONFLICT(${field}) DO UPDATE SET ${field}=excluded.${field} RETURNING id`,[body.resource])).rows[0].id;
  }
  await client.query(body.remove?`DELETE FROM ${table} WHERE ${column}=$1 AND role_id=$2 AND scope_id IS NOT DISTINCT FROM $3`:
   `INSERT INTO ${table} VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[body.targetId,body.role,scope]);
 }else check(false);
 check((await client.query(`SELECT 1 FROM user_roles JOIN users ON users.id=user_id JOIN roles ON roles.id=role_id
  WHERE enabled AND roles.name='مدیر کل' AND scope_id IS NULL LIMIT 1`)).rowCount,409,'حداقل یک مدیر کل فعال لازم است.');
 await audit(client,user,'admin.'+kind,id||body.targetId||body.user||body.username||body.name);
 return {ok:true};
}
module.exports={login,provisionAdmin,current,directory,updateDirectory};
