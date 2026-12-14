const {pool,transaction,partitions,secret}=require('./db.cjs');
const {endpoint}=require('./cameras.cjs');
const sharp=require('sharp');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs');
const limit=12*1024*1024;
async function frame(camera){
 const url=new URL(endpoint(camera.endpoint));
 const {username,password}=secret(camera.credentials,false);
 let bytes;
 if(url.protocol==='rtsp:'){
  if(username){url.username=username;url.password=password}
  const result=await promisify(execFile)('ffmpeg',['-nostdin','-loglevel','error','-rtsp_transport','tcp','-protocol_whitelist','tcp,rtsp,rtp','-i',url.href,'-frames:v','1','-f','image2pipe','-vcodec','mjpeg','pipe:1'],{timeout:15000,killSignal:'SIGKILL',encoding:'buffer',maxBuffer:limit});
  bytes=result.stdout;
 }else{
  const options={signal:AbortSignal.timeout(14000),redirect:'error'};
  let response=await fetch(url,options);
  if(response.status===401&&username){
   const basic=/^basic/i.test(response.headers.get('www-authenticate'));
   await response.body?.cancel();
   const {DigestClient}=await import('digest-fetch');
   response=await new DigestClient(username,password,{basic}).fetch(url.href,options);
  }
  if(!response.ok){await response.body?.cancel();throw Error('http')}
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
   size+=chunk.length;
   if(size>limit)throw Error('too large');
   chunks.push(chunk);
  }
  bytes=Buffer.concat(chunks);
 }
 const input=sharp(bytes,{limitInputPixels:25000000});
 if(!['jpeg','png','webp'].includes((await input.metadata()).format))throw Error('format');
 return input.jpeg({quality:86}).toBuffer({resolveWithObject:true});
}
async function capture(camera){
 let image;
 try{image=await frame(camera)}catch{image=null}
 await transaction(async client=>{
  const result=await client.query(`SELECT status FROM cameras JOIN camera_connections ON cameras.id=camera_id
   WHERE camera_id=$1 AND is_enabled AND camera_connections.updated_at::text=$2 FOR UPDATE OF cameras`,[camera.camera_id,camera.stamp]);
  if(!result.rowCount)return;
  const status=image?'online':'offline';
  if(image)await client.query(`INSERT INTO camera_snapshots(camera_id,image_data,width,height) VALUES($1,$2,$3,$4)`,[camera.camera_id,image.data,image.info.width,image.info.height]);
  await client.query(`UPDATE cameras SET status=$2,last_seen_at=CASE WHEN $2='online' THEN now() ELSE last_seen_at END WHERE id=$1`,[camera.camera_id,status]);
  if(status!==result.rows[0].status)await client.query('INSERT INTO camera_events(camera_id,event) VALUES($1,$2)',[camera.camera_id,status]);
 });
}
async function tick(){
 const result=await pool.query(`WITH due AS (SELECT camera_id FROM camera_connections JOIN cameras ON cameras.id=camera_id
 WHERE is_enabled AND next_capture_at<=now() ORDER BY next_capture_at LIMIT 8 FOR UPDATE OF camera_connections SKIP LOCKED)
 UPDATE camera_connections AS conn SET next_capture_at=now()+make_interval(secs=>interval_seconds)
 FROM due WHERE conn.camera_id=due.camera_id RETURNING conn.*,conn.updated_at::text AS stamp`);
 await Promise.all(result.rows.map(capture));
 fs.writeFileSync('/tmp/heartbeat','ok');
 return result.rowCount;
}
async function run(){
 let maintenance=0;
 for(;;){
  try{
   if(Date.now()>maintenance){
    await partitions(pool);
    await pool.query(`DELETE FROM camera_snapshots USING camera_connections AS cfg WHERE camera_snapshots.camera_id=cfg.camera_id
     AND retention_days IS NOT NULL AND captured_at<now()-make_interval(days=>retention_days)`);
    await pool.query('DELETE FROM user_sessions WHERE expires_at<=now()');
    maintenance=Date.now()+3600000;
   }
   if(await tick()===8)continue;
  }catch(error){console.error('Snapshot job failed:',error.code||error.name)}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
}
if(require.main===module)run();
module.exports={tick};
