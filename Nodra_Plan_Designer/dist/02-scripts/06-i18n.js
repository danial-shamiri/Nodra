// Localize interface nodes only. Plan artwork and user-entered values stay intact.
(()=>{
 const words={
 'منوی حساب کاربری':'Account menu','مدیریت حساب کاربری':'Manage account','خروج':'Log out',
 'حساب کاربری':'User account','حالت تیره':'Dark mode','خروج از حساب':'Sign out',
 'نام':'First name','نام خانوادگی':'Last name','شماره تماس':'Phone number','ایمیل':'Email',
 'عکس پروفایل':'Profile photo','انتخاب عکس پروفایل':'Choose profile photo','حذف عکس':'Remove photo','ذخیره تغییرات':'Save changes',
 'کد کشور':'Country code','شماره تلفن':'Phone number','شماره را با کد کشور وارد کنید.':'Enter the phone number with its country code.',
 'دانلود پلان':'Download plan',
 'شخصی‌سازی':'Customize','رنگ تم':'Theme','تیره':'Dark','روشن':'Light','فونت برنامه':'App font',
 'وزیر':'Vazir','تاهوما':'Tahoma','فونت سیستم':'System font','اعمال تنظیمات':'Apply settings',
 'ساختمان':'Building','طبقه':'Floor','پلان':'Plan','نام ساختمان':'Building name','نام طبقه':'Floor name',
 'دریافت پشتیبان ZIP':'Download ZIP backup','بازیابی پشتیبان':'Restore backup','فایل پشتیبان آماده شد.':'Backup ready.',
 'ساخت پشتیبان ناموفق بود.':'Could not create the backup.','پلان‌ها بازیابی شدند.':'Plans restored.',
 'با بازیابی، همهٔ پلان‌های فعلی با پلان‌های فایل جایگزین می‌شوند. ادامه می‌دهید؟':'Restore all plans from this file and replace the current plans?',
 'بازیابی انجام نشد. فایل پشتیبان و فضای ذخیره‌سازی را بررسی کنید.':'Restore failed. Check the backup file and available storage.',
 'طبقه اول':'First Floor','طبقه دوم':'Second Floor','ویرایشگر پلان':'Floor Plan Editor','مدیریت شبکه':'Network Management','نقشه‌های فیزیکی':'Physical Plans','ساختمان مرکزی':'Main Building','پلان طبقه':'Floor Plan',
 'کتابخانه تجهیزات':'Equipment Library','تجهیزات شبکه':'Network Equipment','وسایل اداری':'Office Furniture','سایر':'Other','میزها':'Tables','مبل و صندلی':'Seating','کمد و رک':'Storage',
 'مشخصات انتخاب':'Selection Properties','ویرایش پلان ساختمان':'Edit Building Plans','اضافه کردن پلان +':'Add Plan +','ذخیره پلان':'Save Plan','نام پلان جدید':'New plan name',
 'پاک‌کن کلی':'Whole Eraser','پاک‌کن جزئی':'Partial Eraser','اندازه‌گیری':'Measure','چرخش':'Rotate','پاک کردن':'Delete','بستن':'Close',
 'اندازه روی پلان':'Plan Size','شفافیت':'Transparency','جهت دوربین':'Camera Direction','زاویه دید':'Field of View','برد پوشش':'Coverage Range','شعاع برد':'Coverage Radius','شعاع به متر':'Radius (m)',
 'دوربین بولت':'Bullet Camera','دوربین دام':'Dome Camera','رک':'Rack','اکسس پوینت':'Access Point','سوئیچ':'Switch','روتر':'Router','پرینتر':'Printer','کامپیوتر کلاینت':'Client Computer','سرور رک‌مونت':'Rack Mount Server',
 'میز اداری':'Office Desk','میز L':'L-Shaped Desk','میز مدیریت':'Executive Desk','میز ناهارخوری':'Dining Table','صندلی':'Chair','مبل یک‌نفره':'Armchair','مبل دونفره':'Two-Seat Sofa','مبل L':'L-Shaped Sofa','سطل زباله':'Waste Bin','کمد':'Cabinet','رک شماتیک':'Schematic Rack',
 'در':'Door','پنجره':'Window','راه‌پله':'Stairs','ستون':'Column','دست':'Hand','خط صاف':'Straight Line','مستطیل':'Rectangle','دایره':'Circle','منحنی':'Curve','متن':'Text','متر':'m','پاک‌کن':'Eraser',
 'تنظیمات پلان':'Plan Settings','مشخصات فنی':'Technical Details','مشخصات دوربین':'Camera Properties','نشانی IP':'IP Address','آدرس MAC':'MAC Address','سازنده':'Manufacturer','مدل':'Model','پروتکل':'Protocol','پورت':'Port','توضیحات فنی':'Technical Notes','ذخیره مشخصات':'Save Details',
 'نمای سه‌بعدی دوربین':'Camera 3D View','نمای سه‌بعدی از محل دوربین':'3D view from camera position','شبیه‌سازی از روی پلان':'Simulation from Plan','ارتفاع سقف (متر)':'Ceiling Height (m)','فاصله از سقف (متر)':'Distance from Ceiling (m)','شیب رو به پایین (درجه)':'Downward Tilt (°)','جهت (درجه)':'Direction (°)','ذخیره تنظیمات':'Save Settings',
 'تنظیمات ذخیره شد.':'Settings saved.','ذخیره شد.':'Saved.','پلان ذخیره شد.':'Plan saved.','ذخیره‌سازی در دسترس نیست.':'Storage is unavailable.','ذخیرهٔ خودکار در این مرورگر':'Automatically saved in this browser','ذخیره‌سازی مرورگر در دسترس نیست':'Browser storage is unavailable',
 'برای دیدن مشخصات، یک دیوار یا تجهیز روی پلان انتخاب کن.':'Select a wall or item on the plan to view its properties.',
 'برای ویرایش یا جابه‌جایی، یک مورد را انتخاب کن.':'Select an item to edit or move it.',
 'انتهای پنجره را روی همان دیوار مشخص کن.':'Set the window end on the same wall.','ابتدای پنجره را روی یکی از دیوارها مشخص کن.':'Set the window start on a wall.',
 'دوربین بولت را نزدیک دیوار ببر تا به آن بچسبد.':'Move the bullet camera near a wall to snap it into place.',
 'محل جانمایی را مشخص کن · Esc برای لغو':'Choose a position · Esc to cancel',
 'برای چرخاندن جهت دوربین، هالهٔ انتخاب‌شده را بکش.':'Drag the selected coverage area to change the camera direction.',
 'زمینه را بکش تا بوم جابه‌جا شود یا دیوار و تجهیز را بکش.':'Drag the background to pan, or drag a wall or item to move it.',
 'برای قوس دادن، خط را بکش و رها کن.':'Drag and release the line to bend it.','دو سر خط را تعیین کن، سپس به آن قوس بده.':'Set two endpoints, then bend the line.',
 'از مرکز دایره تا لبه بکش.':'Drag from the circle centre to its edge.','محل متن را روی پلان انتخاب کن.':'Choose a position on the plan for the text.',
 'روی بخش موردنظر از خط بکش تا همان قسمت پاک شود.':'Drag over the part of the line you want to erase.','برای پاک کردن، روی دیوار یا تجهیز کلیک کن.':'Click a wall or item to erase it.',
 'نقطهٔ پایان را مشخص کن · Shift برای رسم افقی یا عمودی':'Choose the endpoint · Shift for horizontal or vertical lines','برای رسم دیوار بکش یا دو سر خط را کلیک کن.':'Drag to draw a wall, or click its two endpoints.',
 'برای رسم اتاق، دو گوشهٔ روبه‌رو را تعیین کن.':'Choose two opposite corners to draw a rectangle.','دو نقطه را مشخص کن تا فاصله‌شان نمایش داده شود.':'Choose two points to measure the distance.',
 'برای پنجره دو نقطهٔ متفاوت انتخاب کن.':'Choose two different points for the window.','این بازه با پنجرهٔ دیگری هم‌پوشانی دارد.':'This area overlaps another window.',
 'بازهٔ پنجره را روی یک دیوار بکش یا دو سر آن را کلیک کن.':'Drag a window along a wall, or click its two endpoints.',
 'بارگذاری نمای سه‌بعدی انجام نشد. دوباره تلاش کن.':'Could not load the 3D view. Please try again.','نمای سه‌بعدی متوقف شد. پنجره را ببند و دوباره باز کن.':'3D view stopped. Close and reopen this window.',
 'مرورگر نتوانست نمای سه‌بعدی را اجرا کند. شتاب‌دهی گرافیکی را بررسی کن.':'Could not start the 3D view. Check browser graphics acceleration.',
 'فاصله از سقف باید کمتر از ارتفاع سقف باشد.':'Distance from ceiling must be less than the ceiling height.',
 'بارگذاری ویرایشگر کامل نشد. صفحه را تازه‌سازی کنید.':'The editor did not finish loading. Refresh the page.',
 'عرض پنجره':'Window Width','دیوار':'Wall','طول دیوار':'Wall Length','عرض دهانه':'Opening Width','جهت':'Direction','چرخاندن ۱۸۰°':'Rotate 180°','چرخاندن ۹۰°':'Rotate 90°','قرینه':'Mirror','نمایش پوشش دوربین':'Show Camera Coverage',
 'اندازه پاک کن':'Eraser Size','خط منحنی':'Curved Line','محتوا':'Content','اندازه':'Size','رنگ':'Colour','پررنگ':'Bold','مورب':'Italic','زیرخط‌دار':'Underline',
 'تجهیزات داخل رک':'Rack Equipment','این رک خالی است.':'This rack is empty.','افزودن':'Add','سوئیچ ۲۴ پورت':'24-Port Switch','پچ پنل':'Patch Panel','برق پشتیبان (UPS)':'UPS',
 'تغییر تم':'Toggle Theme','انتخاب پلان':'Select Plan','بوم پلان':'Plan Canvas','ابزارهای طراحی':'Design Tools','ذخیرهٔ پلان':'Save Plan','واگرد':'Undo','انجام دوباره':'Redo','نمایش پنل ابزار':'Toggle Tools','تمام‌صفحه':'Full Screen','خروج از تمام‌صفحه':'Exit Full Screen','شمال':'North','بزرگ‌نمایی':'Zoom In','کوچک‌نمایی':'Zoom Out','اندازه اولیه':'Reset Zoom','دسته‌بندی کتابخانه':'Library Category','گروه وسایل اداری':'Office Furniture Group','حذف از پلان':'Remove from Plan','نوع تجهیز داخل رک':'Rack Equipment Type'
 };
 const digits=s=>s.replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/٫/g,'.').replace(/٬/g,',').replace(/٪/g,'%');
 let language='fa';
 function translate(source){
  if(language!=='en')return source;
  const text=source.trim();
  let value=Object.hasOwn(words,text)?words[text]:undefined;
  if(text==='ویرایشگر پلان | Nodra')value='Floor Plan Editor | Nodra';
  if(value===undefined){
   const patterns=[
    [/^([۰-۹\d٫.٬,]+) متر$/ ,m=>digits(m[1])+' m'],
    [/^([۰-۹\d]+) تجهیز شبکه$/,m=>digits(m[1])+' network devices'],
    [/^ارتفاع نصب ([۰-۹\d٫.]+) متر$/,m=>'Mounting height '+digits(m[1])+' m'],
    [/^میز جلسهٔ ([۰-۹\d]+) نفره$/,m=>digits(m[1])+'-Seat Meeting Table'],
    [/^(میز|صندلی|مبل|گلدان) ([۰-۹\d]+)$/,m=>({'میز':'Table','صندلی':'Chair','مبل':'Sofa','گلدان':'Plant'}[m[1]])+' '+digits(m[2])],
    [/^حذف (.+)$/,m=>'Remove '+translate(m[1])],
    [/^نام (.+)$/,m=>'Name: '+m[1]]
   ];
   for(const [pattern,format] of patterns){const match=text.match(pattern);if(match){value=format(match);break}}
  }
  if(value===undefined)value=digits(text);
  return source.replace(text,()=>value);
 }
 const originals=new WeakMap(),attributes=new WeakMap();
 const excluded='svg,script,style,textarea,[data-user-content]';
 function protectedNode(element){return !element||element.closest(excluded)}
 function localize(root){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
   acceptNode(node){
    if(node.nodeType===1)return protectedNode(node)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;
    return protectedNode(node.parentElement)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;
   }
  });
  let node;
  while((node=walker.nextNode())){
   if(node.nodeType===3){
    const old=originals.get(node),source=old&&node.data===old.output?old.source:node.data;
    const output=translate(source);
    if(node.data!==output)node.data=output;
    originals.set(node,{source,output});
   }else{
    const saved=attributes.get(node)??{};
    for(const key of ['aria-label','placeholder','title']){
     if(!node.hasAttribute(key))continue;
     const current=node.getAttribute(key),old=saved[key];
     const source=old&&current===old.output?old.source:current,output=translate(source);
     if(current!==output)node.setAttribute(key,output);
     saved[key]={source,output};
    }
    attributes.set(node,saved);
   }
  }
 }
 const observer=new MutationObserver(records=>{
  // SVG updates can be large and never contain interface translations.
  if(records.some(record=>!protectedNode(record.target.nodeType===1?record.target:record.target.parentElement)))refresh();
 });
 function refresh(){
  observer.disconnect();
  localize(document.documentElement);
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','placeholder','title']});
 }
 // UI producers can also translate native browser validation messages synchronously.
 window.uiText=translate;
 document.addEventListener('DOMContentLoaded',()=>{
  const button=document.querySelector('#language');
  function apply(){
   document.documentElement.lang=language;
   document.documentElement.dir=language==='en'?'ltr':'rtl';
   button.textContent='EN/FA';
   button.title=language==='en'?'Switch to Persian':'Switch to English';
   button.setAttribute('aria-label',button.title);
   refresh();
   document.dispatchEvent(new Event('nodra:language'));
  }
  button.onclick=()=>{
   language=language==='en'?'fa':'en';
   window.preference?.({language});
   apply();
  };
  apply();
 });
})();
