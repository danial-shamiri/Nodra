'use strict';
const pages=['داشبورد','نمای زنده','بازپخش','رویدادها و هشدارها','پرونده‌ها و خروجی‌ها','دستگاه‌ها و کانال‌ها','مدیریت و دسترسی‌ها','لاگ‌ها','حساب من'];
const routes=['dashboard','live','playback','events','cases','devices','access','logs','account'];
const roles={admin:'مدیر سامانه',operator:'اپراتور',viewer:'مشاهده‌گر'};
const blank=()=>({devices:[],channels:[],events:[],cases:[],clips:[],users:[],audit:[]});
let state=blank(),session={},page=0,layout=4,columns=2,selectedTile=0,mediaIds=[],streamModes=[],eventFilter='all',pollTimer,noticeTimer;
const wallPageCapacity=25, wallRotationDelay=10000;
let wallPages=[],wallPageIndex=0,wallRotationTimer;
const $=s=>document.querySelector(s),esc=safe;
const action=(text,name,primary=false,value=null)=>
 '<button type="button" class="'+(primary?'primary':'secondary')+'" data-action="'+name+'"'+
 (value===null?'':' data-value="'+Number(value)+'"')+'>'+t(text)+'</button>';

const buttonActions = new Map(Object.entries({
 closeModal:()=>modal.close(), account:()=>pickPage(8), logout:()=>logout(),
 toggleNavigation:()=>toggleNavigation(), checkCameras:()=>checkCameras(),
 fullWall:()=>fullWall(), pickCamera:id=>pickCamera(id), editArchiveRange:()=>editArchiveRange(),
 playClip:id=>playClip(id), previewRange:()=>previewRange(), refresh:()=>refresh(), ack:id=>ack(id),
 newCase:()=>newCase(), testDevice:(id,button)=>testDevice(id,button),
 deviceForm:id=>deviceForm(id??undefined), manualDvr:()=>deviceForm(undefined,true), removeDevice:id=>removeDevice(id),
 renameChannel:id=>renameChannel(id), roleForm:index=>roleForm(index),
 newUser:()=>newUser(), logsPage:()=>logsPage()
}));
document.addEventListener('click',event=>{
 const summary=event.target.closest('.camera-recorder > summary');
 if(summary&&!summary.parentElement.open){
  const recorder=summary.parentElement;
  const cameras=recorderChannels(recorder);
  if(cameras.length>wallPageCapacity){
   event.preventDefault();
   showRecorder(recorder,cameras);
   return;
  }
 }
 const button=event.target.closest('button[data-action]');
 const tile=event.target.closest('.tile[data-index]');
 if(tile)markTile(Number(tile.dataset.index));
 const handler=button&&buttonActions.get(button.dataset.action);
 if(handler)handler(button.hasAttribute('data-value')?Number(button.dataset.value):null,button);
});
document.addEventListener('dblclick',event=>{
 const tile=event.target.closest('.wall .tile[data-assigned="true"]');
 if(tile&&!event.target.closest('select')){
  const toggle=document.fullscreenElement===tile?document.exitFullscreen():tile.requestFullscreen();
  toggle.catch(error=>toast(error.message));
  return;
 }
 const summary=event.target.closest('.camera-recorder > summary');
 if(!summary)return;
 const recorder=summary.parentElement;
 const cameras=recorderChannels(recorder);
 if(!cameras.length||cameras.length>wallPageCapacity)return;
 event.preventDefault();
 showRecorder(recorder,cameras);
});
document.addEventListener('change',event=>{
 const select=event.target;
 switch(select.dataset.change){
  case 'stream':setStream(Number(select.dataset.tileIndex),select.value);break;
  case 'layout':if(select.value==='custom')customLayout();else changeLayout(Math.sqrt(Number(select.value)),Math.sqrt(Number(select.value)));break;
  case 'wall-page':selectWallPage(Number(select.value));saveLayout();break;
  case 'event':eventFilter=select.value;eventPage();break;
  case 'logs':logsPage();break;
 }
});
const option=(v,label,sel)=>'<option value="'+esc(v)+'" '+(String(sel)===String(v)?'selected':'')+'>'+esc(t(label))+'</option>';
const row=(label,content)=>'<label>'+t(label)+content+'</label>';
const input=(name,label,value='',type='text',req=true)=>row(label,'<input name="'+name+'" type="'+type+'" '+(type==='datetime-local'?'step="1"':'')+' value="'+esc(value)+'" '+(req?'required':'')+'>');
const choice=(name,label,opts,value)=>row(label,'<select name="'+name+'">'+opts.map(([k,v])=>option(k,v,value)).join('')+'</select>');
const empty=text=>'<p class="empty">'+esc(t(text))+'</p>';
const table=(heads,lines)=>lines.length?'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+t(h)+'</th>').join('')+'</tr></thead><tbody>'+lines.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'';
const panel=(title,body,tools='')=>'<section class="pane"><div class="panehead"><h2>'+t(title)+'</h2>'+tools+'</div>'+body+'</section>';
function toast(text){notice.hidden=false;notice.textContent=t(text);clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.hidden=true,5500)}
async function api(path,data){const res=await fetch('/api/'+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(res.status===401){session={};location.replace('/');throw Error('لطفاً دوباره وارد شوید.')}const result=await res.json();if(!res.ok)throw Error(result.error||'عملیات انجام نشد');return result}
function popup(title,body){if(modal.open)modal.close();modal.innerHTML='<div class="panehead"><h2>'+t(title)+'</h2>'+action('×','closeModal')+'</div>'+body;modal.showModal()}
function form(title,fields,submit,handler){popup(title,'<form><div class="fields">'+fields+'</div><p class="feedback" role="alert"></p><button class="primary">'+t(submit)+'</button></form>');const el=modal.querySelector('form');el.onsubmit=async e=>{e.preventDefault();const button=el.querySelector('button');button.disabled=true;el.querySelector('.feedback').textContent=t('در حال انجام…');try{await handler(Object.fromEntries(new FormData(el)));modal.close();await refresh()}catch(e){el.querySelector('.feedback').textContent=t(e.message)}finally{button.disabled=false}}}
function layoutKey(){return 'nodra-layout:'+session.user.name}
async function logout(){await api('logout',{});location.replace('/')}
function permitted(admin=false){
 if(!session.user){location.replace('/');return false}
 if(admin?session.user.role!=='admin':session.user.role==='viewer'){toast('این عملیات برای نقش شما فعال نیست');return false}
 return true;
}
async function refresh(){state=await api('state');render()}
function accountPage(){
 contents.innerHTML=panel('حساب کاربری',table(['نام کاربری','نقش'],[[esc(session.user.name),t(roles[session.user.role])]]),action('خروج','logout'));
}
document.addEventListener('keydown',event=>{
 const tile=event.target.closest('.tile[data-index]');
 if(event.target===tile&&tile&&['Enter',' '].includes(event.key)){
  event.preventDefault();markTile(Number(tile.dataset.index));
 }
});
const cameraStatus=channel=>channel.ping_status==='قطع'?'قطع':
 channel.video_status==='unavailable'?'هشدار':channel.ping_status||
 (channel.video_status==='available'?'سالم':'نامشخص');
const pingLabel=status=>status==='سالم'?'پاسخ می‌دهد':status==='قطع'?'بدون پاسخ':'نامشخص';
const videoLabel=status=>status==='available'?'تصویر دارد':status==='unavailable'?'بدون تصویر':'در انتظار نمونه';
let healthPollTimer;
function drawHealthCheck(check){
 const tools=$('#health-tools');
 if(!tools||tools.hidden)return;
 tools.querySelector('button').disabled=Boolean(check?.running)||!state.channels.length;
 const progress=$('#health-progress'),details=$('#health-results');
 details.hidden=!check;
 if(!check){progress.textContent='';return}
 const results=check.results;
 const done=results.filter(camera=>camera.video).length;
 if(check.running){
  progress.textContent=t('در حال بررسی دوربین‌ها')+' · '+f(done)+' / '+f(results.length);
 }else{
  progress.textContent=t('بررسی کامل شد')+' · '+new Date(check.finished*1000).toLocaleTimeString(language==='en'?'en-GB':'fa-IR');
 }
 $('#health-table').innerHTML=table(['رکوردر','دوربین','Ping','تصویر'],results.map(camera=>[
  esc(camera.recorder),esc(camera.name),
  t(check.ping_done?pingLabel(camera.ping):'در انتظار بررسی شبکه'),
  t(camera.video==='skipped'?'بررسی نشد':videoLabel(camera.video))
 ]));
}
async function pollHealthCheck(check=undefined){
 clearTimeout(healthPollTimer);
 if(page!==0||session.user?.role==='viewer')return;
 if(check===undefined)check=(await api('healthcheck')).check;
 if(page!==0)return;
 drawHealthCheck(check);
 if(check?.running)healthPollTimer=setTimeout(()=>pollHealthCheck(),1500);
}
async function checkCameras(){
 const button=$('#health-tools button');
 button.disabled=true;
 try{
  const {check}=await api('healthcheck',{});
  if(page===0)$('#health-results').open=true;
  await pollHealthCheck(check);
 }catch(error){button.disabled=false;toast(error.message)}
}
let navigationCollapsed=false;
try{navigationCollapsed=localStorage.getItem('nodra-navigation-collapsed')==='yes'}catch{}
function toggleNavigation(){
 navigationCollapsed=!navigationCollapsed;
 document.body.classList.toggle('nav-collapsed',navigationCollapsed);
 $('[data-action="toggleNavigation"]').setAttribute('aria-expanded',String(!navigationCollapsed));
 try{localStorage.setItem('nodra-navigation-collapsed',navigationCollapsed?'yes':'no')}catch{}
}
function mapData(){
 mapTitle.textContent=t('نقشهٔ رکوردرها');active=null;motion=null;center=null;zoom=0;pan.x=pan.y=0;back.hidden=true;scatterCache=null;
 cams.splice(0);companies.splice(0);
 const devices=new Map(state.devices.map(device=>[device.id,device]));
 const recorders=new Map();
 for(const channel of state.channels){
  const device=devices.get(channel.device);
  if(!device)continue;
  let site=recorders.get(device.id);
  if(!site){
   const index=recorders.size;
   site={name:device.name,x:(index%3-1)*.65,z:.25+Math.floor(index/3)*.33+(index%2)*.28,channels:[]};
   recorders.set(device.id,site);
   companies.push(site);
  }
  site.channels.push(cams.length);
  cams.push([device.name,channel.name,cameraStatus(channel),channel.camera_ip,channel.ping_status,channel.camera_mac,channel.video_status]);
 }
 const inventory=document.getElementById('camera-addresses');
 inventory.innerHTML=session.user.role==='admin'&&cams.length?panel('نشانی دوربین‌ها',table(['سایت','رکوردر','دوربین','IP دوربین','MAC','Ping','تصویر'],state.channels.map(channel=>{
  const device=devices.get(channel.device);
  return [esc(device?.site),esc(device?.name),esc(channel.name),channel.camera_ip?'<bdi dir="ltr">'+esc(channel.camera_ip)+'</bdi>':t('گزارش نشده'),'<bdi dir="ltr" data-camera-mac="'+channel.id+'">'+esc(channel.camera_mac||'—')+'</bdi>','<span data-camera-ping="'+channel.id+'">'+t(pingLabel(channel.ping_status))+'</span>','<span data-camera-video="'+channel.id+'">'+t(videoLabel(channel.video_status))+'</span>'];
 }))):'';
 if(companies.length){
  const midpoint=axis=>(Math.min(...companies.map(c=>c[axis]))+Math.max(...companies.map(c=>c[axis])))/2;
  mapOrigin={x:midpoint('x'),z:midpoint('z')};
 }else mapOrigin={x:0,z:.42};
 const stats=[cams.length,...['سالم','هشدار','قطع'].map(status=>cams.filter(c=>c[2]===status).length)];
 document.querySelectorAll('.summary b').forEach((el,i)=>el.textContent=f(stats[i]));showNodes();resize();
 const healthTools=$('#health-tools');
 healthTools.hidden=session.user.role==='viewer';
 if(!healthTools.hidden)pollHealthCheck();
 if(!cams.length)details.textContent=t(session.user.role==='admin'?'برای نمایش دوربین‌ها، از تب دستگاه‌ها یک رکوردر اضافه کنید.':'هنوز دوربینی برای نمایش ثبت نشده است.');
}
function pickPage(i){location.hash=routes[i];if(page===i)render()}
function render(){
 if(!session.user)return;
 const admin=session.user.role==='admin';
 const requested=Math.max(0,routes.indexOf(location.hash.slice(1)));
 page=!admin&&[5,6,7].includes(requested)?0:requested;
 if(page!==1)clearTimeout(wallRotationTimer);
 dashboard.hidden=page!==0;workspace.hidden=!page;
 $('#adminNav').hidden=!admin;
 document.body.classList.toggle('live-view',page===1);
 document.body.classList.toggle('nav-collapsed',navigationCollapsed);
 if(page!==0)clearTimeout(healthPollTimer);
 navItems.forEach((el,i)=>{el.hidden=!admin&&[5,6,7].includes(i);el.classList.toggle('current',i===page);el.onclick=()=>pickPage(i);el.tabIndex=0;el.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();pickPage(i)}}});
 const username=esc(session.user.name);
 const toggle='<button type="button" class="secondary sidebar-toggle" data-action="toggleNavigation" aria-controls="main-navigation" aria-expanded="'+!navigationCollapsed+'" aria-label="'+t('باز و بسته کردن منو')+'" title="'+t('باز و بسته کردن منو')+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>';
 document.querySelector('header').innerHTML='<div class="btns header-nav">'+toggle+'<span class="crumb"><bdi>Nodra VMS</bdi>　 /　 '+t(pages[page])+'</span></div><div class="btns">'+languageButton()+'<button type="button" class="secondary account-avatar" data-action="account" title="'+username+markup('" aria-label="حساب ')+username+'">'+esc(Array.from(session.user.name)[0]?.toLocaleUpperCase()||'؟')+'</button></div>';
 stopLiveStreams();
 workspace.replaceChildren();if(!page){mapData();return}
 const subtitles=['','پایش هم‌زمان تصویر کانال‌ها','انتخاب دوربین و بازهٔ زمانی روی رکوردر','پیگیری خطاهای اتصال و هشدارها','نگهداری یادداشت‌ها و کلیپ‌های بررسی حادثه','ثبت رکوردر و کشف کانال‌ها','مدیریت حساب‌ها، نقش‌ها و سابقهٔ عملیات','بررسی رخدادها و خطاهای سرویس',''];
 workspace.innerHTML='<div class="intro"><h1>'+t(pages[page])+'</h1>'+(page===1?'':'<p class="mut">'+t(subtitles[page])+'</p>')+'</div><div id="contents"></div>';
 [null,livePage,playPage,eventPage,casePage,devicePage,accessPage,logsPage,accountPage][page]();
}
function channels(){return state.channels.map(c=>[c.id,state.devices.find(d=>d.id===c.device)?.site+' / '+c.name])}
const presets=[1,4,9,16,25];
const validLayout=n=>Number.isInteger(n)&&n>=1&&n<=wallPageCapacity;
const currentWallLayout=()=>({layout,columns,mediaIds,streamModes});
function recorderChannels(recorder){
 return state.channels.filter(channel=>channel.device===Number(recorder.dataset.recorder));
}
function splitWallPages(cameras){
 const result=[];
 for(let offset=0;offset<cameras.length;offset+=wallPageCapacity){
  const ids=cameras.slice(offset,offset+wallPageCapacity).map(channel=>channel.id);
  result.push({layout:ids.length,columns:Math.ceil(Math.sqrt(ids.length)),mediaIds:ids,streamModes:[]});
 }
 return result;
}
function applyWallLayout(view){
 ({layout,columns,mediaIds,streamModes}=view);
 selectedTile=0;
}
function showRecorder(recorder,cameras){
 const views=splitWallPages(cameras);
 recorder.open=true;
 wallPages=views.length>1?views:[];
 wallPageIndex=0;
 applyWallLayout(views[0]);
 livePage();
 saveLayout();
}
function scheduleWallRotation(){
 clearTimeout(wallRotationTimer);
 if(page!==1||document.hidden||modal.open||wallPages.length<2||document.fullscreenElement?.matches('.tile'))return;
 wallRotationTimer=setTimeout(()=>selectWallPage((wallPageIndex+1)%wallPages.length),wallRotationDelay);
}
function selectWallPage(index){
 if(!Number.isInteger(index)||!wallPages[index])return;
 if(index!==wallPageIndex){
  const wall=workspace.querySelector('.wall');
  stopLiveStreams();
  wallPageIndex=index;
  applyWallLayout(wallPages[index]);
  if(!wall){livePage();return}
  wall.className='wall size'+layout;
  wall.style.setProperty('--columns',columns);
  wall.style.setProperty('--rows',Math.ceil(layout/columns));
  wall.innerHTML=wallTiles();
  if(document.fullscreenElement===wall)setFullscreenGrid(wall);
  workspace.querySelector('[data-change="wall-page"]').value=String(index);
  workspace.querySelector('[data-change="layout"]').value=String(wallPreset());
  resumeLiveStreams();
 }
 scheduleWallRotation();
}
function renderTile(i){
 const channel=state.channels.find(c=>c.id===Number(mediaIds[i]));
 const mode=streamModes[i]||(channel?.has_sub?'sub':'main');
 const stream=markup(' <select aria-label="جریان تصویر ')+f(i+1)+'" data-change="stream" data-tile-index="'+i+'">'+
  '<option value="sub" '+(mode==='sub'?'selected ':'')+(channel&&!channel.has_sub?'disabled':'')+'>Substream</option>'+
  option('main','Mainstream',mode)+'</select>';
 const feed=channel?channel.id+':'+mode:'';
 const image='<img alt="" data-wall-feed="'+feed+markup('"><div class="idle feed-status" role="status">در حال اتصال…</div>');
 return '<article class="tile'+(i===selectedTile?' selected':'')+'" data-index="'+i+'" data-assigned="'+Boolean(channel)+markup('" tabindex="0" aria-label="تصویر ')+f(i+1)+(channel?'، '+esc(channel.name):'')+'"><div class="tile-head">'+esc(channel?.name||t('تصویر')+' '+f(i+1))+stream+'</div>'+
  (channel?image:markup('<div class="idle">انتخاب دوربین</div>'))+'</article>';
}
function markTile(i){
 selectedTile=i;
 document.querySelectorAll('.wall .tile').forEach(tile=>tile.classList.toggle('selected',Number(tile.dataset.index)===i));
}
async function updateTile(i){
 const tile=document.querySelector('.wall [data-index="'+i+'"]');
 const previous=tile.querySelector('img');
 const request=wallRequest;
 if(previous?.hasAttribute('src'))URL.revokeObjectURL(previous.src);
 if(request){
  for(const [key,image] of request.images)if(image===previous)request.images.delete(key);
 }
 tile.outerHTML=renderTile(i);
 const image=document.querySelector('.wall [data-index="'+i+'"] img');
 if(!request){resumeLiveStreams();return}
 if(!image)return;
 const key=request.nextKey++;
 const [channel,mode]=image.dataset.wallFeed.split(':');
 request.images.set(key,image);
 try{
  await request.ready;
  if(request.signal.aborted)return;
  await api('wallslot',{wall:request.wallId,index:i,key,channel,mode});
 }catch(error){
  if(!request.signal.aborted&&image.isConnected)image.nextElementSibling.textContent=t('تغییر جریان انجام نشد');
 }
}
function pickCamera(id){
 const channel=state.channels.find(c=>c.id===id);
 if(!channel)return;
 mediaIds[selectedTile]=id;
 if(streamModes[selectedTile]==='sub'&&!channel.has_sub)streamModes[selectedTile]='main';
 updateTile(selectedTile);
 saveLayout();
}
function setStream(i,mode){
 streamModes[i]=mode;
 updateTile(i);
 saveLayout();
}
let wallRequest=null;
function stopLiveStreams(root=workspace){
 if(root===workspace){
  wallRequest?.abort();
  wallRequest=null;
  for(const image of root.querySelectorAll('img[data-wall-feed][src]')){
   URL.revokeObjectURL(image.src);
   image.removeAttribute('src');
  }
 }
}
function resumeLiveStreams(){
 if(page!==1||document.hidden||wallRequest)return;
 const images=[...workspace.querySelectorAll('img[data-wall-feed]')];
 if(images.length)readWall(images);
}
async function readWall(images){
 const request=new AbortController();
 request.wallId=crypto.randomUUID();
 request.images=new Map();
 request.nextKey=25;
 wallRequest=request;
 const params=new URLSearchParams({wall:request.wallId,dense:layout>6?'1':'0'});
 for(const image of images){
  const index=Number(image.closest('.tile').dataset.index);
  request.images.set(index,image);
  params.append('feed',index+':'+image.dataset.wallFeed);
 }
 let reader;
 try{
  const response=await (request.ready=fetch('/api/wall?'+params,{signal:request.signal}).then(response=>{
   if(response.status===401){session={};location.replace('/');request.abort()}
   if(!response.ok||!response.body)throw Error('پخش دیوار تصویر شروع نشد.');
   return response;
  }));
  reader=response.body.getReader();
  let remainder=new Uint8Array();
  while(!request.signal.aborted){
   const {done,value}=await reader.read();
   if(done)break;
   const bytes=new Uint8Array(remainder.length+value.length);
   bytes.set(remainder);bytes.set(value,remainder.length);
   const header=new DataView(bytes.buffer);
   let offset=0;
   while(bytes.length-offset>=6){
    const index=header.getUint16(offset),size=header.getUint32(offset+2);
    if(bytes.length-offset<6+size)break;
    const image=request.images.get(index);
    if(image){
     if(image.hasAttribute('src'))URL.revokeObjectURL(image.src);
     if(size){
      image.src=URL.createObjectURL(new Blob([bytes.subarray(offset+6,offset+6+size)],{type:'image/jpeg'}));
     }else{
      image.removeAttribute('src');
      image.nextElementSibling.textContent=t('تصویر در دسترس نیست؛ اتصال مجدد…');
     }
    }
    offset+=6+size;
   }
   remainder=bytes.slice(offset);
  }
 }catch(error){if(!request.signal.aborted)toast(error.message)}
 finally{
  reader?.releaseLock();
  if(wallRequest===request){
   const retry=!request.signal.aborted;
   stopLiveStreams();
   if(retry)setTimeout(resumeLiveStreams,3000);
  }
 }
}
function suspendWall(){
 clearTimeout(wallRotationTimer);
 stopLiveStreams();
}
function resumeWall(){
 resumeLiveStreams();
 scheduleWallRotation();
}
document.addEventListener('visibilitychange',()=>document.hidden?suspendWall():resumeWall());
document.addEventListener('fullscreenchange',scheduleWallRotation);
window.addEventListener('pagehide',suspendWall);
window.addEventListener('pageshow',resumeWall);
const wallPreset=()=>presets.includes(layout)&&columns===Math.sqrt(layout)?layout:'custom';
const wallTiles=()=>Array.from({length:layout},(_,i)=>renderTile(i)).join('');
function wallPageSelector(){
 if(wallPages.length<2)return '';
 const label=t('صفحهٔ دیوار تصویر');
 return '<select aria-label="'+label+'" data-change="wall-page">'+
  wallPages.map((_,i)=>option(i,t('صفحه')+' '+f(i+1)+' / '+f(wallPages.length),wallPageIndex)).join('')+'</select>';
}
function livePage(){
 suspendWall();
 if(!state.devices.length){contents.innerHTML=panel('دیوار تصویر',empty('هنوز کانالی ثبت نشده است.'));return}
 const preset=wallPreset();
 const tools=markup('<div class="btns wall-controls"><select aria-label="تعداد تصاویر" data-change="layout">')+
  presets.map(n=>option(n,f(n)+' '+t('تصویر'),preset)).join('')+option('custom','سفارشی',preset)+'</select>'+
  markup('<button class="secondary fullscreen-button" type="button" data-action="fullWall" title="تمام‌صفحه" aria-label="تمام‌صفحه">')+
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg></button></div>';
 const openRecorders=new Set([...workspace.querySelectorAll('.camera-recorder[open]')].map(group=>Number(group.dataset.recorder)));
 const list=state.devices.map(device=>{
  const cameras=state.channels.filter(channel=>channel.device===device.id);
  return '<details class="camera-recorder" data-recorder="'+device.id+'" '+(openRecorders.has(device.id)?'open':'')+'><summary>'+esc(device.name)+'</summary>'+
   '<div class="recorder-channels">'+(cameras.map(channel=>action(esc(channel.name),'pickCamera',false,channel.id)).join('')||empty('دوربینی ثبت نشده است.'))+'</div></details>';
 }).join('');
 contents.innerHTML='<div class="live-stage"><section class="pane"><div class="panehead"><div class="wall-title"><h2>'+t('دیوار تصویر')+'</h2>'+
  wallPageSelector()+'</div>'+tools+'</div><div class="wall size'+layout+'" style="--columns:'+columns+';--rows:'+Math.ceil(layout/columns)+'">'+wallTiles()+'</div></section>'+
  markup('<aside class="pane camera-list" aria-label="رکوردرها"><h2>رکوردرها</h2>')+list+'</aside></div>';
 resumeWall();
}
function setFullscreenGrid(wall){
 const populated=[...wall.querySelectorAll('[data-assigned="true"]')];
 if(!populated.length)return false;
 const cols=Math.min(columns,populated.length);
 wall.style.setProperty('--full-columns',cols);
 wall.style.setProperty('--full-rows',Math.ceil(populated.length/cols));
 populated.at(-1).style.setProperty('--full-span',cols-(populated.length-1)%cols);
 return true;
}
async function fullWall(){
 const wall=document.querySelector('.wall');
 if(!setFullscreenGrid(wall)){toast('ابتدا یک دوربین انتخاب کنید.');return}
 await wall.requestFullscreen();
}
function changeLayout(cols,rows){
 if(!validLayout(cols)||!validLayout(rows)||!validLayout(cols*rows))return false;
 if(wallPages.length&&mediaIds.slice(cols*rows).some(Boolean)){
  workspace.querySelector('[data-change="layout"]').value=String(wallPreset());
  toast('چیدمان برای دوربین‌های این صفحه کوچک است.');
  return false;
 }
 layout=cols*rows;columns=cols;selectedTile=Math.min(selectedTile,layout-1);
 livePage();saveLayout();
 return true;
}
function customLayout(){
 clearTimeout(wallRotationTimer);
 const dimension=(name,label,value)=>row(label,'<input type="number" dir="ltr" name="'+name+'" min="1" max="25" step="1" required value="'+value+'">');
 modal.addEventListener('close',()=>{if(page===1){
  const select=document.querySelector('[data-change="layout"]');
  if(select)select.value=String(wallPreset());
  scheduleWallRotation();
 }},{once:true});
 popup('چیدمان سفارشی','<form><div class="fields">'+dimension('cols','ستون (عرض)',columns)+dimension('rows','ردیف (ارتفاع)',Math.ceil(layout/columns))+
  markup('</div><p class="feedback" role="alert"></p><button class="primary">اعمال چیدمان</button></form>'));
 modal.querySelector('form').onsubmit=e=>{
  e.preventDefault();
  const fields=e.currentTarget.elements,cols=fields.cols.valueAsNumber,rows=fields.rows.valueAsNumber;
  if(!validLayout(cols*rows)){e.currentTarget.querySelector('.feedback').textContent=t('حداکثر ۲۵ تصویر قابل نمایش است.');return}
  if(changeLayout(cols,rows))modal.close();
 };
}
function saveLayout(){
 const current=currentWallLayout();
 if(wallPages.length)wallPages[wallPageIndex]=current;
 try{localStorage.setItem(layoutKey(),JSON.stringify({...current,wallPages,wallPageIndex}))}catch{}
}
function restoreWallLayout(saved){
 if(!saved||!validLayout(saved.layout)||!Array.isArray(saved.mediaIds))return null;
 const count=saved.layout;
 return {
  layout:count,columns:validLayout(saved.columns)&&saved.columns<=count?saved.columns:Math.ceil(Math.sqrt(count)),
  mediaIds:saved.mediaIds,streamModes:Array.isArray(saved.streamModes)?saved.streamModes.map(mode=>['sub','main'].includes(mode)?mode:null):[]
 };
}
const persianDate=new Intl.DateTimeFormat('en-u-ca-persian-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
function persianParts(date){
 const parts=Object.fromEntries(persianDate.formatToParts(date).map(p=>[p.type,p.value]));
 return [Number(parts.year),Number(parts.month),Number(parts.day)];
}
const pad=n=>String(n).padStart(2,'0');
function rangeField(name,label,ms){
 const d=new Date(ms), localDay=Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
 const [y,m,day]=persianParts(localDay);
 return '<fieldset class="rangefield"><legend>'+t(label)+'</legend>'+input(name+'Date','تاریخ شمسی',f(y+'/'+pad(m)+'/'+pad(day)))+row('ساعت محلی','<input dir="ltr" type="time" step="1" required name="'+name+'Time" value="'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')+'">')+'</fieldset>';
}
function parsePersian(date,time){
 const normalized=date.trim().replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c));
 const match=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(normalized);
 if(!match)throw Error('تاریخ شمسی را به صورت سال/ماه/روز وارد کنید.');
 const [y,m,d]=match.slice(1).map(Number);
 if(y<1200||y>1600||m<1||m>12||d<1||d>31)throw Error('تاریخ شمسی نامعتبر است.');
 const target=y*10000+m*100+d, dayMs=86400000;
 let lo=Date.UTC(y+621,0,1)/dayMs,hi=Date.UTC(y+622,11,31)/dayMs;
 while(lo<=hi){
  const mid=Math.floor((lo+hi)/2),[py,pm,pd]=persianParts(mid*dayMs), current=py*10000+pm*100+pd;
  if(current<target){lo=mid+1;continue}
  if(current>target){hi=mid-1;continue}
  const gregorian=new Date(mid*dayMs),[hours,minutes,seconds=0]=time.split(':').map(Number);
  const local=new Date(gregorian.getUTCFullYear(),gregorian.getUTCMonth(),gregorian.getUTCDate(),hours,minutes,seconds);
  if(!Number.isFinite(+local)||local.getHours()!==hours||local.getMinutes()!==minutes)break;
  return Math.floor(+local/1000);
 }
 throw Error('تاریخ شمسی یا ساعت محلی نامعتبر است.');
}
let selectedArchiveRange=null;
function editArchiveRange(){
 const now=Date.now();
 popup('انتخاب بازهٔ بازپخش','<form><div class="archive-dates">'+
  rangeField('start','شروع بازه',selectedArchiveRange?selectedArchiveRange.start*1000:now-60000)+
  rangeField('end','پایان بازه',selectedArchiveRange?selectedArchiveRange.end*1000:now-30000)+
  markup('</div><p class="feedback" role="alert"></p><button class="primary">اعمال بازه</button></form>'));
 modal.querySelector('form').onsubmit=e=>{
  e.preventDefault();
  const d=Object.fromEntries(new FormData(e.currentTarget));
  try{
   const start=parsePersian(d.startDate,d.startTime),end=parsePersian(d.endDate,d.endTime);
   if(end<=start||end-start>1800)throw Error('بازه باید بین یک ثانیه و ۳۰ دقیقه باشد.');
   selectedArchiveRange={start,end,startDate:d.startDate};
   archiveRangeSummary();
   modal.close();
  }catch(error){e.currentTarget.querySelector('.feedback').textContent=t(error.message)}
 };
}
function archiveRangeSummary(){
 const summary=document.querySelector('#archiveRangeSummary');
 if(!summary)return;
 const time=new Intl.DateTimeFormat(language==='en'?'en-u-ca-persian':'fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'medium',hourCycle:'h23'});
 summary.textContent=selectedArchiveRange
  ? time.format(selectedArchiveRange.start*1000)+' '+t('تا')+' '+time.format(selectedArchiveRange.end*1000)
  : t('بازه‌ای انتخاب نشده است.');
}
function archiveRange(){
 if(!selectedArchiveRange){editArchiveRange();return null}
 const d=Object.fromEntries(new FormData(archiveForm));
 return {...d,...selectedArchiveRange};
}
function playPage(){
 if(!state.channels.length){contents.innerHTML=panel('بازپخش',empty('هنوز کانالی برای بازپخش ثبت نشده است.'))+clipsPanel();return}
 contents.innerHTML=panel('انتخاب ضبط','<form id="archiveForm"><div class="archive-range-bar">'+action('انتخاب بازه','editArchiveRange')+'<span class="mut" id="archiveRangeSummary"></span></div><div class="fields">'+choice('channel','دوربین',channels())+input('name','نام کلیپ','بازبینی دوربین')+choice('case_id','پرونده',[[0,'بدون پرونده'],...state.cases.map(c=>[c.id,c.name])])+markup('</div><p class="mut">زمان محلی سیستم · حداکثر ۳۰ دقیقه برای هر کلیپ</p><button type="button" class="primary" data-action="previewRange">پخش بازهٔ انتخابی</button> <button class="secondary">خروجی MP4 از بازه</button></form>'))+panel('پخش آرشیو',markup('<video id="archivePlayer" controls playsinline></video><p class="mut" id="playerCaption">یک دوربین و بازهٔ زمانی انتخاب کنید.</p>'))+clipsPanel();
 archiveRangeSummary();
 archiveForm.onsubmit=async e=>{e.preventDefault();if(!permitted())return;const range=archiveRange();if(!range)return;await api('export',range);toast('درخواست ثبت شد. کلیپ در فهرست خروجی‌ها ظاهر می‌شود.');await refresh();startPoll()}
}
function previewRange(){
 if(!archiveForm.reportValidity())return;
 const d=archiveRange();if(!d)return;
 const {start,end}=d;
 archivePlayer.onerror=()=>toast('بازپخش شروع نشد؛ وجود ضبط، مسیر آرشیو و کدک ویدئو را بررسی کنید.');
 archivePlayer.src='/api/replay?'+new URLSearchParams({id:d.channel,start,end});
 playerCaption.textContent=archiveForm.elements.channel.selectedOptions[0].textContent+' · '+d.startDate;
 archivePlayer.play().catch(()=>{});
}
function playClip(n){const src='/api/clip?id='+n;if(page===2){archivePlayer.src=src;playerCaption.textContent=state.clips.find(c=>c.id===n).name;archivePlayer.play().catch(()=>{})}else popup('بازپخش کلیپ','<video src="'+src+'" controls autoplay playsinline></video>')}
function clipsPanel(){return panel('خروجی‌های ویدئویی',table(['نام کلیپ','پرونده','وضعیت','عملیات'],state.clips.map(c=>[esc(c.name),esc(state.cases.find(k=>k.id===c.case_id)?.name||'—'),esc(t(c.state)),c.state==='آماده'?action('پخش','playClip',false,c.id)+' <a download="clip-'+c.id+'.mp4" href="/api/clip?id='+c.id+markup('">دانلود MP4</a>'):'—']))||empty('هنوز خروجی ثبت نشده است.'),action('به‌روزرسانی','refresh'))}
function startPoll(){clearTimeout(pollTimer);if(!session.user||!state.clips.some(c=>c.state==='در حال آماده‌سازی'))return;pollTimer=setTimeout(async()=>{state=await api('state');if([2,4].includes(page)){const old=[...contents.querySelectorAll('.pane')].at(-1);old.outerHTML=clipsPanel()}startPoll()},1800)}
function eventPage(){const data=state.events.filter(r=>eventFilter==='all'||(!r.ack)===(eventFilter==='open'));contents.innerHTML=panel('صف رویدادها',table(['زمان ثبت','شرح','پیگیری'],data.map(r=>[timeText(r.at),esc(r.msg),r.ack?t('تأیید شده'):action('تأیید بررسی','ack',false,r.id)]))||empty('رویدادی برای این فیلتر ثبت نشده است.'),'<select data-change="event">'+[['all','همهٔ رویدادها'],['open','در انتظار بررسی'],['done','تأیید شده']].map(o=>option(...o,eventFilter)).join('')+'</select>')}
const timeText=s=>new Date(s.replace(' ','T')+'Z').toLocaleString(language==='en'?'en-GB':'fa-IR');
async function ack(id){if(permitted()){await api('ack',{id});await refresh()}}
function casePage(){contents.innerHTML=panel('پرونده‌های بررسی',table(['عنوان','یادداشت','تاریخ ثبت','کلیپ‌ها'],state.cases.map(c=>[esc(c.name),esc(c.note),timeText(c.at),f(state.clips.filter(k=>k.case_id===c.id).length)]))||empty('برای گردآوری کلیپ‌های یک حادثه، پرونده بسازید.'),action('پروندهٔ جدید','newCase',true))+clipsPanel()}
function newCase(){if(permitted())form('پروندهٔ جدید',input('name','عنوان حادثه')+row('یادداشت بررسی','<textarea name="note"></textarea>'),'ثبت پرونده',d=>api('case',d))}
function devicePage(){
 contents.innerHTML=panel('رکوردرهای ثبت‌شده',table(['نام رکوردر','سایت','IP','پروتکل','عملیات'],state.devices.map(d=>[esc(d.name),esc(d.site),esc(d.ip),d.kind,action('آزمایش اتصال','testDevice',false,d.id)+' '+action('ویرایش','deviceForm',false,d.id)+' '+action('حذف','removeDevice',false,d.id)]))||empty('اولین رکوردر را با IP و اطلاعات ورود اضافه کنید.'),'<div class="btns">'+action('＋ افزودن رکوردر','deviceForm',true)+' '+action('افزودن DVR دستی','manualDvr')+'</div>')+panel('پایش کانال‌ها',table(['کانال','رکوردر','Ping','تصویر','وضعیت'],state.channels.map(c=>[
  action(esc(c.name),'renameChannel',false,c.id),esc(state.devices.find(d=>d.id===c.device)?.name),
  t(pingLabel(c.ping_status)),t(videoLabel(c.video_status)),t(cameraStatus(c))
 ]))||empty('هنوز کانالی ثبت نشده است.'),action('به‌روزرسانی','refresh'))
}
function removeDevice(id){if(!permitted(true))return;const name=state.devices.find(d=>d.id===id).name;form(t('حذف')+' '+esc(name),markup('<p>رکوردر و کانال‌های آن از سامانه حذف می‌شوند.</p>'),'حذف رکوردر',()=>api('remove',{id}))}
function renameChannel(id){if(permitted(true))form('نام کانال',input('name','نام دوربین',state.channels.find(c=>c.id===id).name),'ذخیره',d=>api('rename',{...d,id}))}
const dahuaDvrPaths={
 main:'/cam/realmonitor?channel={n}&subtype=0',
 sub:'/cam/realmonitor?channel={n}&subtype=1',
 archive:'/cam/playback?channel={n}&starttime={start_local}&endtime={end_local}'
};
function deviceForm(id,manualDvr=false){
 if(!permitted(true))return;
 const d=state.devices.find(r=>r.id===id)||{};
 const mode=manualDvr?'RTSP':d.kind;
 const dahua=manualDvr||d.path===dahuaDvrPaths.main;
 const basic='<div class="device-basic">'+input('name','نام رکوردر',d.name)+input('ip','آدرس IP',d.ip)+
  choice('kind','پروتکل اتصال',[['ONVIF','ONVIF'],['RTSP','RTSP']],mode)+
  input('username','نام کاربری دستگاه',d.username)+
  input('password',id?'رمز جدید دستگاه (اختیاری)':'رمز دستگاه','','password',!id)+'</div>';
 const count=Math.max(1,state.channels.filter(c=>c.device===id).length);
 const manual='<div class="fields device-manual" hidden>'+
  choice('template','الگوی اتصال DVR',[['dahua','Dahua DVR/XVR'],['custom','RTSP سفارشی']],dahua?'dahua':'custom')+
  row('تعداد کانال‌ها','<input name="count" type="number" min="1" max="128" step="1" value="'+count+'">')+
  input('path','مسیر تصویر دستی',d.path||(manualDvr?dahuaDvrPaths.main:'/Streaming/Channels/{n}01'),'text',false)+
  input('sub_path','مسیر Sub Stream (اختیاری)',d.sub_path??(manualDvr?dahuaDvrPaths.sub:''),'text',false)+
  markup('<small>برای چند کانال، {n} را جای شمارهٔ کانال در مسیر قرار بده.</small></div>');
 const advanced=markup('<details class="device-advanced"><summary>تنظیمات پیشرفته</summary><div class="fields">')+
  input('site','شرکت / سایت (اختیاری)',d.site,'text',false)+
  choice('scheme','پروتکل مدیریتی',[['http','HTTP'],['https','HTTPS']],d.scheme)+
  input('port','پورت مدیریتی',d.port||80,'number',false)+input('rtsp','پورت RTSP',d.rtsp||554,'number',false)+
  input('archive','الگوی مسیر آرشیو (اختیاری)',d.archive??(manualDvr?dahuaDvrPaths.archive:''),'text',false)+
  markup('<small class="device-archive-help">در مسیر آرشیو از {start} و {end} برای زمان UTC یا {start_local} و {end_local} برای زمان محلی استفاده کن.</small></div></details>');
 form(id?'ویرایش دستگاه':manualDvr?'افزودن DVR دستی':'افزودن دستگاه',basic+manual+advanced,'ذخیرهٔ دستگاه',async data=>{
  const ip=data.ip.trim();
  await api('device',{...data,id,name:data.name.trim()||ip,site:data.site.trim()||'تجهیزات',port:data.port||(data.scheme==='https'?443:80),rtsp:data.rtsp||554,count:data.count||1});
  toast('دستگاه ذخیره شد. برای بررسی اتصال، Test Connection را بزن.');
 });
 const el=modal.querySelector('form');
 el.autocomplete='off';
 el.elements.password.autocomplete='new-password';
 const syncManual=()=>{
  const visible=el.elements.kind.value==='RTSP';
  const fields=el.querySelector('.device-manual');
  fields.hidden=!visible;
  for(const control of fields.querySelectorAll('input,select'))control.disabled=!visible;
  el.elements.path.required=visible;
  el.elements.count.required=visible;
 };
 syncManual();
 el.elements.kind.addEventListener('change',syncManual);
 el.elements.template.addEventListener('change',()=>{
  if(el.elements.template.value!=='dahua')return;
  el.elements.path.value=dahuaDvrPaths.main;
  el.elements.sub_path.value=dahuaDvrPaths.sub;
  el.elements.archive.value=dahuaDvrPaths.archive;
 });
 el.elements.scheme.addEventListener('change',()=>{
  if(['','80','443'].includes(el.elements.port.value))el.elements.port.value=el.elements.scheme.value==='https'?443:80;
 });
 el.elements.ip.focus();
}
async function testDevice(id,b){if(!permitted(true))return;b.disabled=true;b.textContent=t('در حال آزمایش…');try{await api('test',{id});toast('دسترسی به منبع تأیید شد')}finally{await refresh()}}
function accessPage(){if(session.user?.role!=='admin'){contents.innerHTML=panel('دسترسی مدیریت',empty('برای مدیریت حساب‌ها با نقش مدیر وارد شوید.'),action('حساب کاربری','account'));return}
 contents.innerHTML=panel('کاربران و نقش‌ها',table(['کاربر','نقش','عملیات'],state.users.map((u,i)=>[esc(u.name),t(roles[u.role]),u.name===session.user.name?t('حساب فعلی'):action('ویرایش نقش','roleForm',false,i)])),action('＋ کاربر جدید','newUser',true))+panel('مجوزهای نقش‌ها',table(['نقش','دسترسی'],[['مدیر سامانه','مدیریت تجهیزات، کاربران، پایش و عملیات ویدئویی'].map(t),['اپراتور','مشاهده، تأیید هشدار، ثبت پرونده و درخواست خروجی'].map(t),['مشاهده‌گر','مشاهدهٔ تصویر، رویدادها و کلیپ‌های آماده'].map(t)]))+panel('سابقهٔ عملیات',table(['زمان','کاربر','عملیات'],state.audit.map(r=>[timeText(r.at),esc(r.actor),esc(r.msg)])))}
function newUser(){form('کاربر جدید',input('name','نام کاربری')+input('password','رمز اولیه (حداقل ۱۲ کاراکتر)','','password')+choice('role','نقش',Object.entries(roles),'viewer'),'ساخت کاربر',d=>api('user',d))}
function roleForm(i){const u=state.users[i];form(t('نقش')+' '+esc(u.name),choice('role','سطح دسترسی',Object.entries(roles),u.role),'ذخیرهٔ نقش',d=>api('role',{...d,name:u.name}))}
async function logsPage(){
 const target=contents;
 if(session.user?.role!=='admin'){target.innerHTML=panel('لاگ‌های سرور',empty('این بخش برای مدیر سامانه در دسترس است.'),action('حساب کاربری','account'));return}
 const filter=target.querySelector('#logLevel')?.value||'all';
 const data=await api('logs');
 if(!target.isConnected)return;
 const entries=data.entries.filter(line=>filter==='all'||line.includes(' ['+filter+'] '));
 target.innerHTML=panel('لاگ‌های سرور','<pre class="serverlog" dir="ltr">'+esc(entries.join('\n')||'—')+'</pre>',markup('<div class="btns"><select id="logLevel" aria-label="سطح لاگ" data-change="logs">')+[['all','همهٔ سطح‌ها'],['INFO','اطلاع'],['WARNING','هشدار'],['ERROR','خطا']].map(o=>option(...o,filter)).join('')+'</select>'+action('به‌روزرسانی','logsPage')+'</div>');
}
const logNav=document.createElement('div');
logNav.className='navitem';
logNav.innerHTML=markup('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h6"/></svg>لاگ‌ها');
const navigation=document.querySelector('.navigation');
navigation.querySelector('.navitem:last-child').before(logNav);
const navItems=[...navigation.querySelectorAll('.navitem')];
navItems[4].after(navItems[3]);
navItems[8].remove();
window.addEventListener('hashchange',render);
window.addEventListener('unhandledrejection',e=>{toast(e.reason?.message||'عملیات انجام نشد');e.preventDefault()});
(async()=>{
 session=await api('session');
 if(!session.user){location.replace('/');return}
 try{
  const saved=JSON.parse(localStorage.getItem(layoutKey()));
  const savedPages=Array.isArray(saved?.wallPages)?saved.wallPages.map(restoreWallLayout).filter(Boolean):[];
  if(savedPages.length>1){
   wallPages=savedPages;
   wallPageIndex=Number.isInteger(saved.wallPageIndex)&&wallPages[saved.wallPageIndex]?saved.wallPageIndex:0;
   applyWallLayout(wallPages[wallPageIndex]);
  }else{
   const view=restoreWallLayout(saved);
   if(view)applyWallLayout(view);
  }
 }catch{}
 await refresh();
 startPoll();
})();



setInterval(async()=>{
 if(document.hidden||!session.user||modal.open||motion||drag)return;
 if(page!==3&&page!==0)return;
 const prev=state.channels;
 const next=await api('state');
 if(!session.user)return;
 state=next;
 if(page===3){eventPage();return}
 if(page!==0)return;
 if(prev.length!==state.channels.length||prev.some((c,i)=>c.id!==state.channels[i].id||c.name!==state.channels[i].name)){mapData();return}
 for(let i=0;i<cams.length;i++){
  const channel=state.channels[i];
  cams[i][2]=cameraStatus(channel);
  cams[i][4]=channel.ping_status;
  cams[i][5]=channel.camera_mac;
  cams[i][6]=channel.video_status;
  for(const [kind,value] of [['ping',t(pingLabel(channel.ping_status))],['video',t(videoLabel(channel.video_status))],['mac',channel.camera_mac||'—']]){
   const cell=document.querySelector('[data-camera-'+kind+'="'+channel.id+'"]');
   if(cell)cell.textContent=value;
  }
 }
 const counts=[cams.length,...['سالم','هشدار','قطع'].map(status=>cams.filter(c=>c[2]===status).length)];
 document.querySelectorAll('.summary b').forEach((el,i)=>el.textContent=f(counts[i]));
 if(active!==null){nodes.forEach((n,i)=>{if(n.camera!==undefined)labels[i].dataset.status=cams[n.camera][2]});select(selected)}
 needsDraw=true;
},5000);
