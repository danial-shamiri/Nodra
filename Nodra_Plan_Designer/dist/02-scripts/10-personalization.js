const fonts = [
 ['vazir','Vazir'], ['cairo','Cairo'], ['changa','Changa'],
 ['ibm','IBM Plex Sans Arabic'], ['estedad','Estedad'],
 ['tahoma','Tahoma'], ['system','System'],
];
const sizes = [12,14,16,18,20,22];
const palettes = [
 ['turquoise','فیروزه‌ای','Turquoise'], ['petrol','آبی نفتی','Petrol Blue'],
 ['blue','آبی پررنگ','Deep Blue'], ['orange','نارنجی','Orange'],
 ['purple','بنفش','Purple'], ['green','سبز','Green'],
];
const copy = {
 fa: {title:'تنظیمات', font:'فونت', size:'اندازه', sample:'این یک متن تستی میباشد', theme:'تم رنگی', apply:'اعمال', cancel:'انصراف', close:'بستن', error:'ذخیرهٔ تنظیمات انجام نشد. دوباره تلاش کنید.'},
 en: {title:'Settings', font:'Font', size:'Size', sample:'This is a sample text', theme:'Color theme', apply:'Apply', cancel:'Cancel', close:'Close', error:'Could not save your settings. Try again.'},
};
const drawingLabels={
 fa:{title:'خط‌های جدید',width:'ضخامت خط (سانتی‌متر)',color:'رنگ خط',theme:'رنگ پیش‌فرض تم'},
 en:{title:'New lines',width:'Line width (cm)',color:'Line color',theme:'Use theme color'},
};

function appearance(prefs) {
 return {
  font: fonts.some(([id])=>id===prefs.font) ? prefs.font : 'vazir',
  font_size: sizes.includes(prefs.font_size) ? prefs.font_size : 16,
  color_theme: palettes.some(([id])=>id===prefs.color_theme) ? prefs.color_theme : 'turquoise',
 };
}

function applyAppearance(prefs) {
 const {font,font_size,color_theme}=appearance(prefs);
 document.body.dataset.uiFont=font;
 document.body.dataset.colorTheme=color_theme;
 document.documentElement.style.fontSize=font_size+'px';
}

export function installPersonalization(trigger,session,{api,node,beforeOpen,returnFocus}) {
 trigger.type='button';
 trigger.setAttribute('aria-haspopup','dialog');
 trigger.setAttribute('aria-controls','personalization-dialog');
 applyAppearance(session.prefs);

 trigger.onclick=()=>{
  beforeOpen();
  const english=document.documentElement.lang==='en', labels=copy[english?'en':'fa'];
  const current=appearance(session.prefs);
  const dialog=node('dialog',null,'portal personalization');
  dialog.id='personalization-dialog';
  dialog.dataset.userContent='';
  dialog.setAttribute('aria-labelledby','personalization-title');
  const form=node('form'), head=node('div',null,'personalizationHead');
  const title=node('h2',labels.title);
  title.id='personalization-title';
  const close=node('button','×','personalizationClose iconDanger');
  close.type='button';
  close.setAttribute('aria-label',labels.close);
  close.onclick=()=>dialog.close();
  head.append(title,close);
  const content=node('div',null,'personalizationContent'), typography=node('div',null,'personalizationTypography');
  function dropdown(label,options,value) {
   const wrapper=node('label',label), select=node('select');
   for(const [id,text] of options){
    const option=node('option',text);
    option.value=id;
    select.append(option);
   }
   select.value=value;
   wrapper.append(select);
   typography.append(wrapper);
   return select;
  }
  const font=dropdown(labels.font,fonts,current.font);
  font.lang='en';
  const size=dropdown(labels.size,sizes.map(value=>[value,value.toLocaleString(english?'en':'fa')]),current.font_size);
  const sample=node('div',labels.sample,'personalizationSample');
  function preview(){
   sample.dataset.uiFont=font.value;
   sample.style.fontSize=size.value+'px';
  }
  font.onchange=size.onchange=preview;
  preview();

  const fieldset=node('fieldset',null,'personalizationThemes'), grid=node('div',null,'personalizationGrid');
  fieldset.append(node('legend',labels.theme),grid);
  for(const [id,fa,en] of palettes){
   const option=node('label',null,'personalizationOption');
   option.dataset.palette=id;
   const input=node('input');
   input.type='radio';
   input.name='palette';
   input.value=id;
   input.checked=id===current.color_theme;
   const swatch=node('span',null,'personalizationSwatch');
   swatch.setAttribute('aria-hidden','true');
   swatch.append(node('span',null,'personalizationAccent'),node('span','✓','personalizationCheck'));
   option.append(input,swatch,node('span',english?en:fa));
   grid.append(option);
  }
  grid.addEventListener('change',event=>{
   if(event.target.name==='palette'&&event.target.checked)document.body.dataset.colorTheme=event.target.value;
  });
  const lineLabels=drawingLabels[english?'en':'fa'];
  const drawing=node('fieldset',null,'personalizationThemes personalizationDrawing');
  const drawingFields=node('div',null,'personalizationTypography');
  const widthLabel=node('label',lineLabels.width),width=node('input');
  width.type='number';
  width.min=1;
  width.max=60;
  width.step='.1';
  width.required=true;
  width.value=session.prefs.line_width??18.7;
  widthLabel.append(width);
  const colorLabel=node('label',lineLabels.color),color=node('input');
  color.type='color';
  color.value=session.prefs.line_color||'#b1ccca';
  colorLabel.append(color);
  const useThemeLabel=node('label',lineLabels.theme),useTheme=node('input');
  useTheme.type='checkbox';
  useTheme.checked=!session.prefs.line_color;
  color.disabled=useTheme.checked;
  useTheme.onchange=()=>{color.disabled=useTheme.checked};
  useThemeLabel.append(useTheme);
  drawingFields.append(widthLabel,colorLabel);
  drawing.append(node('legend',lineLabels.title),drawingFields,useThemeLabel);
  const notice=node('p',null,'notice');
  notice.role='alert';
  content.append(typography,sample,fieldset,drawing,notice);
  const footer=node('div',null,'personalizationActions');
  const cancel=node('button',labels.cancel), save=node('button',labels.apply,'primary');
  cancel.type='button';
  cancel.onclick=()=>dialog.close();
  save.type='submit';
  footer.append(cancel,save);
  form.append(head,content,footer);
  dialog.append(form);
  document.body.append(dialog);
  let saving=false;
  dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault()});
  dialog.addEventListener('close',()=>{
   document.body.dataset.colorTheme=appearance(session.prefs).color_theme;
   dialog.remove();
   returnFocus.focus();
  },{once:true});
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving)return;
   const choice={font:font.value,font_size:Number(size.value),color_theme:form.elements.palette.value,
    line_width:width.valueAsNumber,line_color:useTheme.checked?'':color.value};
   saving=true;
   for(const control of form.elements)control.disabled=true;
   notice.textContent='';
   try {
    await api('preferences',choice);
    Object.assign(session.prefs,choice);
    applyAppearance(session.prefs);
    dialog.close();
   } catch {
    notice.textContent=labels.error;
   } finally {
    saving=false;
    for(const control of form.elements)control.disabled=false;
    color.disabled=useTheme.checked;
   }
  };
  dialog.showModal();
  font.focus();
 };
}
