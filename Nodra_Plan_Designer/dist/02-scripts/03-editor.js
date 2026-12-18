import {readArchive} from './07-archive.js';
import {api} from './08-account.js';
const session=window.nodra;
const meta=Object.fromEntries(session.plans.map(row=>[row.legacy_id,row]));
const map=$('#map'), canvas=$('.canvasarea'), studio=$('.studio'), palette=$('#palette');
const designTools=$('#designTools');
const origin={x:430,y:290};
const zoomLevels=[.25,.33,.5,.67,.8,1,1.25,1.5,2,2.5,3,4];
const lineTools=new Set(['pencil','room','measure','curve','circle']);
const libraryAppearance=new Map();
const defaultAppearance={scale:100,transparency:0};
const appearanceFields=[
 {id:'scale',label:'اندازه روی پلان',min:25,max:300,step:5,unit:'٪'},
 {id:'transparency',label:'شفافیت',min:0,max:100,step:5,unit:'٪'},
];
const cameraFields=[
 {id:'angle',label:'جهت دوربین',min:0,max:359,step:1,unit:'°'},
 {id:'fov',label:'زاویه دید',min:10,max:180,step:1,unit:'°'},
 {id:'range',label:'برد پوشش',min:.5,max:15,step:.1,unit:' متر'},
];
const apField={id:'apRadius',label:'شعاع برد',min:.5,max:100,step:.1,unit:' متر'};
const sampleRack=['switch','patch','ups'];
const data=Object.fromEntries(session.plans.map(row=>[row.legacy_id,row.document]));
let floor=(session.plans.find(row=>row.plan_id===session.prefs.last_plan_id)??session.plans[0]).legacy_id;
let tool='select', selected=null, selectedCoverage=null, coverageOwner=null;
let start=null, hover=null, measurement=null, gesture=null, libraryDrag=null, guideAxis=null;
let measureGuide=null, arcChord=null, brushSize=.5, measuredLine=null, rotatingWall=null;
let windowStart=null;
let zoomIndex=zoomLevels.indexOf(1), center={...origin}, pixelsPerUnit=1;
let pending=Promise.resolve(), saving=0;
const errors=new Map();
const savedText=()=>errors.size?[...errors.values()][0]:saving?'در حال ذخیره روی سرور…':meta[floor]?.editable?'ذخیره‌شده روی سرور':'فقط مشاهده';
window.addEventListener('beforeunload',event=>{if(window.unsaved){event.preventDefault();event.returnValue=''}});
function locks(){
 const readOnly=!meta[floor].editable;
 document.body.classList.toggle('readOnly',readOnly);
 $('#managePlans').disabled=readOnly&&!session.create&&!session.plans.some(row=>row.downloadable||row.removable);
 for(const id of ['#save','#undo','#redo'])$(id).disabled=readOnly;
 $('#addPlan').hidden=!session.create;
 $('#restoreArchive').hidden=!session.create;
}
const historyByFloor={};
const floorNames={'1':'طبقه اول','2':'طبقه دوم'};
const floorName=id=>data[id].name??floorNames[id]??id;
const buildingOf=id=>data[id].building??'ساختمان مرکزی';
const storeyOf=id=>data[id].storey??floorNames[id]??floorName(id);
const floorHistory=()=>historyByFloor[floor]??={past:[],future:[]};
const plan=()=>data[floor];
const picked=()=>plan().items.find(i=>i.id===selected)||plan().walls.find(w=>w.id===selected);
const snapshot=()=>JSON.stringify(plan());
const uid=prefix=>prefix+crypto.getRandomValues(new Uint32Array(2)).join('-');
const wallLength=w=>(w.length??Math.hypot(w.u-w.x,w.v-w.y))/UNIT;
const wallMeters=w=>fa(wallLength(w),1)+' متر';

function checkpoint(before){
 if(before===snapshot())return;
 const {past,future}=floorHistory();
 past.push(before);
 if(past.length>80)past.shift();
 future.length=0;
 persist();
}
function persist(key=floor){
 if(meta[key]&&!meta[key].editable)return Promise.resolve(false);
 const document=structuredClone(data[key]);
 saving++;
 window.unsaved=true;
 status();
 pending=pending.then(async()=>{
  try{
   const result=await api('plans',{changes:[{key,document,version:meta[key]?.version??0}]});
   const saved=result.saved[0];
   meta[key]={...meta[key],plan_id:saved.id,version:saved.version,editable:saved.editable,downloadable:saved.downloadable,removable:saved.removable};
   errors.delete(key);
   return true;
  }catch(error){
   errors.set(key,'ذخیره نشد: '+error.message);
   return false;
  }finally{
   saving--;
   window.unsaved=Boolean(saving||errors.size);
   status();
  }
 });
 return pending;
}
function travel(back){
 resetPointer();
 const {past,future}=floorHistory(),from=back?past:future,to=back?future:past;
 if(!from.length){render();return}
 to.push(snapshot());
 const {name,building,storey}=plan();
 data[floor]={...JSON.parse(from.pop()),name,building,storey};
 selected=null;
 persist();
 render();
}
function resetPointer(){
 rotatingWall=null;
 measuredLine=null;
 arcChord=null;
 coverageOwner=null;
 windowStart=null;
 selectedCoverage=null;
 if(gesture?.before)data[floor]=JSON.parse(gesture.before);
 gesture=null;
 start=null;
 hover=null;
 guideAxis=null;
 measureGuide=null;
 measurement=null;
}
function choose(next){
 resetPointer();
 $('#hint').textContent='';
 tool=next;
 if(placeables[next]||next==='erase')selected=null;
 render();
}
function device(type,pos,id=uid('i')){
 let highest=0;
 for(const item of plan().items){
  if(item.type===type)highest=Math.max(highest,item.n);
 }
 const item={id,type,...pos,n:highest+1,...defaultAppearance,...libraryAppearance.get(type)};
 if(type==='rack')item.parts=[];
 if(type==='ap')item.apRadius=apRange(item);
 if(isCam(type))Object.assign(item,{angle:40,fov:type==='dome'?100:70,range:5,show:true});
 return item;
}
function bulletMount(point,maxDistance=18/pixelsPerUnit,walls=wallHosts(plan())){
 let best=null, nearest=maxDistance;
 for(const host of walls)for(const wall of hostEdges(host)){
  const dx=wall.u-wall.x,dy=wall.v-wall.y,lengthSquared=dx*dx+dy*dy;
  if(!lengthSquared)continue;
  const t=Math.max(0,Math.min(1,((point.x-wall.x)*dx+(point.y-wall.y)*dy)/lengthSquared));
  const x=wall.x+t*dx,y=wall.y+t*dy;
  const distance=Math.hypot(point.x-x,point.y-y);
  if(distance>nearest)continue;
  nearest=distance;
  const side=Math.sign(dx*(point.y-y)-dy*(point.x-x))||1;
  best={x,y,mount:{wallId:host.id,t:wall.from+t*(wall.to-wall.from),side},angle:normalizeAngle(Math.atan2(dx*side,-dy*side)*180/Math.PI)};
 }
 return best;
}
const normalizeAngle=angle=>(Math.round(angle)%360+360)%360;
const bearing=(from,to)=>Math.atan2(to.y-from.y,to.x-from.x)*180/Math.PI;

