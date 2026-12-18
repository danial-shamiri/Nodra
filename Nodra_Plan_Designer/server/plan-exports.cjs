const {mkdir,readFile,rename,rm,writeFile}=require('node:fs/promises');
const {join,resolve}=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {zipSync}=require('../dist/02-scripts/fflate.js');

const root=resolve(process.env.PLAN_EXPORT_DIR||'/workspace/.nodra-plan-exports');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const relativePath=(id,version,hash)=>`${id}/${version}-${hash}.zip`;

async function storePlanExport(client,{id,version,legacy_id,document}){
 const payload=Buffer.from(JSON.stringify({format:'eitc-plan-archive',version:1,active:legacy_id,plans:{[legacy_id]:document}}));
 const hash=sha256(payload);
 const path=relativePath(id,version,hash);
 const destination=join(root,path);
 await mkdir(join(root,id),{recursive:true,mode:0o700});
 const zip=Buffer.from(zipSync({'Plans/backup.json':payload},{level:3,mtime:new Date(2000,0,1)}));
 const staging=destination+'.'+randomUUID()+'.tmp';
 try{
  await writeFile(staging,zip,{flag:'wx',mode:0o600});
  await rename(staging,destination);
 }finally{
  await rm(staging,{force:true});
 }
 await client.query(`INSERT INTO plan_exports(plan_id,version,storage_path,source_sha256,file_sha256,byte_size)
  VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(plan_id,version) DO UPDATE SET storage_path=excluded.storage_path,
  source_sha256=excluded.source_sha256,file_sha256=excluded.file_sha256,byte_size=excluded.byte_size`,
 [id,version,path,hash,sha256(zip),zip.length]);
 return zip;
}

async function initializeExports(client){
 await mkdir(root,{recursive:true,mode:0o700});
 await client.query(`CREATE TABLE IF NOT EXISTS plan_exports(
  plan_id uuid NOT NULL, version int NOT NULL,
  storage_path text NOT NULL UNIQUE,
  source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[0-9a-f]{64}$'),
  file_sha256 text NOT NULL CHECK(file_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CHECK(byte_size>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(plan_id,version),
  FOREIGN KEY(plan_id,version) REFERENCES plan_revisions ON DELETE CASCADE
 )`);
 await client.query("INSERT INTO permissions VALUES ('plan.export') ON CONFLICT DO NOTHING");
 await client.query(`INSERT INTO role_permissions(role_id,permission)
  SELECT id,'plan.export' FROM roles WHERE builtin AND name='مدیر کل'
  ON CONFLICT DO NOTHING`);
}

async function backfillExports(client){
 const {rows}=await client.query(`SELECT plans.id,plans.legacy_id,plans.version,document FROM plans
  JOIN plan_revisions ON plan_revisions.plan_id=plans.id AND plan_revisions.version=plans.version
  LEFT JOIN plan_exports ON plan_exports.plan_id=plans.id AND plan_exports.version=plans.version
  WHERE plans.deleted_at IS NULL AND plan_exports.plan_id IS NULL`);
 for(const row of rows)await storePlanExport(client,row);
}

async function readPlanExport(client,plan){
 const {rows:[file]}=await client.query('SELECT storage_path,source_sha256,file_sha256 FROM plan_exports WHERE plan_id=$1 AND version=$2',[plan.id,plan.version]);
 if(file&&file.storage_path===relativePath(plan.id,plan.version,file.source_sha256)){
  try{
   const bytes=await readFile(join(root,file.storage_path));
   if(sha256(bytes)===file.file_sha256)return bytes;
  }catch(error){if(error.code!=='ENOENT')throw error}
 }
 const {rows:[revision]}=await client.query('SELECT document FROM plan_revisions WHERE plan_id=$1 AND version=$2',[plan.id,plan.version]);
 return storePlanExport(client,{...plan,document:revision.document});
}

module.exports={initializeExports,backfillExports,storePlanExport,readPlanExport};
