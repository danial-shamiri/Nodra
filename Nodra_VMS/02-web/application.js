'use strict';
const pages=['داشبورد','نمای زنده','بازپخش','رویدادها و هشدارها','پرونده‌ها و خروجی‌ها','دستگاه‌ها و کانال‌ها','مدیریت و دسترسی‌ها','لاگ‌ها','حساب من'];
const routes=['dashboard','live','playback','events','cases','devices','access','logs','account'];
const roles={admin:'مدیر سامانه',operator:'اپراتور',viewer:'مشاهده‌گر'};
const blank=()=>({devices:[],channels:[],events:[],cases:[],clips:[],users:[],audit:[],prtg:''});
let state=blank(),session={},page=0,layout=4,mediaIds=[],eventFilter='all',pollTimer,noticeTimer;
const $=s=>document.querySelector(s),esc=safe;
const action=(text,name,primary=false,value=null)=>
 '<button type="button" class="'+(primary?'primary':'secondary')+'" data-action="'+name+'"'+
 (value===null?'':' data-value="'+Number(value)+'"')+'>'+text+'</button>';

const buttonActions = new Map(Object.entries({
 closeModal:()=>modal.close(), account:()=>pickPage(8), logout:()=>logout(),
 changeLayout:n=>changeLayout(n), customLayout:()=>customLayout(), saveLayout:()=>saveLayout(),
 playClip:id=>playClip(id), previewRange:()=>previewRange(), refresh:()=>refresh(), ack:id=>ack(id),
 newCase:()=>newCase(), testDevice:(id,button)=>testDevice(id,button),
 deviceForm:id=>deviceForm(id??undefined), removeDevice:id=>removeDevice(id),
 renameChannel:id=>renameChannel(id), sensorForm:id=>sensorForm(id), prtgForm:()=>prtgForm(),
 pollPrtg:(_,button)=>pollPrtg(button), roleForm:index=>roleForm(index),
 newUser:()=>newUser(), logsPage:()=>logsPage()
}));
document.addEventListener('click',event=>{
 const button=event.target.closest('button[data-action]');
 const handler=button&&buttonActions.get(button.dataset.action);
 if(handler)handler(button.hasAttribute('data-value')?Number(button.dataset.value):null,button);
});
document.addEventListener('change',event=>{
 const select=event.target;
 switch(select.dataset.change){
  case 'tile':setTile(Number(select.dataset.tileIndex),select);break;
  case 'event':eventFilter=select.value;eventPage();break;
  case 'logs':logsPage();break;
 }
});
document.addEventListener('error',event=>{
 const image=event.target;
 if(image instanceof HTMLImageElement && image.hasAttribute('data-live-image')){
  image.replaceWith(document.createTextNode('تصویر در دسترس نیست. اتصال رکوردر را تست کنید.'));
 }
},true);
const option=(v,label,sel)=>'<option value="'+esc(v)+'" '+(String(sel)===String(v)?'selected':'')+'>'+esc(label)+'</option>';
const row=(label,content)=>'<label>'+label+content+'</label>';
const input=(name,label,value='',type='text',req=true)=>row(label,'<input name="'+name+'" type="'+type+'" '+(type==='datetime-local'?'step="1"':'')+' value="'+esc(value)+'" '+(req?'required':'')+'>');
const choice=(name,label,opts,value)=>row(label,'<select name="'+name+'">'+opts.map(([k,v])=>option(k,v,value)).join('')+'</select>');
const empty=t=>'<p class="empty">'+esc(t)+'</p>';
const table=(heads,lines)=>lines.length?'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+lines.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'';
const panel=(title,body,tools='')=>'<section class="pane"><div class="panehead"><h2>'+title+'</h2>'+tools+'</div>'+body+'</section>';
function toast(text){notice.hidden=false;notice.textContent=text;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.hidden=true,5500)}
async function api(path,data){const res=await fetch('/api/'+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(res.status===401){session={};location.replace('/');throw Error('لطفاً دوباره وارد شوید.')}const result=await res.json();if(!res.ok)throw Error(result.error||'عملیات انجام نشد');return result}
function popup(title,body){if(modal.open)modal.close();modal.innerHTML='<div class="panehead"><h2>'+title+'</h2>'+action('×','closeModal')+'</div>'+body;modal.showModal()}
function form(title,fields,submit,handler){popup(title,'<form><div class="fields">'+fields+'</div><p class="feedback" role="alert"></p><button class="primary">'+submit+'</button></form>');const el=modal.querySelector('form');el.onsubmit=async e=>{e.preventDefault();const button=el.querySelector('button');button.disabled=true;el.querySelector('.feedback').textContent='در حال انجام…';try{await handler(Object.fromEntries(new FormData(el)));modal.close();await refresh()}catch(e){el.querySelector('.feedback').textContent=e.message}finally{button.disabled=false}}}
function layoutKey(){return 'nodra-layout:'+session.user.name}
async function logout(){await api('logout',{});location.replace('/')}
function permitted(admin=false){
 if(!session.user){location.replace('/');return false}
 if(admin?session.user.role!=='admin':session.user.role==='viewer'){toast('این عملیات برای نقش شما فعال نیست');return false}
 return true;
}
async function refresh(){state=await api('state');render()}
function accountPage(){
 contents.innerHTML=panel('حساب کاربری',table(['نام کاربری','نقش'],[[esc(session.user.name),roles[session.user.role]]]),action('خروج','logout'));
}
function mapData(){
 mapTitle.textContent='نقشهٔ شرکت‌ها';active=null;motion=null;center=null;zoom=0;pan.x=pan.y=0;back.hidden=true;scatterCache=null;
 cams.splice(0);companies.splice(0);
 const devices=new Map(state.devices.map(device=>[device.id,device]));
 const sites=new Map();
 for(const channel of state.channels){
  const device=devices.get(channel.device);
  if(!device)continue;
  let site=sites.get(device.site);
  if(!site){
   const index=sites.size;
   site={name:device.site,x:(index%3-1)*.65,z:.25+Math.floor(index/3)*.33+(index%2)*.28,channels:[]};
   sites.set(device.site,site);
   companies.push(site);
  }
  site.channels.push(cams.length);
  cams.push([device.name,channel.name,channel.status||'نامشخص']);
 }
 const inventory=document.getElementById('camera-addresses');
 inventory.innerHTML=session.user.role==='admin'&&cams.length?panel('نشانی دوربین‌ها',table(['سایت','رکوردر','دوربین','IP دوربین'],state.channels.map(channel=>{
  const device=devices.get(channel.device);
  return [esc(device?.site),esc(device?.name),esc(channel.name),channel.camera_ip?'<bdi dir="ltr">'+esc(channel.camera_ip)+'</bdi>':'گزارش نشده'];
 }))):'';
 const stats=[cams.length,...['سالم','هشدار','قطع'].map(status=>cams.filter(c=>c[2]===status).length)];
 document.querySelectorAll('.summary b').forEach((el,i)=>el.textContent=f(stats[i]));showNodes();resize();
 dashboard.querySelector('.foot .mono').textContent='PRTG / '+f(cams.filter(c=>c[2]==='نامشخص').length)+' نامشخص';
 if(!cams.length)details.textContent=session.user.role==='admin'?'برای نمایش دوربین‌ها، از تب دستگاه‌ها یک رکوردر اضافه کنید.':'هنوز دوربینی برای نمایش ثبت نشده است.';
}
function pickPage(i){location.hash=routes[i];if(page===i)render()}
function render(){
 if(!session.user)return;
 const admin=session.user.role==='admin';
 const requested=Math.max(0,routes.indexOf(location.hash.slice(1)));
 page=!admin&&[5,6,7].includes(requested)?0:requested;
 dashboard.hidden=page!==0;workspace.hidden=!page;
 $('#adminNav').hidden=!admin;
 document.querySelectorAll('.navitem').forEach((el,i)=>{el.hidden=!admin&&[5,6,7].includes(i);el.classList.toggle('current',i===page);el.onclick=()=>pickPage(i);el.tabIndex=0;el.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();pickPage(i)}}});
 document.querySelector('header').innerHTML='<span class="crumb">فضای کاری نودرا　 /　 '+pages[page]+'</span><div class="btns">'+action(esc(session.user.name),'account')+'</div>';
 document.querySelector('.profile').textContent=roles[session.user.role];
 workspace.replaceChildren();if(!page){mapData();return}
 const subtitles=['','پایش هم‌زمان تصویر کانال‌ها','انتخاب دوربین و بازهٔ زمانی روی رکوردر','پیگیری خطاهای اتصال و هشدارهای حسگر','نگهداری یادداشت‌ها و کلیپ‌های بررسی حادثه','ثبت رکوردر، کشف کانال‌ها و نگاشت حسگر','مدیریت حساب‌ها، نقش‌ها و سابقهٔ عملیات','بررسی رخدادها و خطاهای سرویس',''];
 workspace.innerHTML='<div class="intro"><h1>'+pages[page]+'</h1><p class="mut">'+subtitles[page]+'</p></div><div id="contents"></div>';
 [null,livePage,playPage,eventPage,casePage,devicePage,accessPage,logsPage,accountPage][page]();
}
function channels(){return state.channels.map(c=>[c.id,state.devices.find(d=>d.id===c.device)?.site+' / '+c.name])}
const presets=[1,4,9,16,25];
const validLayout=n=>Number.isInteger(n)&&n>=1&&n<=25;
function renderTile(i){
 const opts=channels(),v=mediaIds[i]??'';
 return '<article class="tile"><select aria-label="کانال تصویر '+f(i+1)+'" data-change="tile" data-tile-index="'+i+'">'+option('','انتخاب کانال',v)+opts.map(o=>option(...o,v)).join('')+'</select>'+(v&&opts.some(o=>String(o[0])===String(v))?'<img alt="در انتظار تصویر رکوردر" src="/api/live?id='+Number(v)+'" data-live-image>':'<div class="idle">انتخاب دوربین</div>')+'</article>'
}
function setTile(i,select){
 mediaIds[i]=select.value;
 const tile=select.closest('article');
 tile.querySelector('img')?.removeAttribute('src');
 tile.outerHTML=renderTile(i);
}
function livePage(){
 if(!state.channels.length){contents.innerHTML=panel('دیوار تصویر',empty('هنوز کانالی ثبت نشده است.'));return}
 const tools='<div class="btns">'+presets.map(n=>action(f(n)+' تصویر','changeLayout',layout===n,n)).join('')+action('سفارشی','customLayout',!presets.includes(layout))+'</div>';
 const tiles=Array.from({length:layout},(_,i)=>renderTile(i)).join('');
 contents.innerHTML=panel('دیوار تصویر','<div class="wall size'+layout+'" style="--columns:'+Math.ceil(Math.sqrt(layout))+'">'+tiles+'</div>',tools)+action('ذخیرهٔ چیدمان روی این مرورگر','saveLayout')
}
function changeLayout(n){if(validLayout(n)){layout=n;livePage()}}
function customLayout(){
 popup('چیدمان سفارشی','<form>'+row('تعداد تصویر (۱ تا ۲۵)','<input type="number" name="count" min="1" max="25" step="1" required value="'+layout+'">')+'<p><button class="primary">اعمال چیدمان</button></p></form>');
 modal.querySelector('form').onsubmit=e=>{e.preventDefault();changeLayout(Number(e.currentTarget.elements.count.value));modal.close()}
}
function saveLayout(){localStorage.setItem(layoutKey(),JSON.stringify({layout,mediaIds}));toast('چیدمان ذخیره شد')}
const persianDate=new Intl.DateTimeFormat('en-u-ca-persian-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
function persianParts(date){
 const parts=Object.fromEntries(persianDate.formatToParts(date).map(p=>[p.type,p.value]));
 return [Number(parts.year),Number(parts.month),Number(parts.day)];
}
const pad=n=>String(n).padStart(2,'0');
function rangeField(name,label,ms){
 const d=new Date(ms), localDay=Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
 const [y,m,day]=persianParts(localDay);
 return '<fieldset class="rangefield"><legend>'+label+'</legend>'+input(name+'Date','تاریخ شمسی',f(y+'/'+pad(m)+'/'+pad(day)))+row('ساعت محلی','<input dir="ltr" type="time" step="1" required name="'+name+'Time" value="'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')+'">')+'</fieldset>';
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
function archiveRange(){
 const d=Object.fromEntries(new FormData(archiveForm));
 const start=parsePersian(d.startDate,d.startTime),end=parsePersian(d.endDate,d.endTime);
 if(end<=start||end-start>1800)throw Error('بازه باید بین یک ثانیه و ۳۰ دقیقه باشد.');
 return {channel:d.channel,name:d.name,case_id:d.case_id,start,end,startDate:d.startDate};
}
function playPage(){
 if(!state.channels.length){contents.innerHTML=panel('بازپخش',empty('هنوز کانالی برای بازپخش ثبت نشده است.'))+clipsPanel();return}
 const now=Date.now();contents.innerHTML=panel('انتخاب ضبط','<form id="archiveForm"><div class="fields">'+choice('channel','دوربین',channels())+rangeField('start','شروع بازه',now-60000)+rangeField('end','پایان بازه',now-30000)+input('name','نام کلیپ','بازبینی دوربین')+choice('case_id','پرونده',[[0,'بدون پرونده'],...state.cases.map(c=>[c.id,c.name])])+'</div><p class="mut">زمان محلی سیستم · حداکثر ۳۰ دقیقه برای هر کلیپ</p><button type="button" class="primary" data-action="previewRange">پخش بازهٔ انتخابی</button> <button class="secondary">خروجی MP4 از بازه</button></form>')+panel('پخش آرشیو','<video id="archivePlayer" controls playsinline></video><p class="mut" id="playerCaption">یک دوربین و بازهٔ زمانی انتخاب کنید.</p>')+clipsPanel();
 archiveForm.onsubmit=async e=>{e.preventDefault();if(!permitted())return;await api('export',archiveRange());toast('درخواست ثبت شد. کلیپ در فهرست خروجی‌ها ظاهر می‌شود.');await refresh();startPoll()}
}
function previewRange(){
 if(!archiveForm.reportValidity())return;
 let d;try{d=archiveRange()}catch(e){toast(e.message);return}
 const {start,end}=d;
 archivePlayer.onerror=()=>toast('بازپخش شروع نشد؛ وجود ضبط، مسیر آرشیو و کدک ویدئو را بررسی کنید.');
 archivePlayer.src='/api/replay?'+new URLSearchParams({id:d.channel,start,end});
 playerCaption.textContent=archiveForm.elements.channel.selectedOptions[0].textContent+' · '+d.startDate;
 archivePlayer.play().catch(()=>{});
}
function playClip(n){const src='/api/clip?id='+n;if(page===2){archivePlayer.src=src;playerCaption.textContent=state.clips.find(c=>c.id===n).name;archivePlayer.play().catch(()=>{})}else popup('بازپخش کلیپ','<video src="'+src+'" controls autoplay playsinline></video>')}
function clipsPanel(){return panel('خروجی‌های ویدئویی',table(['نام کلیپ','پرونده','وضعیت','عملیات'],state.clips.map(c=>[esc(c.name),esc(state.cases.find(k=>k.id===c.case_id)?.name||'—'),esc(c.state),c.state==='آماده'?action('پخش','playClip',false,c.id)+' <a download="clip-'+c.id+'.mp4" href="/api/clip?id='+c.id+'">دانلود MP4</a>':'—']))||empty('هنوز خروجی ثبت نشده است.'),action('به‌روزرسانی','refresh'))}
function startPoll(){clearTimeout(pollTimer);if(!session.user||!state.clips.some(c=>c.state==='در حال آماده‌سازی'))return;pollTimer=setTimeout(async()=>{state=await api('state');if([2,4].includes(page)){const old=[...contents.querySelectorAll('.pane')].at(-1);old.outerHTML=clipsPanel()}startPoll()},1800)}
function eventPage(){const data=state.events.filter(r=>eventFilter==='all'||(!r.ack)===(eventFilter==='open'));contents.innerHTML=panel('صف رویدادها',table(['زمان ثبت','شرح','پیگیری'],data.map(r=>[timeText(r.at),esc(r.msg),r.ack?'تأیید شده':action('تأیید بررسی','ack',false,r.id)]))||empty('رویدادی برای این فیلتر ثبت نشده است.'),'<select data-change="event">'+[['all','همهٔ رویدادها'],['open','در انتظار بررسی'],['done','تأیید شده']].map(o=>option(...o,eventFilter)).join('')+'</select>')}
const timeText=s=>new Date(s.replace(' ','T')+'Z').toLocaleString('fa-IR');
async function ack(id){if(permitted()){await api('ack',{id});await refresh()}}
function casePage(){contents.innerHTML=panel('پرونده‌های بررسی',table(['عنوان','یادداشت','تاریخ ثبت','کلیپ‌ها'],state.cases.map(c=>[esc(c.name),esc(c.note),timeText(c.at),f(state.clips.filter(k=>k.case_id===c.id).length)]))||empty('برای گردآوری کلیپ‌های یک حادثه، پرونده بسازید.'),action('پروندهٔ جدید','newCase',true))+clipsPanel()}
function newCase(){if(permitted())form('پروندهٔ جدید',input('name','عنوان حادثه')+row('یادداشت بررسی','<textarea name="note"></textarea>'),'ثبت پرونده',d=>api('case',d))}
function devicePage(){
 contents.lang="en";contents.dir="ltr";
 contents.innerHTML=panel('Registered Recorders',table(['Recorder Name','Site','IP','Protocol','Actions'],state.devices.map(d=>[esc(d.name),esc(d.site),esc(d.ip),d.kind,action('Test Connection','testDevice',false,d.id)+' '+action('Edit','deviceForm',false,d.id)+' '+action('Remove','removeDevice',false,d.id)]))||empty('Add your first recorder using its IP address and credentials.'),action('＋ Add Recorder','deviceForm',true))+panel('Channels and Monitoring Sensors',table(['Channel','Recorder','PRTG Sensor','Latest Status','Last Checked'],state.channels.map(c=>[action(esc(c.name),'renameChannel',false,c.id),esc(state.devices.find(d=>d.id===c.device)?.name),action(c.sensor?String(c.sensor):'Assign Sensor','sensorForm',false,c.id),({سالم:'Healthy',هشدار:'Warning',قطع:'Down'}[c.status]||'Unknown'),c.checked?new Date(c.checked.replace(' ','T')+'Z').toLocaleString('en-GB'):'—']))||empty('ONVIF channels appear here after a successful connection test.'),action('Configure PRTG','prtgForm')+' '+action('Refresh Status','pollPrtg'))
}
function removeDevice(id){if(!permitted(true))return;const name=state.devices.find(d=>d.id===id).name;form('حذف '+esc(name),'<p>رکوردر و کانال‌های آن از سامانه حذف می‌شوند.</p>','حذف رکوردر',()=>api('remove',{id}))}
function renameChannel(id){if(permitted(true))form('نام کانال',input('name','نام دوربین',state.channels.find(c=>c.id===id).name),'ذخیره',d=>api('rename',{...d,id}))}
function deviceForm(id){
 if(!permitted(true))return;
 const d=state.devices.find(r=>r.id===id)||{};
 const basic='<div class="device-basic">'+input('ip','آدرس IP',d.ip)+input('username','نام کاربری دستگاه',d.username)+input('password',id?'رمز جدید دستگاه (اختیاری)':'رمز دستگاه','','password',!id)+'</div>';
 const advanced='<details class="device-advanced"><summary>تنظیمات پیشرفته</summary><div class="fields">'+
  input('name','نام دستگاه (اختیاری)',d.name,'text',false)+input('site','شرکت / سایت (اختیاری)',d.site,'text',false)+
  choice('kind','روش اتصال',[['ONVIF','کشف خودکار ONVIF Media'],['RTSP','RTSP با مسیر دستی']],d.kind)+
  choice('scheme','پروتکل مدیریتی',[['http','HTTP'],['https','HTTPS']],d.scheme)+
  input('port','پورت مدیریتی',d.port||80,'number',false)+input('rtsp','پورت RTSP',d.rtsp||554,'number',false)+
  '<div class="device-manual" hidden>'+input('path','مسیر تصویر دستی',d.path||'/Streaming/Channels/{n}01','text',false)+
  input('sub_path','مسیر Sub Stream (اختیاری)',d.sub_path,'text',false)+
  input('count','تعداد کانال‌ها',Math.max(1,state.channels.filter(c=>c.device===id).length),'number',false)+
  '<small>برای چند کانال، {n} را جای شمارهٔ کانال در مسیر قرار بده.</small></div>'+
  input('archive','الگوی مسیر آرشیو (اختیاری)',d.archive,'text',false)+
  '<small class="device-archive-help">در مسیر آرشیو از {start} و {end} برای زمان UTC یا {start_local} و {end_local} برای زمان محلی استفاده کن.</small></div></details>';
 form(id?'ویرایش دستگاه':'افزودن دستگاه',basic+advanced,'ذخیرهٔ دستگاه',async data=>{
  const ip=data.ip.trim();
  await api('device',{...data,id,name:data.name.trim()||ip,site:data.site.trim()||'تجهیزات',port:data.port||(data.scheme==='https'?443:80),rtsp:data.rtsp||554,count:data.count||1});
  toast('دستگاه ذخیره شد. برای بررسی اتصال، Test Connection را بزن.');
 });
 const el=modal.querySelector('form');
 el.autocomplete='off';
 el.elements.password.autocomplete='new-password';
 const syncManual=()=>el.querySelector('.device-manual').hidden=el.elements.kind.value!=='RTSP';
 syncManual();
 el.elements.kind.addEventListener('change',syncManual);
 el.elements.scheme.addEventListener('change',()=>{
  if(['','80','443'].includes(el.elements.port.value))el.elements.port.value=el.elements.scheme.value==='https'?443:80;
 });
 el.elements.ip.focus();
}
async function testDevice(id,b){if(!permitted(true))return;b.disabled=true;b.textContent='Testing…';try{await api('test',{id});toast('دسترسی به منبع تأیید شد')}finally{await refresh()}}
function prtgForm(){if(permitted(true))form('اتصال به PRTG',input('base','نشانی HTTPS سرور',state.prtg,'url')+input('token','توکن API','','password'),'ذخیرهٔ اتصال',d=>api('prtg',d))}
function sensorForm(channel){if(permitted(true))form('نگاشت حسگر',input('sensor','شناسهٔ عددی حسگر','','number'),'ذخیره',d=>api('sensor',{...d,channel}))}
async function pollPrtg(b){if(!permitted(true))return;b.disabled=true;try{await api('poll',{});await refresh();toast('وضعیت حسگرها دریافت شد')}finally{b.disabled=false}}
function accessPage(){if(session.user?.role!=='admin'){contents.innerHTML=panel('دسترسی مدیریت',empty('برای مدیریت حساب‌ها با نقش مدیر وارد شوید.'),action('حساب کاربری','account'));return}
 contents.innerHTML=panel('کاربران و نقش‌ها',table(['کاربر','نقش','عملیات'],state.users.map((u,i)=>[esc(u.name),roles[u.role],u.name===session.user.name?'حساب فعلی':action('ویرایش نقش','roleForm',false,i)])),action('＋ کاربر جدید','newUser',true))+panel('مجوزهای نقش‌ها',table(['نقش','دسترسی'],[['مدیر سامانه','مدیریت تجهیزات، کاربران، پایش و عملیات ویدئویی'],['اپراتور','مشاهده، تأیید هشدار، ثبت پرونده و درخواست خروجی'],['مشاهده‌گر','مشاهدهٔ تصویر، رویدادها و کلیپ‌های آماده']]))+panel('سابقهٔ عملیات',table(['زمان','کاربر','عملیات'],state.audit.map(r=>[timeText(r.at),esc(r.actor),esc(r.msg)])))}
function newUser(){form('کاربر جدید',input('name','نام کاربری')+input('password','رمز اولیه (حداقل ۱۲ کاراکتر)','','password')+choice('role','نقش',Object.entries(roles),'viewer'),'ساخت کاربر',d=>api('user',d))}
function roleForm(i){const u=state.users[i];form('نقش '+esc(u.name),choice('role','سطح دسترسی',Object.entries(roles),u.role),'ذخیرهٔ نقش',d=>api('role',{...d,name:u.name}))}
async function logsPage(){
 const target=contents;
 if(session.user?.role!=='admin'){target.innerHTML=panel('لاگ‌های سرور',empty('این بخش برای مدیر سامانه در دسترس است.'),action('حساب کاربری','account'));return}
 const filter=target.querySelector('#logLevel')?.value||'all';
 const data=await api('logs');
 if(!target.isConnected)return;
 const entries=data.entries.filter(line=>filter==='all'||line.includes(' ['+filter+'] '));
 target.innerHTML=panel('لاگ‌های سرور','<pre class="serverlog" dir="ltr">'+esc(entries.join('\n')||'—')+'</pre>','<div class="btns"><select id="logLevel" aria-label="سطح لاگ" data-change="logs">'+[['all','همهٔ سطح‌ها'],['INFO','اطلاع'],['WARNING','هشدار'],['ERROR','خطا']].map(o=>option(...o,filter)).join('')+'</select>'+action('به‌روزرسانی','logsPage')+'</div>');
}
const logNav=document.createElement('div');
logNav.className='navitem';
logNav.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h6"/></svg>لاگ‌ها';
document.querySelector('.profile').previousElementSibling.before(logNav);
window.addEventListener('hashchange',render);
window.addEventListener('unhandledrejection',e=>{toast(e.reason?.message||'عملیات انجام نشد');e.preventDefault()});
(async()=>{
 session=await api('session');
 if(!session.user){location.replace('/');return}
 try{
  const saved=JSON.parse(localStorage.getItem(layoutKey()));
  if(saved&&validLayout(saved.layout)&&Array.isArray(saved.mediaIds)){layout=saved.layout;mediaIds=saved.mediaIds}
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
 for(let i=0;i<cams.length;i++)cams[i][2]=state.channels[i].status||'نامشخص';
 const counts=[cams.length,...['سالم','هشدار','قطع'].map(status=>cams.filter(c=>c[2]===status).length)];
 document.querySelectorAll('.summary b').forEach((el,i)=>el.textContent=f(counts[i]));
 dashboard.querySelector('.foot .mono').textContent='PRTG / '+f(cams.filter(c=>c[2]==='نامشخص').length)+' نامشخص';
 if(active!==null){nodes.forEach((n,i)=>{if(n.camera!==undefined)labels[i].dataset.status=cams[n.camera][2]});select(selected)}
 needsDraw=true;
},60000);