function windowPoint(point){
 const hosts=wallHosts(plan());
 const walls=windowStart?hosts.filter(w=>w.id===windowStart.wallId):hosts;
 return bulletMount(point,14/pixelsPerUnit,walls);
}
function proposedWindow(point){
 const end=windowStart&&point?windowPoint(point):null;
 if(!end)return null;
 const from=Math.min(windowStart.t,end.mount.t),to=Math.max(windowStart.t,end.mount.t);
 const wall=wallHosts(plan()).find(w=>w.id===windowStart.wallId);
 const opening={wallId:wall.id,from,to};
 return {opening,span:hostSpan(wall,opening)};
}
function finishWindow(point){
 const candidate=proposedWindow(point);
 if(!candidate)return;
 const {opening,span}=candidate;
 if(wallLength(span)<.1){
  $('#hint').textContent='برای پنجره دو نقطهٔ متفاوت انتخاب کن.';
  return;
 }
 if(plan().items.some(({opening:o})=>o?.wallId===opening.wallId&&o.from<opening.to&&o.to>opening.from)){
  $('#hint').textContent='این بازه با پنجرهٔ دیگری هم‌پوشانی دارد.';
  return;
 }
 const before=snapshot();
 const item=device('window',{x:(span.x+span.u)/2,y:(span.y+span.v)/2});
 item.opening=opening;
 plan().items.push(item);
 selected=item.id;
 tool='hand';
 resetPointer();
 checkpoint(before);
}
function findDoorFit(point){return doorFit(point,plan().walls,22/pixelsPerUnit)}
function place(type,point){
 if(type==='window'){
  choose('window');
  windowStart=windowPoint(point)?.mount??null;
  render();
  return;
 }
 const mount=type==='camera'?bulletMount(point):null;
 if(type==='camera'&&!mount){choose(type);return}
 const before=snapshot(), item=device(type,point);
 if(mount)Object.assign(item,mount);
 if(type==='door')Object.assign(item,findDoorFit(point));
 selectedCoverage=null;
 plan().items.push(item);
 selected=item.id;
 tool='hand';
 hover=null;
 checkpoint(before);
 render();
}
function dim(w,text){
 const x=(w.x+w.u)/2,y=(w.y+w.v)/2;
 const offset=15/pixelsPerUnit;
 const px=1/pixelsPerUnit;
 return '<g pointer-events="none" transform="translate('+x+' '+(y-offset)+') scale('+px+')"><rect x="-45" y="-15" width="90" height="23" rx="6" fill="var(--tint)" stroke="var(--mint)"/><text x="0" y="1" text-anchor="middle" class="dimText">'+text+'</text></g>';
}
function rulerDimension(w){
 let {x,y,u,v}=w;
 if(u<x||(u===x&&v>y))[x,y,u,v]=[u,v,x,y];
 const width=Math.hypot(u-x,v-y)*pixelsPerUnit;
 if(width<1)return '';
 const angle=Math.atan2(v-y,u-x)*180/Math.PI;
 const text=wallMeters(w);
 const gap=text.length*3.4+5,mid=width/2;
 const hasGap=mid>gap+4;
 const stroke='stroke="var(--glass)" stroke-width="1"';
 const axis=hasGap?line(0,-29,mid-gap,-29,stroke)+line(mid+gap,-29,width,-29,stroke):line(0,-29,width,-29,stroke);
 return '<g data-ruler-dimension pointer-events="none" transform="translate('+x+' '+y+') rotate('+angle+') scale('+1/pixelsPerUnit+')">'+
  axis+line(0,-36,0,-6,stroke)+line(width,-36,width,-6,stroke)+
  '<text x="'+mid+'" y="'+(hasGap?-25:-36)+'" class="dimText" text-anchor="middle" direction="rtl">'+text+'</text></g>';
}
function draftArt(w){
 if(tool==='measure')return rulerDimension(w);
 const stroke='stroke="var(--mint)" vector-effect="non-scaling-stroke" stroke-width="2" stroke-dasharray="6 4"';
 if(tool==='circle')return shapeStroke(circularPoints(w.x,w.y,Math.hypot(w.u-w.x,w.v-w.y),0,2*Math.PI),stroke);
 if(tool==='room'){
  const edges=roomWalls(w,{x:w.u,y:w.v});
  return edges.map(e=>line(e.x,e.y,e.u,e.v,stroke)).join('')+
   dim(w,fa(Math.abs(w.u-w.x)/UNIT,1)+' × '+fa(Math.abs(w.v-w.y)/UNIT,1)+' م');
 }
 return line(w.x,w.y,w.u,w.v,stroke)+dim(w,wallMeters(w));
}
function updateViewport(){
 const width=map.clientWidth,height=map.clientHeight;
 if(!width||!height)return false;
 const zoom=zoomLevels[zoomIndex];
 pixelsPerUnit=Math.min(width/860,height/580)*zoom;
 const vw=width/pixelsPerUnit,vh=height/pixelsPerUnit,left=center.x-vw/2,top=center.y-vh/2;
 map.setAttribute('viewBox',[left,top,vw,vh].join(' '));
 let grid=15*pixelsPerUnit;
 while(grid<10)grid*=2;
 canvas.style.backgroundSize=grid+'px '+grid+'px';
 canvas.style.backgroundPosition=((-left*pixelsPerUnit)%grid)+'px '+((-top*pixelsPerUnit)%grid)+'px';

 const scaleWidth=Math.min(70,width*.2), meters=scaleWidth/(UNIT*pixelsPerUnit);
 $('#scaleLine').style.width=scaleWidth+'px';
 $('#scaleLabel').textContent=fa(meters,meters<.1?3:2)+' متر';
 $('#fit').textContent=fa(zoom*100)+'٪';
 $('#zoomIn').disabled=zoomIndex===zoomLevels.length-1;
 $('#zoomOut').disabled=zoomIndex===0;
 map.classList.toggle('eraser-cursor',isEraser());
 map.style.cursor=gesture?.kind==='pan'||gesture?.before?'grabbing':tool==='hand'?'grab':tool==='select'?'default':'crosshair';
 return true;
}
function renderScene(){
 if(!updateViewport())return;
 const p=plan();
 const kind=libraryDrag?.active?libraryDrag.kind:tool;
 const mount=kind==='camera'&&hover?bulletMount(hover):null;
 const preview=placeables[kind]&&kind!=='window'&&hover&&(kind!=='camera'||mount)?{...device(kind,hover,'preview'),...mount,...(kind==='door'?findDoorFit(hover):null)}:null;
 let html=enclosedRooms(p)+(p.sample?paths.sampleFloor:'');
 const interactive=(tool==='select'||tool==='hand')&&!libraryDrag?.active;
 const selection=picked();
 if(selection&&selection.id===coverageOwner){
  if(isCam(selection.type)&&selection.show){
   html+=coverage(selection,[...sightWalls(p),...columnEdges(p.items)],interactive,selectedCoverage===selection.id);
  } else if(selection.type==='ap')html+=accessPointCoverage(selection);
 }
 const wallCursor=tool==='select'||tool==='hand'?' style="cursor:'+(gesture?.kind==='move'?'grabbing':'grab')+'"':'';
 for(const w of p.walls){
  html+='<g data-wall="'+w.id+'" stroke-linecap="'+(w.flatEnds?'butt':'square')+'"'+wallCursor+'>'+line(w.x,w.y,w.u,w.v,drawingStroke(w,w.id===selected))+
   line(w.x,w.y,w.u,w.v,'stroke="transparent" stroke-width="13" vector-effect="non-scaling-stroke"')+'</g>';
 }
 html+='<g pointer-events="none">'+windowsArt(p)+'</g>';
 for(const item of p.items){
  if(item.opening){
   const wall=wallHosts(p).find(w=>w.id===item.opening.wallId);
   if(wall)html+=windowMark(hostSpan(wall,item.opening),item.id,item.id===selected);
  } else if(item.type==='shape'||item.type==='text')html+=annotationMark(item,item.id===selected);
  else html+=(presets[item.type]?presetMarker:marker)(item,item.id===selected);
 }
 const windowPreview=tool==='window'?proposedWindow(hover):null;
 if(windowPreview&&wallLength(windowPreview.span)>=.1){
  html+=windowMark(windowPreview.span,null,true)+dim(windowPreview.span,wallMeters(windowPreview.span));
 }
 if(preview)html+='<g opacity=".8" pointer-events="none">'+(presets[kind]?presetMarker:marker)(preview,false)+'</g>';
 if(arcChord)html+=shapeStroke(arcPoints(arcChord.start,arcChord.end,hover??arcChord.start),'stroke="var(--mint)" stroke-width="2" stroke-dasharray="6 4" pointer-events="none"');
 if(isEraser()&&hover)html+='<circle cx="'+hover.x+'" cy="'+hover.y+'" r="'+brushSize*UNIT/2+'" fill="none" stroke="var(--mint)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" pointer-events="none"/>';
 if(tool==='measure'&&measureGuide){
  const {from,to,point}=measureGuide;
  html+=line(from.x,from.y,to.x,to.y,'data-measure-guide pointer-events="none" stroke="var(--mint)" stroke-width="1.5" stroke-dasharray="7 3 1 3" vector-effect="non-scaling-stroke"');
  html+='<circle pointer-events="none" cx="'+point.x+'" cy="'+point.y+'" r="'+3.5/pixelsPerUnit+'" fill="var(--mint)"/>';
 }
 if(measuredLine&&selection?.id===measuredLine&&selection.type==='shape'){
  const points=selection.points;
  const length=shapeEdges(points).reduce((total,edge)=>total+wallLength(edge),0);
  const x=selection.x+(Math.min(...points.map(p=>p[0]))+Math.max(...points.map(p=>p[0])))/2;
  const y=selection.y+(Math.min(...points.map(p=>p[1]))+Math.max(...points.map(p=>p[1])))/2;
  html+=dim({x,y,u:x,v:y},fa(length,1)+' متر');
 }
 const draft=start&&hover?{...start,u:hover.x,v:hover.y}:measurement;
 if(draft){
  html+=draftArt(draft);
  if(start&&guideAxis)html+='<circle pointer-events="none" cx="'+draft.u+'" cy="'+draft.v+'" r="'+3.5/pixelsPerUnit+'" fill="var(--mint)"/>';
 }
 else if(selection?.id===measuredLine&&'u' in selection)html+=rulerDimension(selection);
 if(measuredLine===selection?.id&&selection.type&&selection.type!=='shape'){
  const element=$('#scene [data-item="'+CSS.escape(selection.id)+'"]');
  if(element){
   const bounds=element.getBBox();
   const matrix=map.getScreenCTM().inverse().multiply(element.getScreenCTM());
   const point=(x,y)=>new DOMPoint(x,y).matrixTransform(matrix);
   const a=point(bounds.x,bounds.y),b=point(bounds.x+bounds.width,bounds.y),c=point(bounds.x,bounds.y+bounds.height);
   html+=rulerDimension({x:a.x,y:a.y,u:b.x,v:b.y})+rulerDimension({x:a.x,y:a.y,u:c.x,v:c.y});
  }
 }
 if(rotatingWall===selection?.id&&'u' in selection){
  for(const [end,x,y] of [['start',selection.x,selection.y],['end',selection.u,selection.v]]){
   html+='<circle data-rotate-end="'+end+'" cx="'+x+'" cy="'+y+'" r="'+7/pixelsPerUnit+'" fill="var(--card)" stroke="var(--mint)" stroke-width="2" vector-effect="non-scaling-stroke" style="cursor:crosshair"/>';
  }
 }
 const guide=gesture?.alignment;
 if(guide){
  html+=line(guide.x,guide.y,guide.u,guide.v,'data-aligned-wall="'+guide.reference+'" pointer-events="none" stroke="var(--rack)" stroke-width="2" stroke-dasharray="3 5" stroke-linecap="round" vector-effect="non-scaling-stroke"');
 }
 const joint=gesture?.joint??mount??(hover&&kind==='window'?windowPoint(hover):null);
 if(joint){
  const r=6/pixelsPerUnit;
  html+='<circle pointer-events="none" cx="'+joint.x+'" cy="'+joint.y+'" r="'+r+'" fill="var(--tint)" stroke="var(--mint)" vector-effect="non-scaling-stroke" stroke-width="2"/>';
 }
 $('#scene').innerHTML=html;
}
function status(){
 $('#count').textContent=fa(plan().items.filter(i=>equipment[i.type]).length)+' تجهیز شبکه';
 $('#saved').textContent=savedText();
 const {past,future}=floorHistory();
 $('#undo').disabled=!past.length;
 $('#redo').disabled=!future.length;
}
function renderPalette(){
 const category=$('#category').value;
 const office=category==='office';
 $('#officeFilter').hidden=!office;
 const entries=office?officeGroups[$('#officeGroup').value]:catalog[category];
 const placeTiles=kinds=>kinds.map(k=>[k,shortOfficeNames[k]??placeables[k][0],k,officeSymbols.has(k)||architecturalSizes[k]?'glass':placeables[k][2]]);
 const buttons=(tiles,iconsOnly=false)=>tiles.map(([k,name,glyph,color])=>'<button class="tile'+(officeSymbols.has(k)?' office-tile':'')+'" '+(drawTools[k]?'data-tool':'data-kind')+'="'+k+'" title="'+englishName(k)+'" aria-label="'+name+'" aria-pressed="'+(tool===k)+'"><span style="color:var(--'+color+')">'+icon(glyph)+'</span>'+(iconsOnly?'':name)+'</button>').join('');
 palette.innerHTML=buttons(placeTiles(entries));
 designTools.innerHTML=buttons([...Object.entries(drawTools).map(([k,[name,glyph]])=>[k,name,glyph,'mint']),...placeTiles(architectureTools)],true);
 document.querySelectorAll('.tile[aria-pressed="true"]').forEach(tile=>tile.classList.add('tool-on'));
}
function rackInspector(o){
 const parts=o.parts??(o.id==='rack1'?sampleRack:[]);
 const options=Object.entries(rackParts).map(([k,label])=>'<option value="'+k+'">'+label+'</option>').join('');
 const rows=parts.map((k,i)=>'<li>'+icon(k)+'<span>'+rackParts[k]+'</span><button class="square" type="button" aria-label="حذف '+rackParts[k]+'" data-part="'+i+'">'+icon('trash')+'</button></li>').join('');
 return '<h3 class="rackHeading">تجهیزات داخل رک <small>('+fa(parts.length)+')</small></h3>'+
  (rows?'<ul class="rackList">'+rows+'</ul>':'<p class="empty">این رک خالی است.</p>')+
  '<form class="rackAdd" id="rackAdd"><select id="partType" aria-label="نوع تجهیز داخل رک">'+options+'</select><button type="submit">افزودن</button></form>';
}
function sliderMarkup(field,value){
 const {id,label,min,max,step,unit}=field;
 return '<label class="rangeLabel" for="'+id+'">'+label+'<output id="'+id+'Out">'+fa(value,1)+unit+'</output></label>'+
  '<input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'">';
}
function bindSlider(field,update,commit=null){
 const input=$('#'+field.id);
 input.oninput=()=>{
  const value=Number(input.value);
  update(value);
  $('#'+field.id+'Out').textContent=fa(value,1)+field.unit;
  renderScene();
 };
 input.onchange=commit;
}
function renderPlacementInspector(host,type){
 if(type==='window'){host.innerHTML='<p class="empty">بازهٔ پنجره را روی یک دیوار بکش یا دو سر آن را کلیک کن.</p>';return}
 const [label,,color]=placeables[type];
 host.innerHTML='<div class="selected"><span class="symbol" style="color:var(--'+color+')">'+icon(type)+'</span><strong>'+label+'</strong></div>'+
  appearanceFields.map(field=>sliderMarkup(field,libraryAppearance.get(type)?.[field.id]??defaultAppearance[field.id])).join('');
 for(const field of appearanceFields){
  bindSlider(field,value=>libraryAppearance.set(type,{...libraryAppearance.get(type),[field.id]:value}));
 }
}
let technicalCamera=null;
const technicalFields=[
 ['ip','نشانی IP',64],['mac','آدرس MAC',32],['manufacturer','سازنده',80],['model','مدل',80],
 ['protocol','پروتکل',32],['port','پورت',5],['notes','توضیحات فنی',400],
];
function cameraTabs(technical){
 return '<div class="cameraTabs" role="tablist" aria-label="مشخصات دوربین">'+
  [['appearance','تنظیمات پلان',!technical],['technical','مشخصات فنی',technical]].map(([id,label,active])=>
   '<button type="button" id="camera-'+id+'" role="tab" aria-controls="camera-panel" aria-selected="'+active+'" tabindex="'+(active?0:-1)+'">'+label+'</button>').join('')+'</div>';
}
let cameraViewModule=null;
function addCameraViewButton(item){
 const button=document.createElement('button');
 button.className='planSave cameraViewButton';
 button.textContent='نمای سه‌بعدی دوربین';
 button.title='Camera 3D View';
 $('#camera-panel').prepend(button);
 button.onclick=async()=>{
  if(button.disabled)return;
  button.disabled=true;
  try{
   cameraViewModule??=import('./05-camera-view.js');
   const {openCameraView}=await cameraViewModule;
   const planRef=plan();
   openCameraView(planRef,item,{hosts:wallHosts(planRef),edges:hostEdges,section:hostSection,glazing:host=>wallGlazing(planRef,host),presets},settings=>{
    const before=snapshot();
    planRef.ceilingHeight=settings.ceiling;
    if(item.mount&&settings.mountSide)item.mount.side=settings.mountSide;
    Object.assign(item,{ceilingOffset:settings.offset,tilt:settings.tilt,angle:settings.angle});
    checkpoint(before);
    renderScene();
    renderInspector();
   });
  }catch(error){cameraViewModule=null;$('#hint').textContent='بارگذاری نمای سه‌بعدی انجام نشد. دوباره تلاش کن.';console.error(error)}
  finally{button.disabled=false}
 };
}
function bindCameraTabs(item){
 addCameraViewButton(item);
 const tabs=[...document.querySelectorAll('.cameraTabs [role=tab]')];
 for(const tab of tabs){
  tab.onclick=()=>{
   const pane=tab.id==='camera-technical'?item.id:null;
   if(pane===technicalCamera)return;
   technicalCamera=pane;
   renderInspector();
   $('#'+tab.id).focus({preventScroll:true});
  };
  tab.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();
   const next=e.key==='Home'?tabs[0]:e.key==='End'?tabs[1]:tabs.find(other=>other!==tab);
   next.click();
  };
 }
}
function technicalForm(item){
 const form=document.createElement('form');
 form.className='technicalForm';
 for(const [key,label,maxLength] of technicalFields){
  const wrapper=document.createElement('label');
  wrapper.textContent=label;
  const input=document.createElement(key==='notes'?'textarea':'input');
  input.name=key;
  input.maxLength=maxLength;
  if(['ip','mac','protocol','port'].includes(key)){
   input.dir='ltr';
   input.spellcheck=false;
   input.autocomplete='off';
  }
  if(key==='port'){input.type='number';input.min=1;input.max=65535;input.step=1}
  input.value=item.technical?.[key]??'';
  wrapper.append(input);
  form.append(wrapper);
 }
  const save=document.createElement('button');
 save.className='planSave';
 save.textContent='ذخیره مشخصات';
 const message=document.createElement('span');
 message.setAttribute('role','status');
 form.append(save,message);
 form.onsubmit=async e=>{
  e.preventDefault();
  const before=snapshot();
  const details=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()]));
  if(details.port)details.port=Number(details.port);
  item.technical=details;
  checkpoint(before);
  await pending;
  message.textContent=savedText();
 };
 return form;
}
function renderInspector(){
 const host=$('#inspector'),o=picked();
 if(isEraser()){renderBrushInspector(host);return}
 if(o?.type==='text'||o?.type==='shape'){renderAnnotationInspector(host,o);return}
 if(placeables[tool]){renderPlacementInspector(host,tool);return}
 if(!o){host.innerHTML='<p class="empty">برای دیدن مشخصات، یک دیوار یا تجهیز روی پلان انتخاب کن.</p>';return}
 if(o.opening){
  const wall=wallHosts(plan()).find(w=>w.id===o.opening.wallId);
  host.innerHTML='<div class="selected"><span class="symbol">'+icon('window')+'</span><strong>پنجره</strong><button id="remove" class="square" title="Delete" aria-label="حذف از پلان">'+icon('trash')+'</button></div>'+
   (wall?'<div class="propRow">عرض پنجره <b>'+wallMeters(hostSpan(wall,o.opening))+'</b></div>':'');
  $('#remove').onclick=removeSelected;
  return;
 }
 const wall=!o.type;
 const [label,code,color]=wall?['دیوار','','mint']:placeables[o.type];
 let html='<div class="selected"><span class="symbol" style="color:var(--'+color+')">'+icon(wall?'wall':o.type)+'</span><div><strong>'+label+'</strong>'+
  (wall?'':'<small dir="ltr">'+code+'-'+String(o.n).padStart(2,'0')+'</small>')+
  '</div><button id="remove" class="square" title="Delete" aria-label="حذف از پلان">'+icon('trash')+'</button></div>';
 const camera=isCam(o.type);
 if(camera&&technicalCamera===o.id){
  host.innerHTML=cameraTabs(true)+'<div id="camera-panel" role="tabpanel" aria-labelledby="camera-technical">'+html+'</div>';
  $('#camera-panel').append(technicalForm(o));
  $('#remove').onclick=removeSelected;
  bindCameraTabs(o);
  return;
 }
 if(wall)html+='<div class="propRow">طول دیوار <b>'+wallMeters(o)+'</b></div>';
 else for(const field of appearanceFields)if(!o.gap||field.id!=='scale')html+=sliderMarkup(field,o[field.id]??defaultAppearance[field.id]);
 if(o.gap)html+='<div class="propRow">عرض دهانه <b>'+fa(o.gap.width/UNIT,1)+' متر</b></div>';
 if(o.type==='door')html+='<div class="propRow doorActions"><button id="rotate" class="rotate" title="Rotate 180° (Alt + R)" aria-keyshortcuts="Alt+R">چرخاندن ۱۸۰°</button><button id="mirrorDoor" class="rotate" title="Mirror (R)" aria-keyshortcuts="R">قرینه</button></div>';
 else if(presets[o.type])html+='<div class="propRow">جهت <button id="rotate" class="rotate">چرخاندن ۹۰°</button></div>';
 if(o.type==='rack')html+=rackInspector(o);
 if(o.type==='ap'){
  const {min,max,step}=apField;
  html+=sliderMarkup(apField,apRange(o))+
   '<label class="propRow ap-radius-entry" for="apRadiusMeters">شعاع به متر <input id="apRadiusMeters" type="number" inputmode="decimal" min="'+min+'" max="'+max+'" step="'+step+'" value="'+apRange(o)+'"></label>';
 }
 if(isCam(o.type)){
  html+='<label class="propRow">نمایش پوشش دوربین<input type="checkbox" id="show" '+(o.show?'checked':'')+'></label>';
  for(const field of cameraFields)html+=sliderMarkup(field,o[field.id]);
 }
 host.innerHTML=camera?cameraTabs(false)+'<div id="camera-panel" role="tabpanel" aria-labelledby="camera-appearance">'+html+'</div>':html;
 if(camera)bindCameraTabs(o);
 $('#remove').onclick=removeSelected;
 if(!wall){
  const extraFields=isCam(o.type)?cameraFields:o.type==='ap'?[apField]:[];
  const fields=[...appearanceFields,...extraFields];
  for(const field of fields){
   if(o.gap&&field.id==='scale')continue;
   let before=null;
   const radiusInput=field===apField?$('#apRadiusMeters'):null;
   bindSlider(field,value=>{
    before??=snapshot();
    o[field.id]=value;
    if(radiusInput)radiusInput.value=value;
   },()=>{
    if(before!==null)checkpoint(before);
    before=null;
   });
   if(radiusInput){
    radiusInput.onchange=()=>{
     if(!radiusInput.checkValidity()||radiusInput.value===''){
      radiusInput.value=apRange(o);
      return;
     }
     const slider=$('#'+apField.id);
     slider.value=radiusInput.value;
     slider.oninput();
     slider.onchange();
    };
    radiusInput.onkeydown=e=>{if(e.key==='Enter')radiusInput.blur()};
   }
  }
 }
 if(presets[o.type])$('#rotate').onclick=()=>{const before=snapshot();o.rotation=((o.rotation??0)+(o.type==='door'?180:90))%360;checkpoint(before);renderScene()};
 if(o.type==='door'){
  const change=edit=>{const before=snapshot();edit();checkpoint(before);renderScene()};
  $('#mirrorDoor').onclick=()=>change(()=>{o.mirrored=!o.mirrored});
 }
 if(o.type==='rack'){
  const updateParts=edit=>{
   const before=snapshot();
   o.parts??=o.id==='rack1'?[...sampleRack]:[];
   edit(o.parts);
   checkpoint(before);
   renderInspector();
  };
  $('#rackAdd').onsubmit=e=>{e.preventDefault();const type=$('#partType').value;updateParts(parts=>parts.push(type))};
  host.querySelectorAll('[data-part]').forEach(b=>b.onclick=()=>updateParts(parts=>parts.splice(Number(b.dataset.part),1)));
 }
 if(isCam(o.type)){
  $('#show').onchange=e=>{const before=snapshot();o.show=e.target.checked;if(!o.show)selectedCoverage=null;checkpoint(before);renderScene()};
 }
}
function render(){
 for(const tile of document.querySelectorAll('#designTools .tile,#palette .tile')){
  const active=(tile.dataset.tool||tile.dataset.kind)===tool;
  tile.classList.toggle('tool-on',active);
  tile.setAttribute('aria-pressed',active);
 }
 status();
 renderScene();
 renderInspector();
}
function removeSelected(){
 if(!picked())return;
 const before=snapshot();
 plan().walls=plan().walls.filter(w=>w.id!==selected);
 for(const item of plan().items)if(item.mount?.wallId===selected)delete item.mount;
 selectedCoverage=null;
 plan().items=plan().items.filter(o=>o.id!==selected&&o.opening?.wallId!==selected);
 selected=null;
 checkpoint(before);
 render();
}
function coords(e){
 const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse());
 return {x:p.x,y:p.y};
}
function wallJoinPoint(pointer,edges,radius,axis=null,origin=null){
 let best=null, nearest=radius;
 for(const {x,y,u,v} of edges){
  const dx=u-x,dy=v-y,lengthSquared=dx*dx+dy*dy;
  if(!lengthSquared)continue;
  let t=((pointer.x-x)*dx+(pointer.y-y)*dy)/lengthSquared;
  if(axis){
   const span=axis==='x'?dx:dy, base=axis==='x'?x:y;
   if(Math.abs(span)>1e-8){
    t=(origin[axis]-base)/span;
    if(t<0||t>1)continue;
   }else if(Math.abs(origin[axis]-base)>1e-8)continue;
  }
  t=Math.max(0,Math.min(1,t));
  const point={x:x+t*dx,y:y+t*dy};
  if(axis)point[axis]=origin[axis];
  const distance=Math.hypot(pointer.x-point.x,pointer.y-point.y);
  if(distance<nearest){nearest=distance;best=point}
 }
 return best;
}
function snap(p,ortho){
 let v={x:Math.round(p.x/3)*3,y:Math.round(p.y/3)*3};
 let nearest=7/pixelsPerUnit;
 let wallEnd=false;
 const hosts=wallHosts(plan());
 measureGuide=null;
 if(tool==='measure'){
  measureGuide=measurementExtension(p,hosts,pixelsPerUnit);
  if(measureGuide&&!ortho){guideAxis=null;return measureGuide.point}
 }
 const wallDrawing=tool==='pencil'||tool==='curve';
 if(wallDrawing||tool==='measure'&&!ortho){
  const axis=start&&ortho?(Math.abs(p.x-start.x)>=Math.abs(p.y-start.y)?'y':'x'):null;
  const join=wallJoinPoint(p,hosts.flatMap(hostEdges),nearest,axis,start);
  if(join){guideAxis=axis;return join}
 }
 for(const host of wallDrawing?[]:hosts){
  for(const end of [mountPoint(host,0),mountPoint(host,1)]){
   const distance=Math.hypot(p.x-end.x,p.y-end.y);
   if(distance<nearest){nearest=distance;v=end;wallEnd=true}
  }
 }
 if(!start||tool==='room'||tool==='circle')return v;

 const dx=Math.abs(p.x-start.x);
 const dy=Math.abs(p.y-start.y);
 const axis=dx>=dy?'y':'x';
 const along=Math.max(dx,dy);
 const across=Math.min(dx,dy);
 const aligned=guideAxis===axis;
 // A slightly wider release threshold prevents flicker as the pointer wobbles.
 const angle=Math.atan2(across,along)*180/Math.PI;
 const nearAxis=along*pixelsPerUnit>=10&&angle<=(aligned?8:5)&&across*pixelsPerUnit<=(aligned?12:7);
 guideAxis=ortho||(!wallEnd&&nearAxis)?axis:null;
 if(guideAxis)v[guideAxis]=start[guideAxis];
 return v;
}
function parallelWallGuide(origin,axis,length,walls,tolerance){
 let match=null;
 const visibleSpan=Math.max(map.clientWidth,map.clientHeight)/pixelsPerUnit;
 for(const other of walls){
  const x=other.x-origin.x,y=other.y-origin.y;
  const offset=axis.x*y-axis.y*x;
  const distance=Math.abs(offset);
  if(distance>tolerance)continue;
  const a=axis.x*x+axis.y*y;
  const b=axis.x*(other.u-origin.x)+axis.y*(other.v-origin.y);
  const gap=Math.max(0,Math.min(a,b)-length,-Math.max(a,b));
  if(gap>visibleSpan)continue;
  const isCloser=!match||distance<match.distance-1e-6;
  const hasSmallerGap=match&&Math.abs(distance-match.distance)<=1e-6&&gap<match.gap;
  if(isCloser||hasSmallerGap)match={reference:other.id,offset,distance,gap,low:Math.min(0,a,b),high:Math.max(length,a,b)};
 }
 if(!match)return null;
 const x=origin.x-axis.y*match.offset,y=origin.y+axis.x*match.offset;
 return {
  dx:x-origin.x,dy:y-origin.y,
  guide:{reference:match.reference,x:x+axis.x*match.low,y:y+axis.y*match.low,u:x+axis.x*match.high,v:y+axis.y*match.high},
 };
}
function translateWall(wall,original,dx,dy){
 const ends=[{x:original.x+dx,y:original.y+dy},{x:original.u+dx,y:original.v+dy}];
 const radius=10/pixelsPerUnit;
 const length=Math.hypot(original.u-original.x,original.v-original.y);
 const axis={x:(original.u-original.x)/length,y:(original.v-original.y)/length};
 const parallelWalls=[];
 let match=null;
 function consider(end,x,y,preference=0){
  const distance=Math.hypot(x-end.x,y-end.y);
  const score=distance+preference;
  if(distance<=radius&&(!match||score<match.score)){
   match={x,y,dx:x-end.x,dy:y-end.y,score};
  }
 }
 for(const other of plan().walls){
  if(other.id===wall.id)continue;
  const vx=other.u-other.x,vy=other.v-other.y;
  const lengthSquared=vx*vx+vy*vy;
  const parallel=lengthSquared>0&&Math.abs(axis.x*vy-axis.y*vx)<=1e-6*Math.sqrt(lengthSquared);
  if(parallel)parallelWalls.push(other);
  for(const end of ends){
   consider(end,other.x,other.y);
   consider(end,other.u,other.v);
   if(!lengthSquared||parallel)continue;
   const t=((end.x-other.x)*vx+(end.y-other.y)*vy)/lengthSquared;
   if(t>0&&t<1)consider(end,other.x+t*vx,other.y+t*vy,3/pixelsPerUnit);
  }
 }
 let shiftX=match?.dx??0,shiftY=match?.dy??0;
 const shiftedStart={x:ends[0].x+shiftX,y:ends[0].y+shiftY};
 // Keep actual joints first, and show alignment if that joint also lines up.
 const alignment=parallelWallGuide(shiftedStart,axis,length,parallelWalls,match?1e-6:radius);
 if(alignment&&!match){shiftX+=alignment.dx;shiftY+=alignment.dy}
 Object.assign(wall,{x:ends[0].x+shiftX,y:ends[0].y+shiftY,u:ends[1].x+shiftX,v:ends[1].y+shiftY});
 return {joint:match,alignment:alignment?.guide};
}
function finishLine(end){
 if(!start||Math.hypot(end.x-start.x,end.y-start.y)<3)return;
 const segment={...start,u:end.x,v:end.y};
 if(tool==='pencil')segment.flatEnds=true;
 if(tool==='measure')measurement=segment;
 else if(tool==='curve')arcChord={start:{...start},end:{...end}};
 else if(tool==='circle')addShape(circularPoints(start.x,start.y,Math.hypot(end.x-start.x,end.y-start.y),0,2*Math.PI));
 else {
  if(tool==='room'&&(Math.abs(end.x-start.x)<3||Math.abs(end.y-start.y)<3))return;
  const before=snapshot();
  const segments=tool==='room'?roomWalls(start,end):[segment];
  const walls=segments.map(w=>({...w,...drawingStyle(),id:uid('w')}));
  plan().walls.push(...walls);
  selected=tool==='room'?null:walls[0].id;
  checkpoint(before);
 }
 start=null;
 hover=null;
 guideAxis=null;
}
function openItemMenu(x,y,rotate=false){
 $('#rotateWall').hidden=!rotate;
 showDropdown($('#lineMenu'),x,y);
}
map.oncontextmenu=e=>{
 const id=targetAt(e.target);
 if(!id)return;
 const wall=plan().walls.find(w=>w.id===id);
 if(!wall)return;
 e.preventDefault();
 resetPointer();
 selected=id;
 tool='select';
 render();
 openItemMenu(e.clientX,e.clientY,true);
};
function targetAt(target){
 return target.closest('[data-item]')?.dataset.item||target.closest('[data-wall]')?.dataset.wall||null;
}
map.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary||gesture)return;
 $('#lineMenu').hidePopover();
 measuredLine=null;
 const handle=e.target.closest('[data-rotate-end]')?.dataset.rotateEnd;
 const target=targetAt(e.target),p=coords(e);
 const halo=e.target.closest('[data-coverage]')?.dataset.coverage;
 e.preventDefault();
 map.focus({preventScroll:true});
 map.setPointerCapture(e.pointerId);
 if(handle&&picked()&&'u' in picked()){
  const wall=picked();
  const pivot=handle==='start'?{x:wall.u,y:wall.v}:{x:wall.x,y:wall.y};
  gesture={kind:'rotate-wall',before:snapshot(),original:{...wall},pivot,length:Math.hypot(wall.u-wall.x,wall.v-wall.y),handle,
   attachments:plan().items.filter(item=>item.mount?.wallId===wall.id).map(item=>({id:item.id,angle:item.angle}))};
 } else {
  rotatingWall=null;
 }
 if(gesture?.kind==='rotate-wall'){
  renderScene();
  return;
 }
 if(tool==='text'){
  addText(p);
  return;
 } else if(tool==='curve'&&arcChord){
  hover=p;
  gesture={kind:'bend'};
 } else if(isEraser()){
  selected=null;
  coverageOwner=null;
  selectedCoverage=null;
  gesture={kind:'erase',before:snapshot(),target,last:p,cx:e.clientX,cy:e.clientY,dragged:false};
  hover=p;
 } else if(tool==='window'){
  const second=Boolean(windowStart);
  $('#hint').textContent='';
  if(!second)windowStart=windowPoint(p)?.mount??null;
  hover=p;
  if(windowStart)gesture={kind:'window',second,cx:e.clientX,cy:e.clientY};
 } else if(placeables[tool]){
  hover=p;
  gesture={kind:'place'};
 } else if(lineTools.has(tool)){
  gesture={kind:'line',second:!!start,cx:e.clientX,cy:e.clientY};
  if(!start){measurement=null;selected=null;start=snap(p,false)}
  hover=snap(p,e.shiftKey);
 } else if(halo){
  selected=halo;
  if(selectedCoverage===halo){
   const camera=picked();
   gesture={kind:'rotate-camera',before:snapshot(),anchor:p,angle:camera.angle,bearing:bearing(camera,p)};
  }
  selectedCoverage=halo;
 } else {
  selectedCoverage=null;
  selected=target;
  const o=picked();
  coverageOwner=o&&(isCam(o.type)||o.type==='ap')?o.id:null;
  if(o&&!o.opening){
   gesture={kind:'move',before:snapshot(),anchor:p,original:{...o},line:'u' in o||o.type==='shape'};
  } else if(o?.opening)gesture={kind:'component-click'};
  else if(!target)gesture={kind:'pan',cx:e.clientX,cy:e.clientY,origin:{...center}};
 }
 render();
};
map.onpointermove=e=>{
 if(!e.isPrimary)return;
 const p=coords(e);
 if(gesture?.kind==='rotate-wall'){
  const wall=picked(),g=gesture;
  if(Math.hypot(p.x-g.pivot.x,p.y-g.pivot.y)<1/pixelsPerUnit)return;
  let angle=Math.atan2(p.y-g.pivot.y,p.x-g.pivot.x);
  if(e.shiftKey)angle=Math.round(angle/(Math.PI/12))*Math.PI/12;
  const end={x:g.pivot.x+Math.cos(angle)*g.length,y:g.pivot.y+Math.sin(angle)*g.length};
  if(g.handle==='start')Object.assign(wall,{x:end.x,y:end.y,u:g.pivot.x,v:g.pivot.y});
  else Object.assign(wall,{x:g.pivot.x,y:g.pivot.y,u:end.x,v:end.y});
  const delta=(Math.atan2(wall.v-wall.y,wall.u-wall.x)-Math.atan2(g.original.v-g.original.y,g.original.u-g.original.x))*180/Math.PI;
  for(const attachment of g.attachments){
   const item=plan().items.find(item=>item.id===attachment.id);
   Object.assign(item,mountPoint(wall,item.mount.t));
   item.angle=normalizeAngle(attachment.angle+delta);
  }
 } else if(gesture?.kind==='erase'){
  dragEraser(gesture,p,e);
  hover=p;
 } else if(isEraser()||(tool==='curve'&&arcChord))hover=p;
 else if(gesture?.kind==='rotate-camera'){
  const camera=picked();
  if(Math.hypot(p.x-gesture.anchor.x,p.y-gesture.anchor.y)*pixelsPerUnit<3&&!gesture.moved)return;
  gesture.moved=true;
  camera.angle=normalizeAngle(gesture.angle+bearing(camera,p)-gesture.bearing);
  $('#angle').value=camera.angle;
  $('#angleOut').textContent=fa(camera.angle)+'°';
 } else if(gesture?.kind==='move'){
  const o=picked(),{anchor,original}=gesture;
  if(!o)return;
  const dx=p.x-anchor.x,dy=p.y-anchor.y;
  if(!gesture.moved){
   if(Math.hypot(dx,dy)*pixelsPerUnit<3)return;
   gesture.moved=true;
  }
  if('u' in o){
   if(!gesture.moved&&Math.hypot(dx,dy)*pixelsPerUnit<3)return;
   gesture.moved=true;
   Object.assign(gesture,translateWall(o,original,dx,dy));
   for(const camera of plan().items){
    if(camera.mount?.wallId!==o.id)continue;
    Object.assign(camera,mountPoint(o,camera.mount.t));
   }
  } else if(o.type==='camera'){
   if(!gesture.moved&&Math.hypot(dx,dy)*pixelsPerUnit<3)return;
   gesture.moved=true;
   const mount=bulletMount(p,Infinity);
   if(!mount){
    Object.assign(o,original);
    gesture.joint=null;
   } else {
    const {x,y,mount:attachment}=mount;
    Object.assign(o,{x,y,mount:attachment});
    gesture.joint=mount;
   }
  } else {
   if(o.type==='door'&&Math.hypot(dx,dy)*pixelsPerUnit<3&&!gesture.moved)return;
   gesture.moved=true;
   o.x=original.x+dx;
   o.y=original.y+dy;
   if(o.type==='shape')for(const camera of plan().items){
    if(camera.mount?.wallId===o.id)Object.assign(camera,mountPoint(o,camera.mount.t));
   }
   if(o.type==='door'){
    const fit=findDoorFit(o);
    if(fit)Object.assign(o,fit);
    else delete o.gap;
   }
  }
 } else if(gesture?.kind==='pan'){
  center={x:gesture.origin.x-(e.clientX-gesture.cx)/pixelsPerUnit,y:gesture.origin.y-(e.clientY-gesture.cy)/pixelsPerUnit};
  updateViewport();
  return;
 } else if(tool==='measure'||lineTools.has(tool)&&start)hover=snap(p,e.shiftKey);
 else if(placeables[tool])hover=p;
 else return;
 renderScene();
};
map.onpointerup=e=>{
 if(!e.isPrimary)return;
 const g=gesture;
 if(g?.kind==='erase')dragEraser(g,coords(e),e);
 gesture=null;
 if(g?.kind==='erase'&&!g.dragged){
  selected=g.target;
  removeSelected();
  return;
 }
 if(g?.kind==='bend'&&arcChord){
  addShape(arcPoints(arcChord.start,arcChord.end,coords(e)));
  arcChord=null;
  hover=null;
 }
 if(g?.before)checkpoint(g.before);

 if(g?.kind==='line'&&(g.second||Math.hypot(e.clientX-g.cx,e.clientY-g.cy)>5))finishLine(snap(coords(e),e.shiftKey));
 if(g?.kind==='window'&&(g.second||Math.hypot(e.clientX-g.cx,e.clientY-g.cy)>5))finishWindow(coords(e));
 if(g?.kind==='place'){place(tool,coords(e));return}
 render();
};
map.onpointercancel=()=>{resetPointer();render()};
map.onpointerleave=()=>{if(!gesture&&(placeables[tool]||isEraser()||tool==='measure')){if(tool!=='measure'||!start)hover=null;measureGuide=null;renderScene()}};

