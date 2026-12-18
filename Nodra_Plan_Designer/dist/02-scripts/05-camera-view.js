export function openCameraView(plan,camera,geometry,onSave){
 // Keep the mounting side independent of saved viewing direction.
 const mountSide=resolveMountSide(camera,geometry);
 const dialog=document.createElement('dialog');
 dialog.className='camera3d';
 dialog.innerHTML='<div class="dialogHead"><h2>نمای سه‌بعدی دوربین</h2><button class="square iconDanger" title="Close" aria-label="بستن">×</button></div><div class="camera3dStage"><canvas aria-label="نمای سه‌بعدی از محل دوربین"></canvas><span class="viewBadge">شبیه‌سازی از روی پلان</span></div><form class="viewControls"><label>ارتفاع سقف (متر)<input name="ceiling" type="number" min="2.4" max="10" step=".1" required></label><label>فاصله از سقف (متر)<input name="offset" type="number" min="0" max="2" step=".05" required></label><label>شیب رو به پایین (درجه)<input name="tilt" type="range" min="0" max="85" step="1"></label><label>جهت (درجه)<input name="angle" type="range" min="0" max="359" step="1"></label><output class="viewHeight"></output><button class="planSave" type="submit">ذخیره تنظیمات</button><span class="viewStatus" role="status"></span></form>';
 document.body.append(dialog);
 const canvas=dialog.querySelector('canvas'),form=dialog.querySelector('form');
 const field=name=>form.elements.namedItem(name);
 field('ceiling').value=plan.ceilingHeight??2.8;
 field('offset').value=camera.ceilingOffset??(camera.type==='dome'?0:.3);
 field('tilt').value=camera.tilt??20;
 field('angle').value=camera.angle;
 let renderer=null,frame=0,closed=false,drag=null;
 const observer=new ResizeObserver(schedule);
 const status=dialog.querySelector('.viewStatus');
 function settings(){
  return {ceiling:Number(field('ceiling').value),offset:Number(field('offset').value),tilt:Number(field('tilt').value),angle:Number(field('angle').value)};
 }
 function valid(){
  const s=settings();
  field('offset').setCustomValidity(s.offset>=s.ceiling?uiText('فاصله از سقف باید کمتر از ارتفاع سقف باشد.'):'');
  return form.checkValidity();
 }
 function draw(){
  frame=0;
  if(closed||!valid())return;
  const s=settings();
  dialog.querySelector('.viewHeight').textContent='ارتفاع نصب '+(s.ceiling-s.offset).toLocaleString('fa-IR',{maximumFractionDigits:2})+' متر';
  renderer?.render(s);
 }
 function schedule(){
  if(!closed&&!frame)frame=requestAnimationFrame(draw);
 }
 canvas.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary||drag)return;
  e.preventDefault();
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,angle:Number(field('angle').value),tilt:Number(field('tilt').value)};
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('looking');
 };
 canvas.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const horizontal=drag.angle+(e.clientX-drag.x)*.2;
  const vertical=drag.tilt+(e.clientY-drag.y)*.15;
  field('angle').value=(Math.round(horizontal)%360+360)%360;
  field('tilt').value=Math.round(Math.max(0,Math.min(85,vertical)));
  status.textContent='';
  schedule();
 };
 const stopLook=e=>{
  if(drag?.id!==e.pointerId)return;
  drag=null;
  canvas.classList.remove('looking');
 };
 canvas.onpointerup=stopLook;
 canvas.onpointercancel=stopLook;
 canvas.onlostpointercapture=stopLook;
 dialog.querySelector('.dialogHead button').onclick=()=>dialog.close();
 form.oninput=()=>{status.textContent='';schedule()};
 form.onsubmit=e=>{
  e.preventDefault();
  if(!valid())return;
  onSave({...settings(),mountSide});
  status.textContent='تنظیمات ذخیره شد.';
 };
 canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  status.textContent='نمای سه‌بعدی متوقف شد. پنجره را ببند و دوباره باز کن.';
 });
 dialog.addEventListener('close',()=>{
  closed=true;
  cancelAnimationFrame(frame);
  observer.disconnect();
  renderer?.dispose();
  dialog.remove();
 },{once:true});
 dialog.addEventListener('click',e=>{if(e.target===dialog){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()}});
 dialog.showModal();
 try{
  renderer=createRenderer(canvas,plan,camera,geometry);
  observer.observe(canvas);
  schedule();
 }catch(error){
  status.textContent='مرورگر نتوانست نمای سه‌بعدی را اجرا کند. شتاب‌دهی گرافیکی را بررسی کن.';
  console.error(error);
 }
}

