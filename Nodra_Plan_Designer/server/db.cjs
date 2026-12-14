const {Pool}=require('pg');
const fs=require('node:fs');
const crypto=require('node:crypto');
const pool=new Pool({password:fs.readFileSync('/keys/app','utf8').trim(),connectionTimeoutMillis:5000,max:12});
pool.on('error',error=>console.error('PostgreSQL',error.code));
async function transaction(action){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const result=await action(client);
  await client.query('COMMIT');
  return result;
 }catch(error){
  await client.query('ROLLBACK');
  throw error;
 }finally{client.release()}
}
function check(condition,status=400,message='دادهٔ ورودی معتبر نیست.'){
 if(!condition)throw Object.assign(new Error(message),{status});
}
function name(value){
 check(typeof value==='string'&&value.trim()&&value.length<=120);
 return value.trim();
}
async function audit(client,user,action,subject=null){
 await client.query('INSERT INTO audit_logs(user_id,action,subject) VALUES($1,$2,$3)',[user,action,subject]);
}
async function permissions(client,user){
 const result=await client.query(`WITH grants AS (
 SELECT role_id,scope_id FROM user_roles WHERE user_id=$1
 UNION SELECT role_id,scope_id FROM group_roles JOIN user_groups USING(group_id) WHERE user_id=$1
 ) SELECT permission,scope_id, building_id,floor_id,plan_id,camera_id FROM grants JOIN role_permissions USING(role_id)
 LEFT JOIN access_scopes ON access_scopes.id=scope_id`,[user]);
 return (permission,resource={})=>result.rows.some(row=>row.permission===permission&&(!row.scope_id||
 ['building_id','floor_id','plan_id','camera_id'].some(key=>row[key]&&row[key]===resource[key])));
}
function allow(condition){check(condition,403,'دسترسی مجاز نیست.')}
async function partitions(client){
 for(const offset of [0,1]){
  const now=new Date();
  const month=delta=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+delta,1)).toISOString();
  const table='snapshots_'+month(offset).slice(0,7).replace('-','_');
  await client.query(`CREATE TABLE IF NOT EXISTS ${table} PARTITION OF camera_snapshots FOR VALUES FROM ('${month(offset)}') TO ('${month(offset+1)}')`);
 }
}
function secret(value,encrypt=true){
 const key=Buffer.from(fs.readFileSync('/keys/camera','utf8').trim(),'hex');
 if(encrypt){
  const iv=crypto.randomBytes(12), cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
 }
 const data=Buffer.from(value,'base64');
 const decipher=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
 decipher.setAuthTag(data.subarray(12,28));
 return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString());
}
module.exports={pool,transaction,check,name,audit,permissions,allow,partitions,secret};
