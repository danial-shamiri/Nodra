import {installPersonalization} from './10-personalization.js';

function imageData(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2*1024*1024){
  throw Error('عکس JPG، PNG یا WebP با حجم حداکثر ۲ مگابایت انتخاب کنید.');
 }
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(Error('خواندن عکس ممکن نشد.'));
  reader.readAsDataURL(file);
 });
}

const asciiDigits=value=>value.replace(/[۰-۹٠-٩]/g,char=>String(char.charCodeAt(0)&15));
const trashIcon='<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/></svg>';
const avatarIcon='<svg class="defaultProfileIcon" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="var(--tint)" stroke="var(--line)"/><circle cx="24" cy="18" r="6" fill="none" stroke="var(--mint)" stroke-width="2.5"/><path d="M12 36v-2a12 12 0 0 1 24 0v2" fill="none" stroke="var(--mint)" stroke-width="2.5" stroke-linecap="round"/></svg>';
const accountIcons={
 profile:'<circle cx="12" cy="8" r="3.4"/><path d="M5 20v-1.3a7 5 0 0 1 14 0V20"/>',
 settings:'<path d="M4 6h7m4 0h5M4 12h11m4 0h1M4 18h3m4 0h9"/><circle cx="13" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
 theme:'<path d="M20.2 15.3A8.5 8.5 0 0 1 8.7 3.8 8.5 8.5 0 1 0 20.2 15.3Z"/>',
 logout:'<path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m4-12 4 4-4 4m-5-4h9"/>',
 arrow:'<path d="m14 7-5 5 5 5"/>'
};
const accountIcon=name=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+accountIcons[name]+'</svg>';

function internationalPhone(form,value=''){
 const group=document.createElement('fieldset');
 group.className='profilePhone';
 const title=document.createElement('legend');
 title.textContent='شماره تماس';
 const row=document.createElement('div');
 row.className='profilePhoneFields';
 row.dir='ltr';
 const prefix=document.createElement('span');
 prefix.textContent='+';
 prefix.setAttribute('aria-hidden','true');
 const country=document.createElement('input'),national=document.createElement('input');
 for(const [input,label,placeholder,autocomplete] of [
  [country,'کد کشور','98','tel-country-code'],[national,'شماره تلفن','912 345 6789','tel-national'],
 ]){
  input.type='tel';
  input.inputMode='numeric';
  input.setAttribute('aria-label',label);
  input.placeholder=placeholder;
  input.autocomplete=autocomplete;
 }
 country.maxLength=3;
 national.maxLength=20;
 const original=asciiDigits(value);
 const parts=original.match(/^\+([1-9]\d{0,2})\s+(\d[\d ]*)$/);
 if(parts){country.value=parts[1];national.value=parts[2]}
 else if(/^0[1-9]\d{9}$/.test(original)){country.value='98';national.value=original.slice(1)}
 else national.value=original;
 let edited=false;
 function numberValue(){
  const code=country.value, digits=national.value.replace(/\s/g,'');
  if(!code&&!digits)return '';
  if(!/^[1-9]\d{0,2}$/.test(code)||!/^\d{4,14}$/.test(digits)||code.length+digits.length>15)return null;
  return '+'+code+' '+digits;
 }
 function normalize(event){
  edited=true;
  const input=event.currentTarget;
  input.value=asciiDigits(input.value).replace(input===country?/\D/g:/[^\d ]/g,'');
  national.setCustomValidity(numberValue()===null?(window.uiText?.('شماره را با کد کشور وارد کنید.')??'شماره را با کد کشور وارد کنید.'):'');
 }
 country.addEventListener('input',normalize);
 national.addEventListener('input',normalize);
 row.append(prefix,country,national);
 group.append(title,row);
 form.append(group);
 return ()=>edited?numberValue():(numberValue()??value);
}

