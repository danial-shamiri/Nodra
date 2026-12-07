localizeStatic();

const cams=[];
const f=n=>language==='en'?String(n):String(n).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);const id=i=>'CH–'+String(companies.find(c=>c.channels.includes(i)).channels.indexOf(i)+1).padStart(2,'0');
const mapCount=(count,label)=>f(count)+' '+t(label)+(language==='en'&&count!==1?'s':'');
const mk=(parent,cl)=>{const b=document.createElement('button');b.className=cl;parent.appendChild(b);return b};
let selected=0,animationTime=0,last,paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
const companies=[];
const pan={x:0,y:0};
let drag=null;
let mapOrigin={x:0,z:.42};
let labels=[],nodes=[],active=null,zoom=0,center=null,motion=null;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
function clearLabels(){labels.forEach(b=>b.remove());labels=[];nodes=[]}
function showNodes(){
 clearLabels();
 nodes=active===null?companies.map((c,i)=>({x:c.x,z:c.z,name:c.name,sub:mapCount(c.channels.length,'دوربین'),company:i})):
 companies[active].channels.map((ci,k)=>({x:center.x+(k?.24:-.24),z:center.z+(k?.12:-.12),name:cams[ci][1],sub:cams[ci][0]+' · '+id(ci),camera:ci}));
 nodes.forEach(n=>{const b=mk(map,'label');b.textContent=n.name;if(n.camera!==undefined&&nodes.length>8){b.classList.add('pin');b.textContent=id(n.camera);b.title=n.name+' · '+t(cams[n.camera][2]);b.setAttribute('aria-label',n.name+'، '+id(n.camera)+'، '+t(cams[n.camera][2]));}if(n.camera!==undefined)b.dataset.status=cams[n.camera][2];const sub=document.createElement('small');sub.textContent=n.sub;b.append(sub);b.onclick=()=>n.company!==undefined?enter(n.company):select(n.camera);labels.push(b)});
 if(active===null){details.textContent=mapCount(companies.length,'رکوردر')+'　 ·　 '+mapCount(cams.length,'دوربین');mapTitle.textContent=t('نقشهٔ رکوردرها')}
 else{mapTitle.textContent=center.name+'　·　'+mapCount(center.channels.length,'دوربین');select(center.channels[0])}
}
function safe(v){return String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")}
function select(i){
 needsDraw=true;selected=i;
 const [recorder,name,status,ip,ping,mac,video]=cams[i];
 labels.forEach((b,j)=>b.setAttribute('aria-pressed',nodes[j].camera===i));
 const style={سالم:'ok',هشدار:'warn',قطع:'down'}[status]||'mut';
 details.innerHTML='<b>'+safe(name)+'</b><span>'+safe(recorder)+'　/　'+id(i)+'</span>'+
  (ip?'<bdi dir="ltr">IP '+safe(ip)+'</bdi><bdi dir="ltr">MAC '+safe(mac||'—')+'</bdi>':'')+
  '<span class="'+style+'">'+(ping?'Ping '+t(pingLabel(ping)):t(status))+'　·　'+t(videoLabel(video))+'</span>';
}
function enter(i){if(motion)return;center=companies[i];active=i;transition(1)}
function transition(target){releaseHover();clearLabels();back.disabled=true;details.textContent=target?t('ورود به')+' '+center.name:t('بازگشت به نمای رکوردرها');motion={start:performance.now(),from:zoom,offsetX:pan.x,offsetY:pan.y,target};if(reduced)advance(motion.start+1000)}
function advance(now){if(!motion)return;const u=Math.min(1,Math.max(0,(now-motion.start)/850));const e=u*u*(3-2*u);pan.x=motion.offsetX*(1-e);pan.y=motion.offsetY*(1-e);zoom=motion.from+(motion.target-motion.from)*e;if(u===1){if(!motion.target){active=null;center=null}motion=null;back.hidden=active===null;back.disabled=false;showNodes();labels[0]?.focus({preventScroll:true})}}
back.onclick=()=>{if(!motion&&active!==null)transition(0)};
let w=0,h=0;const tau=2*Math.PI;
const ground=terrain.getContext('2d');
const overlay=document.getElementById('markers');
const ink=overlay.getContext('2d');
let previousGround=null,needsDraw=true;
const hover={x:0,y:0,targetX:0,targetY:0,strength:0,inside:false};
let fullGround=true, mesh=null;
function trackHover(event){
 if(event.pointerType==='touch'||drag||paused||motion)return;
 const rect=map.getBoundingClientRect();
 hover.targetX=event.clientX-rect.left;
 hover.targetY=event.clientY-rect.top;
 if(hover.strength===0){hover.x=hover.targetX;hover.y=hover.targetY}
 hover.inside=true;
}
function releaseHover(){hover.inside=false}
map.addEventListener('pointerenter',trackHover);
map.addEventListener('pointermove',trackHover);
map.addEventListener('pointerleave',releaseHover);
map.addEventListener('pointercancel',releaseHover);
window.addEventListener('blur',releaseHover);
function easeHover(dt){
 const follow=1-Math.exp(-dt/.10);
 hover.x+=(hover.targetX-hover.x)*follow;
 hover.y+=(hover.targetY-hover.y)*follow;
 const target=hover.inside&&!drag&&!motion?1:0;
 hover.strength+=(target-hover.strength)*(1-Math.exp(-dt/(target?.16:.26)));
 if(!target&&hover.strength<.001)hover.strength=0;
}
function lift(x,y){
 if(!hover.strength)return 0;
 const radius=Math.min(145,w*.30),dx=(x-hover.x)/radius,dy=(y-hover.y)/(radius*.8);
 const k=1-dx*dx-dy*dy;
 return k>0?Math.min(32,h*.075)*hover.strength*k*k*k:0;
}
function height(x,z,p){
 return .026*Math.sin(x*5.2+z*3+.25*Math.sin(p))+.015*Math.cos(x*7-z*5+.20*Math.cos(p))+.032*Math.exp(-((x+.48)**2/.19+(z-.28)**2/.12));
}
// Keep each channel in the same place when the company is reopened.
let scatterCache=null;
function scatteredPositions(count){
 const key=[w,h,count,active].join('/');
 if(scatterCache?.key===key)return scatterCache.points;
 let seed=8129+count*13+active;
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 const points=[];
 const spanX=Math.max(300,w-80),spanY=Math.max(h-104,count*2550/spanX);
 for(let i=0;i<count;i++){
  let best,score=-1;
  for(let trial=0;trial<180;trial++){
   const x=(random()-.5)*spanX,y=(random()-.5)*spanY;
   let clearance=Infinity;
   for(const other of points){
    clearance=Math.min(clearance,Math.max(Math.abs(x-other.x)/57,Math.abs(y-other.y)/39));
   }
   if(clearance>score){best={x,y};score=clearance}
   if(!points.length)break;
  }
  points.push(best);
 }
 scatterCache={key,points};return points;
}
function draw(s){
 if(!w)return;
 const phase=s*tau/8, scale=1+.68*zoom;
 const originX=mapOrigin.x+(center?center.x-mapOrigin.x:0)*zoom;
 const originZ=mapOrigin.z+(center?center.z-mapOrigin.z:0)*zoom;
 const sx=w*.48*scale, sy=h*.65*scale;
 const baseX=w*.5+pan.x,baseY=h*.50+pan.y;
 function project(x,z){
  return [baseX+sx*(x-originX+.18*(z-originZ)),baseY+sy*(z-originZ)-h*scale*height(x,z,phase)];
 }
 // The relief moves slowly. Refresh it separately from the interactive pins.
 const tick=Math.floor(s*12);
 if(!previousGround || previousGround.tick!==tick || previousGround.baseX!==baseX ||
    previousGround.baseY!==baseY || previousGround.zoom!==zoom){
  previousGround={tick,baseX,baseY,zoom};
 // Cache the projected mesh. Hover only offsets already projected vertices.
 const step=.065,zStart=Math.floor((originZ-baseY/sy-.23)/step)*step;
 const zEnd=originZ+(h-baseY)/sy+.23;
 const xStart=Math.floor((originX-baseX/sx-.18*(zEnd-originZ)-.16)/step)*step;
 const xEnd=originX+(w-baseX)/sx-.18*(zStart-originZ)+.16;
 const cols=Math.ceil((xEnd-xStart)/step)+1,rows=Math.ceil((zEnd-zStart)/step)+1;
 if(!mesh||mesh.cols!==cols||mesh.rows!==rows){
  mesh={cols,rows,x:new Float32Array(cols*rows),y:new Float32Array(cols*rows),offsetY:new Float32Array(cols*rows)};
 }
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
  const i=r*cols+c, worldX=xStart+c*step,worldZ=zStart+r*step;
  mesh.x[i]=baseX+sx*(worldX-originX+.18*(worldZ-originZ));
  mesh.y[i]=baseY+sy*(worldZ-originZ)-h*scale*height(worldX,worldZ,phase);
 }
 fullGround=true;
 }
 if(fullGround||hover.strength){
  ground.fillStyle='#0a1e20';ground.fillRect(0,0,w,h);
  const {cols,rows,x,y,offsetY}=mesh;
  for(let i=0;i<y.length;i++)offsetY[i]=y[i]-lift(x[i],y[i]);
  ground.lineWidth=.72;
  for(const horizontal of [true,false]){
   ground.beginPath();
   const lines=horizontal?rows:cols, count=horizontal?cols:rows,stride=horizontal?1:cols;
   for(let line=0;line<lines;line++){
    let i=horizontal?line*cols:line;
    ground.moveTo(x[i],offsetY[i]);
    for(let n=1;n<count;n++){i+=stride;ground.lineTo(x[i],offsetY[i])}
   }
   ground.strokeStyle=horizontal?'#245650':'#193f3c';ground.stroke();
  }
  fullGround=hover.strength>0;
 }
 ink.clearRect(0,0,w,h);
 const dense=nodes.length>8;
 const locations=dense?scatteredPositions(nodes.length):null;
 const points=nodes.map((n,i)=>{
  if(!dense)return project(n.x,n.z);
  const {x,y}=locations[i];
  const z=center.z+y/sy;
  return project(center.x+x/sx-.18*(z-center.z),z);
 });
 points.forEach(pt=>{pt[1]-=lift(pt[0],pt[1])});
 if(!dense){
  ink.beginPath();points.forEach(([x,y],i)=>i?ink.lineTo(x,y):ink.moveTo(x,y));
  if(points.length>2)ink.closePath();ink.strokeStyle='#57b9a780';ink.stroke();
 }
 points.forEach(([x,y],i)=>{
  const n=nodes[i],label=labels[i],offset=dense?7:18;
  const tx=x+Math.sin(phase+i)*(dense?1.2:3),ty=y-offset+Math.sin(phase+i)*2;
  label.style.transform='translate3d('+tx.toFixed(2)+'px,'+ty.toFixed(2)+'px,0) translate(-50%,-100%)';
  ink.beginPath();ink.moveTo(x,y);ink.lineTo(tx,ty);ink.strokeStyle='#81d8c6';ink.stroke();
  const status=cams[n.camera]?.[2];
  ink.fillStyle=status==='قطع'?'#ff6b70':status==='هشدار'?'#f5a54e':'#8af5d9';
  ink.beginPath();ink.arc(x,y,3,0,tau);ink.fill();
  if(n.camera===selected){ink.beginPath();ink.ellipse(x,y,8,4,0,0,tau);ink.stroke()}
 });
}