function resolveMountSide(camera,geometry){
 if(!camera.mount)return undefined;
 if(camera.mount.side===1||camera.mount.side===-1)return camera.mount.side;
 const host=geometry.hosts.find(host=>host.id===camera.mount.wallId);
 const edge=host&&geometry.edges(host).find(edge=>camera.mount.t>=edge.from&&camera.mount.t<=edge.to);
 if(!edge)return undefined;
 const angle=(camera.angle??0)*Math.PI/180;
 return Math.sign(-(edge.v-edge.y)*Math.cos(angle)+(edge.u-edge.x)*Math.sin(angle))||1;
}

function safeLensPosition(camera,geometry){
 const heading=(camera.angle??0)*Math.PI/180;
 const forward={x:Math.cos(heading),y:Math.sin(heading)};
 const side=resolveMountSide(camera,geometry);
 const edges=geometry.hosts.flatMap(host=>geometry.edges(host).map(edge=>({...edge,hostId:host.id})));
 // 16 cm from the wall centre: 4 cm half-thickness, near plane, and clearance.
 const clearance=4.8,point={x:camera.x,y:camera.y};
 for(let pass=0;pass<16;pass++){
  let moved=false;
  for(const edge of edges){
   const dx=edge.u-edge.x,dy=edge.v-edge.y,length=Math.hypot(dx,dy);
   if(!length)continue;
   const t=Math.max(0,Math.min(1,((point.x-edge.x)*dx+(point.y-edge.y)*dy)/(length*length)));
   const x=edge.x+t*dx,y=edge.y+t*dy;
   const distance=Math.hypot(point.x-x,point.y-y);
   if(distance>=clearance-.00001)continue;
   let nx,ny;
   if(distance>.00001){nx=(point.x-x)/distance;ny=(point.y-y)/distance}
   else {
    nx=-dy/length;ny=dx/length;
    const sign=edge.hostId===camera.mount?.wallId&&side?side:(nx*forward.x+ny*forward.y<0?-1:1);
    nx*=sign;ny*=sign;
   }
   point.x=x+nx*clearance;point.y=y+ny*clearance;
   moved=true;
  }
  if(!moved)break;
 }
 return point;
}