export function installAccountMenus(header,session,{api,node,button,field,select,submit,logout}){
 let active;
 function card(trigger,id){
  const wrapper=node('div',null,'headerCardWrap'),panel=node('div',null,'portal headerCard');
  panel.id=id;
  panel.hidden=true;
  trigger.setAttribute('aria-controls',id);
  trigger.setAttribute('aria-expanded','false');
  const menu={trigger,panel,wrapper};
  trigger.onclick=()=>{
   if(active===menu){close();return}
   close();
   active=menu;
   menu.prepare?.();
   panel.hidden=false;
   position();
   trigger.setAttribute('aria-expanded','true');
   panel.querySelector('button,select')?.focus();
  };
  wrapper.append(trigger,panel);
  return menu;
 }
 function position(){
  if(!active)return;
  const {panel}=active;
  panel.style.transform='';
  const bounds=panel.getBoundingClientRect();
  const padding=12;
  const offset=Math.max(padding-bounds.left,Math.min(0,document.documentElement.clientWidth-padding-bounds.right));
  if(offset)panel.style.transform=`translateX(${offset}px)`;
 }
 window.addEventListener('resize',position);
 function close(focus=false){
  if(!active)return;
  const {panel,trigger}=active;
  active=null;
  panel.hidden=true;
  trigger.setAttribute('aria-expanded','false');
  if(focus)trigger.focus();
 }
 document.addEventListener('click',event=>{
  if(active&&!active.wrapper.contains(event.target))close();
 });
 document.addEventListener('focusin',event=>{
  if(active&&!active.wrapper.contains(event.target))close();
 });
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&active){event.preventDefault();close(true)}
 });

 const avatar=node('button',null,'avatar profileTrigger');
 avatar.type='button';
 avatar.setAttribute('aria-label','منوی حساب کاربری');
 const account=card(avatar,'account-card');
 const identity=node('div',null,'accountIdentity'),portrait=node('span',null,'avatar accountPortrait'),identityText=node('div');
 const heading=node('strong',null,'accountName'),handle=node('span','حساب کاربری','accountHandle');
 heading.dataset.userContent='';
 heading.dir='auto';
 identityText.append(heading,handle);
 identity.append(portrait,identityText);
 function paint(container,info){
  const label=[info.first_name,info.last_name].filter(Boolean).join(' ')||session.user.display_name;
  container.replaceChildren();
  if(info.photo){
   const image=node('img');
   image.alt='';
   image.src=info.photo;
   container.append(image);
  }else{
   container.innerHTML=avatarIcon;
  }
  return label;
 }
 function showAccount(){
  heading.textContent=paint(avatar,session.profile);
  paint(portrait,session.profile);
 }
 function edit(){
  close();
  const dialog=node('dialog',null,'portal profileDialog'),head=node('div',null,'portalHead');
  const title=node('h2','مدیریت حساب کاربری');
  title.id='profile-dialog-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const form=node('form'),info=session.profile;
  const closeButton=button('×',()=>dialog.close());
  closeButton.className='square iconDanger';
  closeButton.setAttribute('aria-label','بستن');
  closeButton.title='بستن';
  head.append(title,closeButton);
  const photoRow=node('div',null,'profilePhotoRow'),preview=node('div',null,'avatar profilePreview'),actions=node('div',null,'profilePhotoActions');
  paint(preview,info);
  let removePhoto=false;
  const picker=node('input');
  picker.type='file';
  picker.hidden=true;
  picker.accept='image/jpeg,image/png,image/webp';
  const feedback=node('span','','notice');
  feedback.role='status';
  let selection=0;
  picker.onchange=async()=>{
   const current=++selection;
   feedback.textContent='';
   const file=picker.files[0];
   if(!file){paint(preview,{...info,photo:removePhoto?null:info.photo});return}
   try{
    const photo=await imageData(file);
    if(current!==selection)return;
    removePhoto=false;
    paint(preview,{...info,photo});
   }catch(error){
    if(current!==selection)return;
    picker.value='';
    paint(preview,{...info,photo:removePhoto?null:info.photo});
    feedback.textContent=error.message;
   }
  };
  const remove=button('حذف عکس',()=>{
   selection++;
   picker.value='';
   removePhoto=true;
   feedback.textContent='';
   paint(preview,{...info,photo:null});
  });
  remove.className='square iconDanger';
  remove.setAttribute('aria-label','حذف عکس');
  remove.title='حذف عکس';
  remove.innerHTML=trashIcon;
  actions.append(picker,button('انتخاب عکس پروفایل',()=>picker.click()),remove,feedback);
  photoRow.append(preview,actions);
  form.append(photoRow);
  const inputs=[
   ['نام','first_name',80,'text','given-name'],
   ['نام خانوادگی','last_name',80,'text','family-name'],
   ['ایمیل','email',254,'email','email'],
  ];
  let phoneValue;
  for(const [label,key,max,type,autocomplete] of inputs){
   if(key==='email')phoneValue=internationalPhone(form,info.phone);
   const input=field(form,label,key,info[key],type);
   input.autocomplete=autocomplete;
   input.maxLength=max;
   input.dir=type==='text'?'auto':'ltr';
   if(key==='email')input.placeholder='name@example.com';
  }
  submit(form,'ذخیره تغییرات',async values=>{
   const data=Object.fromEntries(inputs.map(([,key])=>[key,values[key]]));
   data.phone=phoneValue();
   if(picker.files[0])data.photo=await imageData(picker.files[0]);
   else if(removePhoto)data.photo=null;
   session.profile=await api('profile',data);
   showAccount();
   dialog.close();
  });
  dialog.append(head,form);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{dialog.remove();avatar.focus()});
  dialog.showModal();
  form.elements.first_name.focus();
 }
 function action(control,label,glyph,tail){
  const symbol=node('span',null,'accountActionIcon');
  symbol.innerHTML=accountIcon(glyph);
  control.classList.add('accountRow');
  control.replaceChildren(symbol,node('span',label,'accountRowLabel'));
  if(tail)control.append(tail);
  return control;
 }
 const arrow=()=>{
  const tail=node('span',null,'accountArrow');
  tail.innerHTML=accountIcon('arrow');
  return tail;
 };
 const profileAction=action(button('',edit),'مدیریت حساب کاربری','profile',arrow());
 const settings=action(node('button'),'شخصی‌سازی','settings',arrow());
 const switchTrack=node('span',null,'accountSwitchTrack');
 switchTrack.setAttribute('aria-hidden','true');
 const theme=action(button('',async()=>{
  const next=document.body.classList.contains('light')?'dark':'light';
  await api('preferences',{theme:next});
  session.prefs.theme=next;
  document.body.classList.toggle('light',next==='light');
  theme.setAttribute('aria-checked',String(next==='dark'));
  document.dispatchEvent(new Event('nodra:theme'));
 }),'حالت تیره','theme',switchTrack);
 theme.id='theme';
 theme.setAttribute('role','switch');
 theme.setAttribute('aria-checked',String(!document.body.classList.contains('light')));
 const actions=node('div',null,'accountRows'),footer=node('div',null,'accountFooter');
 actions.append(profileAction,settings,theme);
 footer.append(action(logout,'خروج از حساب','logout'));
 account.panel.append(identity,actions,footer);
 header.querySelector('.avatar').replaceWith(account.wrapper);
 showAccount();

 installPersonalization(settings,session,{api,node,beforeOpen:()=>close(),returnFocus:avatar});
}
