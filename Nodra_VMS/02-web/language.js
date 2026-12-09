'use strict';

let language = 'fa';
try {
  if (localStorage.getItem('nodra-language') === 'en') language = 'en';
} catch {}
document.documentElement.lang = language;
document.documentElement.dir = language === 'en' ? 'ltr' : 'rtl';

const english = {
  'داشبورد': 'Dashboard',
  'نمای زنده': 'Live view',
  'بازپخش': 'Playback',
  'رویدادها و هشدارها': 'Events and alerts',
  'پرونده‌ها و خروجی‌ها': 'Cases and exports',
  'دستگاه‌ها و کانال‌ها': 'Devices and channels',
  'مدیریت و دسترسی‌ها': 'Administration and access',
  'لاگ‌ها': 'Logs',
  'حساب من': 'My account',
  'حساب کاربری': 'Account',
  'حساب': 'Account',
  'نام کاربری': 'Username',
  'نقش': 'Role',
  'خروج': 'Sign out',
  'مدیر سامانه': 'Administrator',
  'اپراتور': 'Operator',
  'مشاهده‌گر': 'Viewer',
  'اتاق کنترل': 'Control room',
  'مدیریت سامانه': 'Administration',
  'نقشهٔ پایش دوربین‌ها': 'Camera monitoring map',
  'نمای سه‌بعدی رکوردرها و دوربین‌های زیرمجموعه': '3D view of recorders and their cameras',
  'نقشهٔ رکوردرها': 'Recorder map',
  'بازگشت به نمای رکوردرها': 'Back to recorders',
  'ورود به': 'Opening',
  'کل دوربین‌ها': 'Total cameras',
  'سالم': 'Healthy',
  'هشدار': 'Warning',
  'قطع': 'Offline',
  'نامشخص': 'Unknown',
  'پاسخ می‌دهد': 'Responding',
  'بدون پاسخ': 'No response',
  'تصویر دارد': 'Video available',
  'بدون تصویر': 'No video',
  'در انتظار نمونه': 'Awaiting sample',
  'نشانی دوربین‌ها': 'Camera addresses',
  'سایت': 'Site',
  'رکوردر': 'Recorder',
  'دوربین': 'Camera',
  'IP دوربین': 'Camera IP',
  'تصویر': 'Image',
  'گزارش نشده': 'Not reported',
  'برای نمایش دوربین‌ها، از تب دستگاه‌ها یک رکوردر اضافه کنید.':
    'Add a recorder from Devices and channels to see cameras.',
  'هنوز دوربینی برای نمایش ثبت نشده است.': 'No cameras are registered yet.',
  'تحت لایسنس شرکت هیرونداد': 'Licensed by Hirondad',
  'رکوردرها': 'Recorders',
  'دیوار تصویر': 'Video wall',
  'جریان تصویر': 'Video stream',
  'تعداد تصاویر': 'Number of tiles',
  'جریان همهٔ دوربین‌ها': 'All camera streams',
  'انتخاب دوربین': 'Select a camera',
  'در حال اتصال…': 'Connecting…',
  'تصویر در دسترس نیست؛ اتصال مجدد…': 'No video. Reconnecting…',
  'تغییر جریان انجام نشد': 'Could not switch streams',
  'پخش دیوار تصویر شروع نشد.': 'Could not start the video wall.',
  'دوربینی ثبت نشده است.': 'No cameras are registered.',
  'هنوز کانالی ثبت نشده است.': 'No channels are registered.',
  'تمام‌صفحه': 'Full screen',
  'ابتدا یک دوربین انتخاب کنید.': 'Select a camera first.',
  'سفارشی': 'Custom',
  'چیدمان سفارشی': 'Custom layout',
  'ستون (عرض)': 'Columns',
  'ردیف (ارتفاع)': 'Rows',
  'اعمال چیدمان': 'Apply layout',
  'حداکثر ۲۵ تصویر قابل نمایش است.': 'Up to 25 tiles can be displayed.',
  'دیوار تصویر حداکثر ۲۵ کانال هم‌زمان دارد.': 'The video wall supports up to 25 simultaneous channels.',
  'انتخاب دوربین و بازهٔ زمانی روی رکوردر': 'Select a camera and time range on the recorder',
  'انتخاب ضبط': 'Select a recording',
  'انتخاب بازه': 'Select time range',
  'انتخاب بازهٔ بازپخش': 'Select playback range',
  'آمادهٔ بازپخش؛ بازه را انتخاب کنید.': 'Ready for playback. Select a time range.',
  'پخش بازه برای همهٔ تایل‌ها': 'Play range on all tiles',
  'بازپخش این دوربین در دسترس نیست.': 'Playback is unavailable for this camera.',
  'شروع بازه': 'Start',
  'پایان بازه': 'End',
  'تاریخ شمسی': 'Persian date',
  'ساعت محلی': 'Local time',
  'اعمال بازه': 'Apply time range',
  'بازه‌ای انتخاب نشده است.': 'No time range selected.',
  'تا': 'to',
  'نام کلیپ': 'Clip name',
  'بازبینی دوربین': 'Camera review',
  'پرونده': 'Case',
  'بدون پرونده': 'No case',
  'زمان محلی سیستم · حداکثر ۳۰ دقیقه برای هر کلیپ': 'Local system time · up to 30 minutes per clip',
  'پخش بازهٔ انتخابی': 'Play selected range',
  'خروجی MP4 از بازه': 'Export range as MP4',
  'پخش آرشیو': 'Archive playback',
  'یک دوربین و بازهٔ زمانی انتخاب کنید.': 'Select a camera and time range.',
  'هنوز کانالی برای بازپخش ثبت نشده است.': 'No channels are registered for playback.',
  'بازه باید بین یک ثانیه و ۳۰ دقیقه باشد.': 'The range must be between one second and 30 minutes.',
  'بازهٔ بازپخش باید بین یک ثانیه و ۲ روز باشد.': 'The playback range must be between one second and 2 days.',
  'حداکثر بازهٔ بازپخش: ۲ روز': 'Maximum playback range: 2 days',
  'تاریخ شمسی را به صورت سال/ماه/روز وارد کنید.': 'Enter the Persian date as year/month/day.',
  'تاریخ شمسی نامعتبر است.': 'Invalid Persian date.',
  'تاریخ شمسی یا ساعت محلی نامعتبر است.': 'Invalid Persian date or local time.',
  'بازپخش شروع نشد؛ وجود ضبط، مسیر آرشیو و کدک ویدئو را بررسی کنید.':
    'Playback could not start. Check the recording, archive path and video codec.',
  'درخواست ثبت شد. کلیپ در فهرست خروجی‌ها ظاهر می‌شود.':
    'Export requested. The clip will appear in the export list.',
  'بازپخش کلیپ': 'Play clip',
  'خروجی‌های ویدئویی': 'Video exports',
  'وضعیت': 'Status',
  'عملیات': 'Actions',
  'پخش': 'Play',
  'دانلود MP4': 'Download MP4',
  'هنوز خروجی ثبت نشده است.': 'No exports yet.',
  'به‌روزرسانی': 'Refresh',
  'آماده': 'Ready',
  'در حال آماده‌سازی': 'Preparing',
  'خطا در دریافت آرشیو': 'Archive retrieval failed',
  'متوقف شد': 'Stopped',
  'پیگیری خطاهای اتصال و هشدارها': 'Track connection issues and alerts',
  'صف رویدادها': 'Event queue',
  'فعلاً رویدادی نمایش داده نمی‌شود.': 'Events are not displayed for now.',
  'زمان ثبت': 'Recorded at',
  'شرح': 'Description',
  'پیگیری': 'Follow-up',
  'تأیید شده': 'Acknowledged',
  'تأیید بررسی': 'Acknowledge',
  'رویدادی برای این فیلتر ثبت نشده است.': 'No events match this filter.',
  'همهٔ رویدادها': 'All events',
  'در انتظار بررسی': 'Pending review',
  'نگهداری یادداشت‌ها و کلیپ‌های بررسی حادثه': 'Keep notes and clips for incident reviews',
  'پرونده‌های بررسی': 'Review cases',
  'عنوان': 'Title',
  'یادداشت': 'Note',
  'تاریخ ثبت': 'Created',
  'کلیپ‌ها': 'Clips',
  'برای گردآوری کلیپ‌های یک حادثه، پرونده بسازید.': 'Create a case to collect clips for an incident.',
  'پروندهٔ جدید': 'New case',
  'عنوان حادثه': 'Incident title',
  'یادداشت بررسی': 'Review note',
  'ثبت پرونده': 'Create case',
  'ثبت رکوردر و کشف کانال‌ها': 'Register recorders and discover channels',
  'حذف': 'Remove',
  'رکوردر و کانال‌های آن از سامانه حذف می‌شوند.': 'The recorder and its channels will be removed.',
  'حذف رکوردر': 'Remove recorder',
  'نام کانال': 'Channel name',
  'نام دوربین': 'Camera name',
  'ذخیره': 'Save',
  'نام NVR': 'NVR name',
  'آدرس IP': 'IP address',
  'پروتکل اتصال': 'Connection protocol',
  'نام کاربری دستگاه': 'Device username',
  'رمز جدید دستگاه (اختیاری)': 'New device password (optional)',
  'رمز دستگاه': 'Device password',
  'تنظیمات پیشرفته': 'Advanced settings',
  'شرکت / سایت (اختیاری)': 'Company / site (optional)',
  'پروتکل مدیریتی': 'Management protocol',
  'پورت مدیریتی': 'Management port',
  'پورت RTSP': 'RTSP port',
  'مسیر تصویر دستی': 'Manual stream path',
  'مسیر Sub Stream (اختیاری)': 'Substream path (optional)',
  'تعداد کانال‌ها': 'Channel count',
  'برای چند کانال، {n} را جای شمارهٔ کانال در مسیر قرار بده.':
    'For multiple channels, use {n} for the channel number.',
  'الگوی مسیر آرشیو (اختیاری)': 'Archive path template (optional)',
  'در مسیر آرشیو از {start} و {end} برای زمان UTC یا {start_local} و {end_local} برای زمان محلی استفاده کن.':
    'Use {start} and {end} for UTC, or {start_local} and {end_local} for local time.',
  'ویرایش دستگاه': 'Edit device',
  'افزودن دستگاه': 'Add device',
  'ذخیرهٔ دستگاه': 'Save device',
  'دستگاه ذخیره شد. برای بررسی اتصال، Test Connection را بزن.':
    'Device saved. Use Test Connection to verify it.',
  'دسترسی به منبع تأیید شد': 'Source is reachable',
  'مدیریت حساب‌ها، نقش‌ها و سابقهٔ عملیات': 'Manage accounts, roles and audit history',
  'دسترسی مدیریت': 'Administrative access',
  'برای مدیریت حساب‌ها با نقش مدیر وارد شوید.': 'Sign in as an administrator to manage accounts.',
  'کاربران و نقش‌ها': 'Users and roles',
  'کاربر': 'User',
  'حساب فعلی': 'Current account',
  'ویرایش نقش': 'Edit role',
  '＋ کاربر جدید': '＋ New user',
  'مجوزهای نقش‌ها': 'Role permissions',
  'دسترسی': 'Access',
  'مدیریت تجهیزات، کاربران، پایش و عملیات ویدئویی': 'Manage devices, users, monitoring and video',
  'مشاهده، تأیید هشدار، ثبت پرونده و درخواست خروجی':
    'View, acknowledge alerts, create cases and request exports',
  'مشاهدهٔ تصویر، رویدادها و کلیپ‌های آماده': 'View video, events and completed clips',
  'سابقهٔ عملیات': 'Audit history',
  'زمان': 'Time',
  'رمز اولیه (حداقل ۱۲ کاراکتر)': 'Initial password (at least 12 characters)',
  'ساخت کاربر': 'Create user',
  'نقش سامانه': 'System role',
  'سطح دسترسی': 'Access level',
  'بررسی رخدادها و خطاهای سرویس': 'Review service activity and errors',
  'لاگ‌های سرور': 'Server logs',
  'این بخش برای مدیر سامانه در دسترس است.': 'This section is available to administrators.',
  'سطح لاگ': 'Log level',
  'همهٔ سطح‌ها': 'All levels',
  'اطلاع': 'Info',
  'خطا': 'Error',
  'ورود': 'Sign in',
  'رمز عبور': 'Password',
  'ورود | نودرا VMS': 'Login | Nodra VMS',
  'نودرا | نقشهٔ دوربین‌ها': 'Nodra | Camera map',
  'ساخت حساب مدیر': 'Create an administrator account',
  'برای راه‌اندازی نودرا، حساب مدیر را بسازید.': 'Create an administrator account to set up Nodra.',
  'ساخت حساب و ورود': 'Create account and sign in',
  'در حال بررسی…': 'Checking…',
  'در حال انجام…': 'Working…',
  'بررسی وضعیت ورود انجام نشد. صفحه را دوباره بار کنید.':
    'Could not check the login status. Reload the page.',
  'ورود انجام نشد. دوباره تلاش کنید.': 'Sign-in failed. Try again.',
  'لطفاً دوباره وارد شوید.': 'Sign in again.',
  'عملیات انجام نشد': 'The operation failed',
  'این عملیات برای نقش شما فعال نیست': 'Your role cannot perform this action',
  'ابتدا وارد شوید': 'Sign in first',
  'دسترسی کافی ندارید': 'Access denied',
  'نام یا شناسه تکراری است': 'The name or ID already exists',
  'مسیر آرشیو دستگاه را تنظیم کنید': 'Configure the recorder archive path',
  'درخواست انجام نشد. تنظیمات و دسترسی به منبع را بررسی کنید.':
    'The request failed. Check the settings and source access.',
  'رکوردرهای ثبت‌شده': 'Registered recorders',
  'پایش کانال‌ها': 'Channel monitoring',
  'نام رکوردر': 'Recorder name',
  'پروتکل': 'Protocol',
  'آزمایش اتصال': 'Test connection',
  'سلامت هارد': 'Disk health',
  'هارد': 'Disk',
  'وضعیت دستگاه': 'Device status',
  'درصد سلامت': 'Health percentage',
  'دما': 'Temperature',
  'گزارش نشده': 'Not reported',
  'وضعیت دستگاه با نتیجهٔ S.M.A.R.T. فرق دارد.': 'Device status and S.M.A.R.T. results are separate.',
  'ضبط‌کننده هیچ هاردی گزارش نکرد.': 'The recorder reported no disks.',
  'ضبط‌کننده دسترسی به اطلاعات هارد را نداد. حساب و مجوز دستگاه را بررسی کنید.': 'The recorder denied access to disk information. Check the recorder account and permissions.',
  'به رابط مدیریتی دستگاه دسترسی نیست. IP، پورت و HTTP یا HTTPS را بررسی کنید.': 'The recorder management interface is unreachable. Check the IP, port, and HTTP or HTTPS setting.',
  'این دستگاه از طریق رابط‌های پشتیبانی‌شده اطلاعات هارد را گزارش نکرد.': 'This recorder did not report disk information through the supported interfaces.',
  'گزارش هارد در دسترس نیست.': 'The disk report is unavailable.',
  'ظرفیت بررسی هارد پر است. کمی بعد دوباره تلاش کنید.': 'Disk checks are busy. Try again in a moment.',
  'ویرایش': 'Edit',
  'اولین رکوردر را با IP و اطلاعات ورود اضافه کنید.':
    'Add your first recorder using its IP address and credentials.',
  '＋ افزودن رکوردر': '＋ Add recorder',
  'کانال': 'Channel',

  'در حال آزمایش…': 'Testing…',
  'بررسی فوری دوربین‌ها': 'Check cameras now',
  'نتایج بررسی فوری': 'Manual check results',
  'در حال بررسی دوربین‌ها': 'Checking cameras',
  'بررسی کامل شد': 'Check complete',
  'در انتظار بررسی شبکه': 'Waiting for ping check',
  'بررسی نشد': 'Not checked',
  'باز و بسته کردن منو': 'Toggle navigation',
  'افزودن DVR دستی': 'Add DVR manually',
  'الگوی اتصال DVR': 'DVR connection preset',
  'RTSP سفارشی': 'Custom RTSP',
  'صفحهٔ دیوار تصویر': 'Video wall page',
  'صفحه': 'Page',
  'چیدمان برای دوربین‌های این صفحه کوچک است.': 'This layout is too small for the cameras on this page.',
  'عملیات دوربین': 'Camera actions',
  'تغییر نام دوربین': 'Rename camera',
  'مشاهدهٔ زندهٔ دوربین': 'View camera live',
  'پخش دیوار تصویر': 'Play video wall',
  'پخش زنده تکی': 'View camera alone',
  'پخش در خانهٔ انتخاب‌شده': 'Play in selected tile',
  'چیدمان': 'Layout',
  'ویرایش نقشه': 'Edit map',
  'نقشهٔ شهرستان': 'County map',
  'نقشهٔ ایران': 'Map of Iran',
  'بخشی از جزئیات نقشه بارگیری نشد.': 'Some map details could not load.',
  'نقشهٔ ایران': 'Iran map',
  'استان': 'Province',
  'در حال بارگیری نقشه…': 'Loading map…',
  'جست‌وجوی شهرستان': 'Search counties',
  'ذخیرهٔ انتخاب‌ها': 'Save selections',
  'شهرستان‌های انتخاب‌شده': 'Selected counties',
  'شهرستانی پیدا نشد.': 'No counties found.',
  'جزئیات نقشه بارگیری نشد. دوباره شهرستان را انتخاب کنید.':
    'Map details could not load. Select the county again.',
  'مرز این شهرستان بر اساس دادهٔ قدیمی‌تر است.': 'This county boundary uses older data.',
  'تست دوربین': 'Test camera',
  'تغییر رمز در اولین ورود': 'Require a password change at first sign-in',
  'تغییر رمز اولیه': 'Change initial password',
  'پیش از ورود، رمز جدیدی انتخاب کنید.': 'Choose a new password before signing in.',
  'تکرار رمز جدید': 'Confirm new password',
  'ذخیرهٔ رمز و ورود': 'Save password and sign in',
  'رمز جدید و تکرار آن یکسان نیستند.': 'The new passwords do not match.',
  'رمز عبور باید حداقل ۱۲ کاراکتر باشد.': 'The password must be at least 12 characters.',
  'رمز جدید باید با رمز اولیه متفاوت باشد.': 'The new password must differ from the initial password.',
};