map.addEventListener('pointerdown',e=>{
 if(e.button!==0||motion||e.target.closest('button'))return;
 releaseHover();drag={id:e.pointerId,x:e.clientX,y:e.clientY,px:pan.x,py:pan.y};
 if(map.hasPointerCapture(e.pointerId)||e.isTrusted)map.setPointerCapture(e.pointerId);map.classList.add('dragging');
});
map.addEventListener('pointermove',e=>{
 if(!drag||e.pointerId!==drag.id)return;
 pan.x=drag.px+e.clientX-drag.x;pan.y=drag.py+e.clientY-drag.y;needsDraw=true;
});
function endDrag(e){if(drag?.id===e.pointerId){drag=null;map.classList.remove('dragging')}}
for(const type of ['pointerup','pointercancel','lostpointercapture'])map.addEventListener(type,endDrag);
function resize(){w=map.clientWidth;h=map.clientHeight;let d=Math.min(devicePixelRatio,2);for(const layer of [terrain,overlay]){layer.width=w*d;layer.height=h*d;layer.getContext('2d').setTransform(d,0,0,d,0,0)}previousGround=null;draw(animationTime)}
function frame(now){const dt=last==null?0:Math.min(.1,(now-last)/1000);last=now;if(!paused){animationTime+=dt;easeHover(dt)}const moving=!!motion;advance(now);if(!dashboard.hidden && (!paused||moving||needsDraw)){draw(animationTime);needsDraw=false}requestAnimationFrame(frame)}
showNodes();resize();new ResizeObserver(resize).observe(map);document.fonts.ready.then(resize);requestAnimationFrame(frame);
