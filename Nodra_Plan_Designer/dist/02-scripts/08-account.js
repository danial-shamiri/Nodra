import {installAccountMenus} from './09-account-menus.js';

async function api(route,body){
 const response=await fetch('/api/'+route,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Nodra':'1'},body:JSON.stringify(body)}:{})});
 const value=await response.json();
 if(!response.ok)throw Object.assign(new Error(value.error),{status:response.status});
 return value;
}
function node(tag,text,cls){
 const element=document.createElement(tag);
 if(text!=null)element.textContent=text;
 if(cls)element.className=cls;
 return element;
}
function button(label,action){
 const control=node('button',label);
 control.type='button';
 control.onclick=async()=>{
  control.disabled=true;
  try{await action()}catch(error){alert(error.message)}finally{control.disabled=false}
 };
 return control;
}
function field(form,label,key,value='',type='text',required=false){
 const wrapper=node('label',label),input=node('input');
 input.name=key;
 input.type=type;
 input.required=required;
 if(type==='checkbox')input.checked=!!value;
 else input.value=value??'';
 if(type==='number')input.step='any';
 if(type==='password')input.autocomplete='new-password';
 wrapper.append(input);
 form.append(wrapper);
 return input;
}
function select(form,label,list,initial,placeholder){
 const wrapper=node('label',label),input=node('select');
 if(placeholder)input.append(new Option(placeholder,''));
 for(const row of list)input.append(new Option(row.name,row.id));
 if(initial!=null)input.value=initial;
 wrapper.append(input);
 form.append(wrapper);
 return input;
}
function submit(form,label,action){
 const submitter=node('button',label,'primary'),notice=node('span','','notice');
 submitter.type='submit';
 notice.role='status';
 form.append(submitter,notice);
 form.onsubmit=async event=>{
  event.preventDefault();
  submitter.disabled=true;
  notice.textContent='در حال ثبت…';
  try{await action(Object.fromEntries(new FormData(form)));notice.textContent='ذخیره شد.'}
  catch(error){notice.textContent=error.message}
  finally{submitter.disabled=false}
 };
}
async function start(){
 const session=await api('session');
 document.body.inert=false;
 if(!session.user){
  document.body.replaceChildren();
  const shell=node('main',null,'entry'),form=node('form',null,'portal');
  const logo=node('img');
  logo.src='/03-images/nodra-plan-designer-logo.png';
  logo.alt='Nodra Plan Designer';
  form.append(logo,node('h1','ورود به پلن دیزاینر'),node('p','برای دسترسی به پلان‌ها وارد شوید.'));
  field(form,'نام کاربری','username','','text',true).autocomplete='username';
  const pass=field(form,'رمز عبور','password','','password',true);
  pass.autocomplete='current-password';
  submit(form,'ورود',async values=>{
   const result=await api('login',values);
   if(result.changeRequired){
    form.replaceChildren(logo,node('h1','تغییر رمز اولیه'),node('p','برای ورود، رمز جدیدی با حداقل ۸ نویسه انتخاب کنید.'));
    const next=field(form,'رمز جدید','newPassword','','password',true);
    next.minLength=8;
    next.maxLength=256;
    field(form,'تکرار رمز جدید','repeat','','password',true);
    submit(form,'ذخیره و ورود',async change=>{
     if(change.newPassword!==change.repeat)throw Error('تکرار رمز یکسان نیست.');
     await api('login',{...values,newPassword:change.newPassword});
     location.reload();
    });
    form.append(button('بازگشت به ورود',()=>location.reload()));
    next.focus();
    return;
   }
   location.reload();
  });
  shell.append(form);
  document.body.append(shell);
  return false;
 }
 const header=document.querySelector('header');
 const actions=node('div',null,'accountActions');
 const logout=button('خروج',async()=>{
  if(window.unsaved&&!confirm('تغییرات ذخیره‌نشده باقی مانده است. خارج می‌شوید؟'))return;
  await api('logout',{});
  window.unsaved=false;
  location.reload();
 });
 if(session.admin||session.audit||session.cameraAccess)actions.append(button('مدیریت',()=>manage(session)));
 if(actions.childElementCount)header.querySelector('.grow').after(actions);
 window.preference=values=>api('preferences',values).catch(error=>alert(error.message));
 if(session.prefs.language==='en')document.querySelector('#language').click();
 document.body.classList.toggle('light',session.prefs.theme==='light');
 installAccountMenus(header,session,{api,node,button,field,select,submit,logout});
 if(!session.plans.length){
  const main=document.querySelector('main');
  main.replaceChildren(node('p','پلانی برای نمایش در دسترس نیست.'));
  if(session.create)main.append(button('ساخت اولین پلان',async()=>{
   const title=prompt('نام پلان');
   if(!title)return;
   await api('plans',{changes:[{key:crypto.randomUUID(),version:0,document:{name:title,walls:[],items:[]}}]});
   location.reload();
  }));
  return false;
 }
 window.nodra=session;
 return true;
}
const permNames={'plan.view':'مشاهده پلان','plan.export':'دانلود پلان','plan.edit':'ویرایش پلان','plan.create':'ایجاد و انتقال پلان','plan.delete':'حذف پلان','users.manage':'مدیریت کاربران','camera.manage':'تنظیم دوربین','snapshot.view':'مشاهده تصویر','audit.view':'مشاهده رویدادها'};
async function manage(session){
 const dialog=node('dialog',null,'portal'),tabs=node('nav'),panel=node('section');
 dialog.dir='rtl';
 dialog.setAttribute('data-user-content','');
 dialog.onclose=()=>dialog.remove();
 const head=node('div',null,'portalHead');
 const close=button('×',()=>dialog.close());
 close.className='square iconDanger';
 close.setAttribute('aria-label','بستن');
 close.title='بستن';
 head.append(node('h2','مدیریت'),close);
 dialog.append(head,tabs,panel);
 document.body.append(dialog);
 dialog.showModal();
 async function open(key){
  panel.replaceChildren(node('p','در حال دریافت…'));
  for(const control of tabs.children)control.classList.toggle('active',control.textContent===key);
  try{
   if(key==='دوربین‌ها')return await cameraPanel(panel);
   if(key==='رویدادها'){
    const rows=await api('audit');
    panel.replaceChildren(...rows.map(row=>node('p',`${new Date(row.created_at).toLocaleString('fa-IR')} · ${row.username??'سیستم'} · ${row.action} · ${row.subject??''}`)));
    return;
   }
   const data=await api('directory');
   panel.replaceChildren();
   const save=async values=>{await api('directory',values);await open(key)};
   directoryPanel(key,panel,data,save);
  }catch(error){panel.replaceChildren(node('p',error.message))}
 }
 const pages=session.admin?['کاربران','گروه‌ها','نقش‌ها','دسترسی‌ها','نشست‌ها']:[];
 if(session.cameraAccess)pages.push('دوربین‌ها');
 if(session.audit)pages.push('رویدادها');
 for(const key of pages)tabs.append(button(key,()=>open(key)));
 await open(pages[0]);
}
function directoryPanel(key,panel,data,save){
 const users=data.users.map(user=>({...user,name:user.username+(user.enabled?'':' (غیرفعال)')}));
 const line=(label,action,title='حذف')=>{
  const row=node('div',null,'record');
  row.append(node('span',label),button(title,action));
  panel.append(row);
 };
 const form=node('form');
 panel.append(form);
 if(key==='نشست‌ها'){
  for(const session of data.sessions)line(`${session.username} · ${new Date(session.created_at_time).toLocaleString('fa-IR')}`,()=>save({kind:'revoke',id:session.id}),'قطع نشست');
 }else if(key==='کاربران'){
  const pick=select(form,'حساب',users,null,'کاربر جدید');
  const username=field(form,'نام کاربری','username','','text',true);
  const display=field(form,'نام نمایشی','display_name');
  const password=field(form,'رمز عبور','password','','password',true);
  password.minLength=8;
  const enabled=field(form,'فعال','enabled',true,'checkbox');
  pick.onchange=()=>{
   const user=users.find(row=>row.id===pick.value);
   username.value=user?.username??'';
   display.value=user?.display_name??'';
   enabled.checked=user?.enabled??true;
   password.value='';
   password.required=!user;
   password.placeholder=user?'خالی بماند تا تغییر نکند':'حداقل ۸ نویسه';
  };
  pick.onchange();
  submit(form,'ذخیره کاربر',values=>save({...values,kind:'user',id:pick.value,enabled:enabled.checked}));
 }else if(key==='گروه‌ها'){
  const pick=select(form,'گروه',data.groups,null,'گروه جدید');
  const title=field(form,'نام گروه','name','','text',true);
  pick.onchange=()=>{title.value=data.groups.find(row=>row.id===pick.value)?.name??''};
  submit(form,'ذخیره گروه',values=>save({...values,kind:'group',id:pick.value}));
  if(users.length&&data.groups.length){
   const member=node('form');
   panel.append(node('h3','عضویت در گروه'),member);
   const user=select(member,'کاربر',users),group=select(member,'گروه',data.groups);
   submit(member,'افزودن عضو',()=>save({kind:'member',user:user.value,group:group.value}));
  }
  for(const row of data.members)line(users.find(user=>user.id===row.user_id).username+' / '+data.groups.find(group=>group.id===row.group_id).name,()=>save({kind:'member',user:row.user_id,group:row.group_id,remove:true}));
 }else if(key==='نقش‌ها'){
  const pick=select(form,'نقش',data.roles,null,'نقش جدید');
  const title=field(form,'نام نقش','name','','text',true);
  const boxes=data.permissions.map(({code})=>field(form,permNames[code],code,false,'checkbox'));
  submit(form,'ذخیره نقش',()=>save({kind:'role',id:pick.value,name:title.value,permissions:boxes.filter(box=>box.checked).map(box=>box.name)}));
  pick.onchange=()=>{
   const role=data.roles.find(row=>row.id===pick.value);
   title.value=role?.name??'';
   title.disabled=form.querySelector('button').disabled=!!role?.builtin;
   for(const box of boxes){
    box.disabled=!!role?.builtin;
    box.checked=data.grants.some(grant=>grant.role_id===pick.value&&grant.permission===box.name);
   }
  };
 }else{
  const targets=[...users.map(user=>({id:'user:'+user.id,name:'کاربر: '+user.username})),...data.groups.map(group=>({id:'group:'+group.id,name:'گروه: '+group.name}))];
  const target=select(form,'کاربر یا گروه',targets);
  const role=select(form,'نقش',data.roles);
  const resources=[{id:'',name:'کل سامانه'}];
  for(const [kind,label] of Object.entries({building:'ساختمان',floor:'طبقه',plan:'پلان',camera:'دوربین'})){
   for(const row of data[kind+'s'])resources.push({id:kind+':'+row.id,name:label+': '+row.name});
  }
  const resource=select(form,'محدوده',resources);
  submit(form,'اعطای دسترسی',()=>{
   const [kind,targetId]=target.value.split(':'),[scope,id]=resource.value.split(':');
   return save({kind:'grant',target:kind,targetId,role:role.value,scope,resource:id});
  });
  panel.append(node('p','مجوزهای مدیریت کاربران، رویدادها و ایجاد پلان فقط در محدودهٔ کل سامانه اعمال می‌شوند.'));
  for(const kind of ['user','group'])for(const row of data[kind+'Roles']){
   const id=row[kind+'_id'],scope=data.scopes.find(item=>item.id===row.scope_id);
   const fieldName=scope&&Object.keys(scope).find(field=>field.endsWith('_id')&&scope[field]);
   const type=fieldName?.slice(0,-3),ref=scope?.[fieldName];
   const label=resources.find(item=>item.id===(type?type+':'+ref:''))?.name??'حذف‌شده';
   line(`${targets.find(item=>item.id===kind+':'+id).name} · ${data.roles.find(item=>item.id===row.role_id).name} · ${label}`,()=>save({kind:'grant',target:kind,targetId:id,role:row.role_id,scope:type,resource:ref,remove:true}));
  }
 }
}
async function cameraPanel(panel){
 const cameras=await api('cameras');
 panel.replaceChildren();
 if(!cameras.length){panel.append(node('p','دوربینی در دسترس نیست.'));return}
 const pick=select(panel,'دوربین',cameras.map(camera=>({id:camera.camera_id,name:[camera.building,camera.floor,camera.plan,camera.name].filter(Boolean).join(' / ')})));
 const details=node('div');
 panel.append(details);
 pick.onchange=()=>{
  const camera=cameras.find(item=>item.camera_id===pick.value);
  details.replaceChildren(node('p',`X: ${camera.position_x??'—'} · Y: ${camera.position_y??'—'} · Z: ${camera.position_z??'—'} · ${camera.status}`));
  if(camera.view&&camera.last_seen_at){
   const image=node('img');
   image.alt='آخرین تصویر';
   image.src='/api/snapshot/'+camera.camera_id;
   details.append(image,node('p',new Date(camera.last_seen_at).toLocaleString('fa-IR')));
  }
  if(!camera.manage)return;
  const form=node('form');
  details.append(form);
  for(const [key,label] of Object.entries({name:'نام دوربین',brand:'برند',model:'مدل',serial_number:'سریال',latitude:'عرض جغرافیایی',longitude:'طول جغرافیایی',altitude:'ارتفاع جغرافیایی'})){
   field(form,label,key,camera[key],['latitude','longitude','altitude'].includes(key)?'number':'text',key==='name');
  }
  const url=field(form,'نشانی تصویر HTTP(S) یا جریان RTSP','endpoint',camera.endpoint);
  url.dir='ltr';
  url.placeholder='http://192.168.1.20/snapshot.jpg';
  field(form,'کاربر دوربین','username').autocomplete='off';
  field(form,'رمز دوربین','password','','password');
  form.append(node('p','برای حفظ اطلاعات ورود، نشانی را تغییر ندهید و هر دو فیلد ورود را خالی بگذارید.'));
  field(form,'فاصلهٔ ثبت (ثانیه)','interval',camera.interval_seconds??300,'number',true).min=60;
  field(form,'نگهداری (روز)؛ خالی یعنی نامحدود','retention',camera.retention_days,'number').min=1;
  const enabled=field(form,'ثبت خودکار تصویر','enabled',camera.is_enabled,'checkbox');
  submit(form,'ثبت تنظیمات',async values=>{
   await api('cameras',{...values,id:camera.camera_id,enabled:enabled.checked});
   const fresh=await api('cameras');
   Object.assign(camera,fresh.find(item=>item.camera_id===camera.camera_id));
   pick.onchange();
   details.prepend(node('p','تنظیمات ذخیره شد.'));
  });
 };
 pick.onchange();
}

export {api,start};