function onCanvas(e){
 return document.elementFromPoint(e.clientX,e.clientY)?.closest('#map')===map;
}
designTools.onpointerdown=palette.onpointerdown=e=>{
 const b=e.target.closest('[data-kind]');
 if(!b||e.button!==0||!e.isPrimary)return;
 e.currentTarget.setPointerCapture(e.pointerId);
 libraryDrag={kind:b.dataset.kind,startX:e.clientX,startY:e.clientY,active:false};
};
designTools.onpointermove=palette.onpointermove=e=>{
 const d=libraryDrag;
 if(!d)return;
 if(!d.active&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<6)return;
 if(!d.active){
  resetPointer();
  d.active=true;
  d.tag=document.createElement('span');
  d.tag.className='dragtag';
  d.tag.textContent=placeables[d.kind][0];
  document.body.append(d.tag);
  status();
 }
 d.tag.style.left=e.clientX+'px';
 d.tag.style.top=e.clientY+'px';
 const inside=onCanvas(e);
 canvas.classList.toggle('dropping',inside);
 hover=inside?coords(e):null;
 renderScene();
};
function clearLibraryDrag(){
 const d=libraryDrag;
 libraryDrag=null;
 d?.tag?.remove();
 canvas.classList.remove('dropping');
 if(d?.active){hover=null;status();renderScene()}
 return d;
}
designTools.onpointerup=palette.onpointerup=e=>{
 const d=clearLibraryDrag();
 if(d?.active){if(onCanvas(e))place(d.kind,coords(e));return}
 const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-kind]');
 if(d&&b?.dataset.kind===d.kind)choose(d.kind);
};
designTools.onpointercancel=palette.onpointercancel=clearLibraryDrag;
designTools.onclick=palette.onclick=e=>{
 const button=e.target.closest('.tile');
 if(!button)return;
 if(button.dataset.tool)choose(button.dataset.tool);
 // Pointer-based placement starts on pointerup to distinguish a drag from a click.
 else if(e.detail===0)choose(button.dataset.kind);
};