function createRenderer(canvas,plan,camera,geometry){
 const palette=scenePalette();
 const lensPosition=safeLensPosition(camera,geometry);
 const gl=canvas.getContext('webgl',{antialias:true,alpha:false});
 if(!gl)throw new Error('WebGL unavailable');
 const vertex=compile(gl,gl.VERTEX_SHADER,
 'attribute vec3 p;attribute vec3 c;uniform vec3 eye;uniform vec3 forward;uniform vec3 right;uniform vec3 up;uniform vec2 lens;varying vec3 color;varying float depth;void main(){vec3 v=p-eye;float z=dot(v,forward);gl_Position=vec4(dot(v,right)/lens.x,dot(v,up)/lens.y,1.0006*z-0.06002,z);color=c;depth=z;}');
 const fragment=compile(gl,gl.FRAGMENT_SHADER,
 'precision mediump float;varying vec3 color;varying float depth;uniform vec3 fogColor;void main(){float fog=clamp(depth/80.0,0.0,0.45);gl_FragColor=vec4(mix(color,fogColor,fog),1.0);}');
 const program=gl.createProgram();
 gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 const buffer=gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
 for(const [name,offset] of [['p',0],['c',12]]){
  const location=gl.getAttribLocation(program,name);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location,3,gl.FLOAT,false,24,offset);
 }
 const uniforms=Object.fromEntries(['eye','forward','right','up','lens','fogColor'].map(name=>[name,gl.getUniformLocation(program,name)]));
 let cacheHeight=null,count=0;
 function render(s){
  if(cacheHeight!==s.ceiling){
   const mesh=buildMesh(plan,geometry,s.ceiling,palette);
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),gl.STATIC_DRAW);
   count=mesh.length/6;
   cacheHeight=s.ceiling;
  }
  const ratio=Math.min(devicePixelRatio||1,2);
  const width=Math.max(1,Math.round(canvas.clientWidth*ratio)),height=Math.max(1,Math.round(canvas.clientHeight*ratio));
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  gl.viewport(0,0,width,height);
  gl.uniform3fv(uniforms.fogColor,palette.background);
  gl.clearColor(...palette.background,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  const angle=s.angle*Math.PI/180,tilt=s.tilt*Math.PI/180;
  const forward=[Math.cos(angle)*Math.cos(tilt),Math.sin(angle)*Math.cos(tilt),-Math.sin(tilt)];
  const right=[-Math.sin(angle),Math.cos(angle),0];
  const up=[Math.cos(angle)*Math.sin(tilt),Math.sin(angle)*Math.sin(tilt),Math.cos(tilt)];
  // The lens stays on its mounting side when the viewing direction changes.
  gl.uniform3fv(uniforms.eye,[lensPosition.x/30,lensPosition.y/30,Math.min(s.ceiling-.08,s.ceiling-s.offset)]);
  gl.uniform3fv(uniforms.forward,forward);gl.uniform3fv(uniforms.right,right);gl.uniform3fv(uniforms.up,up);
  const horizontal=Math.tan(Math.max(10,Math.min(179,camera.fov))*Math.PI/360);
  gl.uniform2f(uniforms.lens,horizontal,horizontal/(width/height));
  gl.drawArrays(gl.TRIANGLES,0,count);
  canvas.dataset.rendered='true';
 }
 function dispose(){
  gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(vertex);gl.deleteShader(fragment);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
 }
 return {render,dispose};
}
function compile(gl,type,source){
 const shader=gl.createShader(type);
 gl.shaderSource(shader,source);gl.compileShader(shader);
 if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader));
 return shader;
}
function scenePalette(){
 const style=getComputedStyle(document.body);
 const rgb=key=>{
  const hex=style.getPropertyValue(key).trim();
  return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
 };
 const mix=(a,b,t)=>a.map((v,i)=>v*(1-t)+b[i]*t);
 const floor=rgb('--slab'),wall=rgb('--wall'),furniture=rgb('--furnfill');
 return {background:rgb('--canvas'),floor,wall:mix(wall,floor,.2),ceiling:mix(wall,floor,.35),
  grid:mix(floor,wall,.09),furniture:mix(furniture,rgb('--mint'),.16),
  door:mix(rgb('--tint'),wall,.24)};
}
function buildMesh(plan,g,height,palette){
 const mesh=[];
 function quad(a,b,c,d,color,normal=null){
  const u=b.map((v,i)=>v-a[i]),v=c.map((value,i)=>value-a[i]);
  const n=normal??[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const length=Math.hypot(...n)||1;
  const light=.78+.22*Math.abs((n[0]*.35+n[1]*-.4+n[2]*.85)/length);
  const shaded=color.map(value=>value*light);
  for(const p of [a,b,c,a,c,d])mesh.push(...p,...shaded);
 }
 function panel(edge,bottom,top,color){
  if(top<=bottom)return;
  const dx=edge.u-edge.x,dy=edge.v-edge.y,length=Math.hypot(dx,dy);
  box((edge.x+edge.u)/2,(edge.y+edge.v)/2,length,2.4,top-bottom,Math.atan2(dy,dx)*180/Math.PI,color,bottom);
 }
 function box(x,y,w,d,h,rotation,color,bottom=0){
  const a=rotation*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
  const bevel=Math.min(1.5,w*.2,d*.2,h*30*.2);
  if(w<=0||d<=0||h<=0)return;
  function ring(inset,z){
   const halfW=w/2-inset,halfD=d/2-inset;
   const radius=Math.max(.001,bevel-inset);
   const result=[];
   for(let corner=0;corner<4;corner++){
    const angle=corner*Math.PI/2;
    const cx=(corner===0||corner===3?1:-1)*(halfW-radius);
    const cy=(corner<2?1:-1)*(halfD-radius);
    for(let i=0;i<=4;i++){
     const theta=angle+i*Math.PI/8;
     const u=cx+Math.cos(theta)*radius,v=cy+Math.sin(theta)*radius;
     result.push([(x+u*cos-v*sin)/30,(y+u*sin+v*cos)/30,bottom+z]);
    }
   }
   return result;
  }
  const rings=[ring(0,0),ring(0,h-bevel/30)];
  for(let i=1;i<=3;i++){
   const angle=i*Math.PI/6;
   rings.push(ring(bevel*(1-Math.cos(angle)),h-bevel/30+bevel/30*Math.sin(angle)));
  }
  for(let row=1;row<rings.length;row++){
   const lower=rings[row-1],upper=rings[row];
   for(let i=0;i<lower.length;i++){
    const next=(i+1)%lower.length;
    quad(lower[i],lower[next],upper[next],upper[i],color);
   }
  }
  const top=rings.at(-1),center=[x/30,y/30,bottom+h];
  for(let i=0;i<top.length;i++)quad(center,top[i],top[(i+1)%top.length],center,color,[0,0,1]);
 }
 const hosts=g.hosts;
 const all=hosts.flatMap(host=>g.edges(host));
 const xs=all.flatMap(e=>[e.x,e.u]).concat(plan.items.map(i=>i.x)),ys=all.flatMap(e=>[e.y,e.v]).concat(plan.items.map(i=>i.y));
 const left=(Math.min(0,...xs)-180)/30,right=(Math.max(860,...xs)+180)/30,top=(Math.min(0,...ys)-180)/30,bottom=(Math.max(580,...ys)+180)/30;
 quad([left,top,0],[right,top,0],[right,bottom,0],[left,bottom,0],palette.floor);
 quad([left,top,height],[left,bottom,height],[right,bottom,height],[right,top,height],palette.ceiling);
 for(let x=Math.floor(left);x<right;x++)quad([x,top,.002],[x+.01,top,.002],[x+.01,bottom,.002],[x,bottom,.002],palette.grid);
 for(let y=Math.floor(top);y<bottom;y++)quad([left,y,.002],[right,y,.002],[right,y+.01,.002],[left,y+.01,.002],palette.grid);
 for(const host of hosts){
  const gaps=[...g.glazing(host).map(([from,to])=>({from,to})),...plan.items.filter(i=>i.opening?.wallId===host.id).map(i=>i.opening)];
  const cuts=[0,1,...gaps.flatMap(o=>[o.from,o.to])].sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++){
   const from=cuts[i-1],to=cuts[i];if(to-from<1e-8)continue;
   const window=gaps.some(o=>o.from<=(from+to)/2&&o.to>=(from+to)/2);
   for(const edge of g.section(host,from,to)){
    const c=palette.wall;
    if(window){panel(edge,0,.9,c);panel(edge,Math.min(2.1,height),height,c)}
    else panel(edge,0,height,c);
   }
  }
 }
 for(const item of plan.items){
  if(item.opening||item.type==='shape'||item.type==='text')continue;
  if(item.type==='door'){
   const width=item.gap?.width??45;
   const angle=(item.gap?.angle??0)+(item.rotation??0);
   box(item.x,item.y,width,3,Math.min(2.1,height),angle,palette.door);
   const headerAngle=item.gap?.angle??(item.rotation??0);
   box(item.x,item.y,width,2.4,Math.max(0,height-2.1),headerAngle,palette.wall,2.1);
   continue;
  }
  if(!g.presets[item.type]&&item.type!=='rack')continue;
  const preset=g.presets[item.type]??['','','',27,33];
  const scale=(item.scale??100)/100;
  const full=item.type==='column';
  const h=full?height:/rack|cabinet/i.test(item.type)?1.8:/chair|sofa|armchair/.test(item.type)?.85:/plant/.test(item.type)?.65:.75;
  box(item.x,item.y,preset[3]*scale,preset[4]*scale,h,item.rotation??0,full?palette.wall:palette.furniture);
 }
 if(plan.sample){
  // Door gaps in the supplied example floor are part of its static artwork.
  for(const [x,y,width] of [[219,267,40],[466,267,41],[669,267,40],[332,325,45],[526,325,45],[580,490,51]]){
   box(x+width/2,y,width,2.4,Math.max(0,height-2.1),0,palette.wall,2.1);
  }
  for(const [x,y,w,d,h] of [[165,160,100,28,.75],[415,166,113,42,.75],[200,201,23,20,.8],[384,140,22,18,.8],[418,140,22,18,.8],[452,140,22,18,.8],[246,400,57,25,.75],[320,400,57,25,.75],[674,366,85,32,.8],[674,409,48,20,.45]])box(x,y,w,d,h,0,palette.furniture);
 }
 return mesh;
}
