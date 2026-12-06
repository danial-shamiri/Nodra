const paths={};
const equipment={camera:['دوربین بولت','CAM','cam'],dome:['دوربین دام','DOME','cam'],rack:['رک','RACK','rack'],ap:['اکسس پوینت','AP','ap'],switch:['سوئیچ','SW','rack'],router:['روتر','RTR','ap'],printer:['پرینتر','PRN','ap'],clientPC:['کامپیوتر کلاینت','PC','ap'],rackServer:['سرور رک‌مونت','SRV','rack']};
function icon(kind){
 const [width,height]=architecturalSizes[kind]??[meetingWidths[kind],meetingHeight];
 const viewBox=width?'-2 -2 '+(width+4)+' '+(height+4):'0 0 24 24';
 return '<svg class="icon'+(width?' plan-geometry-icon':'')+'" aria-hidden="true" viewBox="'+viewBox+'">'+paths[kind]+'</svg>';
}
const numberFormats = new Map();
function fa(value, digits = 0) {
 if (!numberFormats.has(digits)) {
  numberFormats.set(digits, new Intl.NumberFormat('fa-IR', {maximumFractionDigits: digits}));
 }
 return numberFormats.get(digits).format(Number(value));
}
const englishName=kind=>({
 clientPC:'Client Computer',rackServer:'Rack Mount Server',camera:'Bullet Camera',dome:'Dome Camera',ap:'Access Point',rackPlan:'Schematic Rack',
 desk:'Office Desk',deskL:'L-Shaped Desk',sofa:'Two-Seat Sofa',sofaL:'L-Shaped Sofa',
 pencil:'Straight Line',room:'Rectangle',curve:'Curve',circle:'Circle',text:'Text',hand:'Hand',erase:'Eraser',measure:'Measure',
}[kind]??kind.replace(/([a-z])([A-Z0-9])/g,'$1 $2').replace(/\b[a-z]/g,letter=>letter.toUpperCase()));
const $=s=>document.querySelector(s);
const architecturalSizes={door:[45,45],stairs:[34,48],column:[25,25]};
const meetingHeight=69;
const meetingWidths={"meeting4":66,"meeting5":100,"meeting6":100,"meeting7":134,"meeting8":134};
const officeGroups={
 tables:['desk','deskL','executiveDesk','meeting4','meeting5','meeting6','meeting7','meeting8','diningTable'],
 seating:['chair','armchair','sofa','sofaL'],
 storage:['cabinet','rackPlan'],
};
const catalog={
 network:Object.keys(equipment),
 other:['plant','plantTall','plantBox','wasteBin'],
};
const presets={
 desk:['میز اداری','DESK','ap',54,34],
 deskL:['میز L','DESK-L','ap',63,58],
 executiveDesk:['میز مدیریت','EXEC','ap',72,49],
 diningTable:['میز ناهارخوری','DIN','ap',58,58],
 chair:['صندلی','CHR','ap',27,27],
 armchair:['مبل یک‌نفره','SOFA-1','ap',36,36],
 sofa:['مبل دونفره','SOFA','ap',58,38],
 sofaL:['مبل L','SOFA-L','ap',76,63],
 plant:['گلدان ۱','PLANT','ap',24,24],
 plantTall:['گلدان ۲','PLANT-T','ap',22,28],
 plantBox:['گلدان ۳','PLANT-B','ap',38,22],
 wasteBin:['سطل زباله','BIN','ap',16,16],
 cabinet:['کمد','CAB','ap',48,26],
 rackPlan:['رک شماتیک','RACK-PLAN','rack',27,33],
 door:['در','DOOR','furn',...architecturalSizes.door],window:['پنجره','WIN','glass',48,22],stairs:['راه‌پله','STR','furn',...architecturalSizes.stairs],column:['ستون','COL','furn',...architecturalSizes.column],
};
for(let seats=4;seats<=8;seats++){
 presets['meeting'+seats]=['میز جلسهٔ '+fa(seats)+' نفره','MEET-'+seats,'ap',meetingWidths['meeting'+seats],meetingHeight];
}
const placeables={...equipment,...presets};
const officeSymbols=new Set([...Object.values(officeGroups).flat(),...catalog.other]);
const shortOfficeNames={
 ...Object.fromEntries(officeGroups.tables.map((kind,i)=>[kind,'میز '+fa(i+1)])),
 chair:'صندلی ۱',armchair:'مبل ۱',sofa:'مبل ۲',sofaL:'مبل ۳',
};

const architectureTools=['door','window','stairs','column'];
const drawTools={hand:['دست','hand'],pencil:['خط صاف','line-tool'],room:['مستطیل','room'],circle:['دایره','circle-tool'],curve:['منحنی','curve-tool'],text:['متن','pencil'],measure:['متر','tape-tool'],erase:['پاک‌کن','eraser']};
const rackParts={switch:'سوئیچ ۲۴ پورت',patch:'پچ پنل',ups:'برق پشتیبان (UPS)',router:'روتر'};