function toggleExpanded(force){
 const expanded=studio.classList.toggle('expanded',force);
 studio.classList.remove('show-panel');
 document.body.classList.toggle('immersive',expanded);
 $('#panel').setAttribute('aria-expanded','false');
 $('#expand').innerHTML=icon(expanded?'collapse':'expand');
 $('#expand').setAttribute('aria-pressed',expanded);
 $('#expand').setAttribute('aria-label',expanded?'خروج از تمام‌صفحه':'تمام‌صفحه');
 $('#expand').title=expanded?'Exit Full Screen':'Full Screen';

 renderScene();
}
function togglePanel(){
 const shown=studio.classList.toggle('show-panel');
 $('#panel').setAttribute('aria-expanded',shown);
}
function changeZoom(step,anchor=center){
 const next=Math.max(0,Math.min(zoomLevels.length-1,zoomIndex+step));
 if(next===zoomIndex)return;
 const ratio=zoomLevels[zoomIndex]/zoomLevels[next];
 center={
  x:anchor.x+(center.x-anchor.x)*ratio,
  y:anchor.y+(center.y-anchor.y)*ratio,
 };
 zoomIndex=next;
 renderScene();
}
$('#zoomIn').onclick=()=>changeZoom(1);
$('#zoomOut').onclick=()=>changeZoom(-1);
canvas.addEventListener('wheel',e=>{
 if(!e.deltaY&&(e.ctrlKey||!e.deltaX))return;
 e.preventDefault();
 if(gesture||libraryDrag)return;
 if(e.ctrlKey){
  changeZoom(e.deltaY<0?1:-1,coords(e));
  return;
 }

 const page=e.deltaMode===WheelEvent.DOM_DELTA_PAGE;
 const line=e.deltaMode===WheelEvent.DOM_DELTA_LINE;
 const horizontal=e.altKey?(e.deltaY||e.deltaX):e.deltaX;
 const vertical=e.altKey?0:e.deltaY;
 const dx=horizontal*(page?map.clientWidth:line?16:1)/pixelsPerUnit;
 const dy=vertical*(page?map.clientHeight:line?16:1)/pixelsPerUnit;
 center={x:center.x+dx,y:center.y+dy};
 if(start||placeables[tool]||tool==='measure'||isEraser()){
  const p=coords(e);
  const position={x:p.x+dx,y:p.y+dy};
  hover=start||tool==='measure'?snap(position,e.shiftKey):position;
  renderScene();
 } else updateViewport();
},{passive:false});
$('#fit').onclick=()=>{zoomIndex=zoomLevels.indexOf(1);center={...origin};renderScene()};
$('#expand').onclick=()=>toggleExpanded(!studio.classList.contains('expanded'));
$('#panel').onclick=togglePanel;
$('#category').onchange=$('#officeGroup').onchange=()=>{choose('select');renderPalette()};
$('#undo').innerHTML=icon('undo');
$('#redo').innerHTML=icon('redo');
let saveToastTimer;
$('#save').onclick=async()=>{
 const saved=await persist();
 const toast=$('#saveToast');
 toast.textContent=saved?'پلان روی سرور ذخیره شد.':savedText();
 toast.hidden=false;
 clearTimeout(saveToastTimer);
 saveToastTimer=setTimeout(()=>{toast.hidden=true},3000);
};
$('#undo').onclick=()=>travel(true);
$('#redo').onclick=()=>travel(false);
document.addEventListener('nodra:theme',render);
function openPlan(id){
 resetPointer();
 floor=id;
 locks();
 window.preference({last_plan_id:meta[id].plan_id});
 setFloorLabel(id);
 renderFloorOptions();
 selected=null;
 tool='select';
 zoomIndex=zoomLevels.indexOf(1);
 center={...origin};
 render();
}
function renderPlanList(){
 $('#planList').replaceChildren();
 for(const id of Object.keys(data))appendPlanRow(id);
}
function appendPlanRow(id=null){
 const list=$('#planList');
  const row=document.createElement('form');
  row.className='planRow';
  function locationInput(label,value){
   const input=document.createElement('input');
   input.placeholder=label;
   input.setAttribute('aria-label',label);
   input.maxLength=60;
   input.required=true;
   input.value=value;
   return input;
  }
  const building=locationInput('نام ساختمان',buildingOf(id??floor));
  const storey=locationInput('نام طبقه',storeyOf(id??floor));
  storey.oninput=()=>storey.setCustomValidity('');
  const save=document.createElement('button');
  save.className='planSave';
  save.textContent='ذخیره پلان';
  save.title='Save Plan';
  row.onsubmit=async e=>{
   e.preventDefault();
   const value=id===null?storey.value.trim():floorName(id);
   if(!building.value.trim()||!storey.value.trim())return;
   const key=id??uid('plan');
   const previous=data[key];
   data[key]={...(previous??blank()),name:value,building:building.value.trim(),storey:storey.value.trim()};
   save.disabled=true;
   const stored=await persist(key);
   save.disabled=false;
   if(!stored){
    if(previous)data[key]=previous;
    else delete data[key];
    storey.setCustomValidity(errors.get(key)||'امکان ذخیره وجود ندارد.');
    if(!previous){errors.delete(key);window.unsaved=Boolean(saving||errors.size);status()}
    storey.reportValidity();
    return;
   }
   id=key;
   updateActions();
   if(id===floor)setFloorLabel(id);
   renderFloorOptions();
  };
  for(const [title,input] of [['ساختمان',building],['طبقه',storey]]){
   const label=document.createElement('label');
   label.textContent=title;
   label.append(input);
   row.append(label);
  }
  if(id&&!meta[id].editable)save.hidden=save.disabled=true;
  if(!session.create||save.disabled)building.readOnly=storey.readOnly=true;
  const actions=document.createElement('div');
  actions.className='planRowActions';
  actions.append(save);
  function updateActions(){
   actions.querySelectorAll('a,.iconDanger').forEach(control=>control.remove());
   if(!id)return;
   if(meta[id].downloadable){
    const download=document.createElement('a');
    download.className='square planDownload';
    download.href='/api/plan-export/'+meta[id].plan_id;
    download.setAttribute('download','');
    download.setAttribute('aria-label','دانلود پلان');
    download.title='دانلود پلان';
    download.innerHTML='<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>';
    actions.append(download);
   }
   if(meta[id].removable){
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='square iconDanger';
    remove.setAttribute('aria-label','حذف پلان');
    remove.title='حذف پلان';
    remove.innerHTML=icon('trash');
    remove.onclick=async()=>{
     if(window.unsaved||!confirm('این پلان از فهرست حذف شود؟'))return;
     try{await api('remove',{id:meta[id].plan_id,version:meta[id].version});location.reload()}
     catch(error){alert(error.message)}
    };
    actions.append(remove);
   }
  }
  updateActions();
  row.append(actions);
  list.append(row);
  if(id===null)storey.focus();
}
function setFloorLabel(id){
 $('#buildingLabel').textContent=buildingOf(id);
 $('#buildingLabel').toggleAttribute('data-user-content',data[id].building!==undefined);
 $('#storeyLabel').textContent=storeyOf(id)===floorName(id)?'':storeyOf(id);
 $('#storeyLabel').setAttribute('data-user-content','');
 $('#storeyDivider').hidden=storeyOf(id)===floorName(id);
 const label=$('#levelname');
 label.toggleAttribute('data-user-content',data[id].name!==undefined);
 label.textContent=floorName(id);
}
function renderFloorOptions(){
 const select=$('#floor');
 select.replaceChildren(...Object.keys(data).map(id=>{
  const option=new Option(data[id].building||data[id].storey?[buildingOf(id),storeyOf(id)].join(" / "):floorName(id),id);
  option.toggleAttribute('data-user-content',data[id].name!==undefined);
  return option;
 }));
 select.value=floor;
}
$('#floor').onchange=e=>openPlan(e.target.value);
$('#managePlans').onclick=()=>{renderPlanList();$('#plansDialog').showModal()};
$('#addPlan').onclick=()=>appendPlanRow();
const archiveStatus=message=>{$('#archiveStatus').textContent=message};
$('#restoreArchive').textContent='ورود پشتیبان به‌عنوان پلان جدید';
$('#restoreArchive').onclick=()=>$('#archiveFile').click();
async function importPlans(plans){
 if(!session.create||window.unsaved)throw Error('ابتدا تغییرات در حال ذخیره را بررسی کنید.');
 const changes=Object.entries(plans).map(([key,document])=>({key:uid('plan'),version:0,document:{...document,name:document.name??floorNames[key]??key,storey:document.storey??floorNames[key]??key}}));
 await api('plans',{changes});
 location.reload();
}
$('#archiveFile').onchange=async event=>{
 const file=event.target.files[0];
 event.target.value='';
 if(!file)return;
 try{await importPlans((await readArchive(file)).plans)}
 catch(error){archiveStatus(error.message)}
};
window.addEventListener('keydown',e=>{
 if(document.querySelector('dialog.portal[open]')||!meta[floor].editable)return;
 if($('#plansDialog').open||document.querySelector('.camera3d[open]'))return;
 if(e.key==='Escape'){
  if(libraryDrag){clearLibraryDrag();return}
  if(start||gesture||measurement||arcChord||rotatingWall||placeables[tool])choose('select');
  else if(selectedCoverage){selectedCoverage=null;render()}
  else if(studio.classList.contains('expanded'))toggleExpanded(false);
  return;
 }
 if(e.target.matches('input,select,textarea')||e.target.isContentEditable)return;
 if(!gesture&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&(e.code==='KeyR'||e.key.toLowerCase()==='r')&&picked()?.type==='door'){
  e.preventDefault();
  if(!e.repeat)$(e.altKey?'#rotate':'#mirrorDoor')?.click();
  return;
 }
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();travel(!e.shiftKey)}
 else if(e.key==='Delete')removeSelected();
});
new ResizeObserver(renderScene).observe(map);
locks();
setFloorLabel(floor);
renderFloorOptions();
$('#rotateWall').onclick=()=>{rotatingWall=selected;$('#lineMenu').hidePopover();renderScene()};
$('#measureLine').onclick=()=>{measuredLine=selected;$('#lineMenu').hidePopover();renderScene()};
$('#deleteLine').onclick=()=>{$('#lineMenu').hidePopover();removeSelected()};
renderPalette();
render();