function t(text) {
  return language === 'en' && Object.hasOwn(english, text) ? english[text] : text;
}
const uiPhrase = new RegExp(
  '(?<![\\p{L}\\p{M}])(?:' +
    Object.keys(english)
      .sort((a, b) => b.length - a.length)
      .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|') +
    ')(?![\\p{L}\\p{M}])',
  'gu',
);
function markup(text) {
  return language === 'en' ? text.replace(uiPhrase, (part) => t(part)) : text;
}

function localizeStatic() {
  if (language !== 'en') return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const value = node.textContent.trim();
    if (value !== t(value)) node.textContent = node.textContent.replace(value, t(value));
  }
  for (const element of document.querySelectorAll('[title],[aria-label]')) {
    for (const name of ['title', 'aria-label']) {
      if (element.hasAttribute(name)) element.setAttribute(name, t(element.getAttribute(name)));
    }
  }
  document.title = t(document.title);
}

function switchLanguage() {
  try {
    localStorage.setItem('nodra-language', language === 'en' ? 'fa' : 'en');
    location.reload();
  } catch {}
}

function languageButton() {
  const name = language === 'en' ? 'نمایش به فارسی' : 'Switch to English';
  return (
    '<button class="secondary language-button" type="button" data-language-switch title="' +
    name +
    '" aria-label="' +
    name +
    '">' +
    (language === 'en' ? 'فارسی' : 'EN') +
    '</button>'
  );
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-language-switch]')) switchLanguage();
});
document.addEventListener('DOMContentLoaded', () => {
  if (document.querySelector('.login-card')) {
    localizeStatic();
    document.querySelector('.login-brand').insertAdjacentHTML('beforeend', languageButton());
  }
});