function addShape(points){
 const before=snapshot();
 const [x,y]=points[0];
 plan().items.push({id:uid('shape'),type:'shape',x,y,points:points.map(([u,v])=>[u-x,v-y]),...drawingStyle()});
 checkpoint(before);
}
function addText(point){
 const before=snapshot();
 const text={id:uid('text'),type:'text',...point,text:'متن',fontSize:18,color:'',bold:false,italic:false,underline:false};
 plan().items.push(text);
 selected=text.id;
 tool='hand';
 checkpoint(before);
 render();
 $('#annotationText').select();
}
function renderAnnotationInspector(host,item){
 host.innerHTML='<div class="selected"><strong>'+(item.type==='text'?'متن':'خط منحنی')+'</strong><button id="remove" class="square" title="Delete" aria-label="حذف از پلان">'+icon('trash')+'</button></div>';
 $('#remove').onclick=removeSelected;
 if(item.type!=='text')return;
 host.insertAdjacentHTML('beforeend','<div class="annotationFields"><label>محتوا<textarea id="annotationText" maxlength="400"></textarea></label><label>اندازه <input id="annotationSize" type="number" min="8" max="120" step="1"></label><label>رنگ <input id="annotationColor" type="color"></label><label><input id="annotationBold" type="checkbox"> پررنگ</label><label><input id="annotationItalic" type="checkbox"> مورب</label><label><input id="annotationUnderline" type="checkbox"> زیرخط‌دار</label></div>');
 for(const [id,property] of [['Text','text'],['Size','fontSize'],['Color','color'],['Bold','bold'],['Italic','italic'],['Underline','underline']]){
  const control=$('#annotation'+id);
  const isCheckbox=control.type==='checkbox';
  if(isCheckbox)control.checked=item[property];
  else control.value=item[property]||(id==='Color'?(document.body.classList.contains('light')?'#243b43':'#e2eeee'):'');
  control.onchange=()=>{
   const value=isCheckbox?control.checked:id==='Size'?control.valueAsNumber:control.value;
   if(!control.checkValidity()||(id==='Size'&&!Number.isFinite(value))||(id==='Text'&&!value.trim())){
    control.value=item[property];
    return;
   }
   const before=snapshot();
   item[property]=value;
   checkpoint(before);
   renderScene();
  };
 }
}
function drawingStyle(){
 const {line_width,line_color}=session.prefs;
 return {strokeWidth:Number(line_width??18.7)*UNIT/100,...(line_color?{color:line_color}:{})};
}
function isEraser(){return tool==='erase'}
function showDropdown(popup,x,y){
 popup.showPopover();
 popup.style.top=Math.max(8,Math.min(y,innerHeight-popup.offsetHeight-8))+'px';
 popup.style.left=Math.max(8,Math.min(x,innerWidth-popup.offsetWidth-8))+'px';
}
function renderBrushInspector(host){
 const field={id:'brushSize',label:'اندازه پاک کن',min:.1,max:3,step:.1,unit:' متر'};
 host.innerHTML=sliderMarkup(field,brushSize);
 bindSlider(field,value=>{brushSize=value});
}
function splitWall(wall,intervals){
 const parts=intervals.map(([from,to])=>({from,to,wall:{...wall,...wallSpan(wall,{from,to}),id:uid('w'),flatEnds:true}}));
 const relative=(t,part)=>(t-part.from)/(part.to-part.from);
 for(const part of parts){
  part.wall.glazing=wallGlazing(plan(),wall).flatMap(([a,b])=>{
   const from=Math.max(a,part.from),to=Math.min(b,part.to);
   return from<to?[[relative(from,part),relative(to,part)]]:[];
  });
 }
 reparentAttachments(wall.id,parts);
 return parts.map(part=>part.wall);
}
function reparentAttachments(id,parts){
 const relative=(t,part)=>(t-part.from)/(part.to-part.from);
 plan().items=plan().items.flatMap(item=>{
  if(item.opening?.wallId===id){
   return parts.flatMap(part=>{
    const from=Math.max(item.opening.from,part.from),to=Math.min(item.opening.to,part.to);
    return from<to?[{...item,id:uid('i'),opening:{wallId:part.wall.id,from:relative(from,part),to:relative(to,part)}}]:[];
   });
  }
  if(item.mount?.wallId===id){
   const part=parts.find(part=>item.mount.t>=part.from&&item.mount.t<=part.to);
   if(part)item.mount={...item.mount,wallId:part.wall.id,t:relative(item.mount.t,part)};
   else delete item.mount;
  }
  return [item];
 });
}
function eraseShape(item,point,radius){
 const groups=[];
 let cut=false;
 for(const edge of hostEdges(item)){
  const intervals=segmentOutsideBrush(edge,point,radius);
  if(intervals.length!==1||intervals[0][0]!==0||intervals[0][1]!==1)cut=true;
  for(const [from,to] of intervals){
   const segment=wallSpan(edge,{from,to});
   const a=edge.from+from*(edge.to-edge.from),b=edge.from+to*(edge.to-edge.from);
   const last=groups.at(-1);
   if(last&&Math.abs(last.to-a)<1e-9){
    last.points.push([segment.u-item.x,segment.v-item.y]);
    last.to=b;
   } else groups.push({from:a,to:b,points:[[segment.x-item.x,segment.y-item.y],[segment.u-item.x,segment.v-item.y]]});
  }
 }
 return cut?groups.map(({from,to,points})=>({from,to,wall:{...item,id:uid('shape'),points}})):null;
}
function eraseNear(point){
 const radius=brushSize*UNIT/2;
 plan().walls=plan().walls.flatMap(wall=>{
  const intervals=segmentOutsideBrush(wall,point,radius);
  return intervals.length===1&&intervals[0][0]===0&&intervals[0][1]===1?[wall]:splitWall(wall,intervals);
 });
 const splits=new Map();
 plan().items=plan().items.flatMap(item=>{
  const parts=item.type==='shape'?eraseShape(item,point,radius):null;
  if(!parts)return [item];
  splits.set(item.id,parts);
  return parts.map(part=>part.wall);
 });
 for(const [id,parts] of splits)reparentAttachments(id,parts);
}
function dragEraser(eraser,point,event){
 if(!eraser.dragged){
  if(Math.hypot(event.clientX-eraser.cx,event.clientY-eraser.cy)<4)return;
  eraser.dragged=true;
  eraseNear(eraser.last);
 }
 const last=eraser.last;
 const dx=point.x-last.x,dy=point.y-last.y;
 if(!dx&&!dy)return;
 const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/(brushSize*UNIT/4)));
 for(let i=1;i<=steps;i++)eraseNear({x:last.x+dx*i/steps,y:last.y+dy*i/steps});
 eraser.last=point;
}
