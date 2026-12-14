'use strict';
const pages = [
  'داشبورد',
  'نمای زنده',
  'بازپخش',
  'رویدادها و هشدارها',
  'پرونده‌ها و خروجی‌ها',
  'دستگاه‌ها و کانال‌ها',
  'مدیریت دسترسی‌ها',
  'لاگ‌ها',
  'حساب من',
  'مدیریت گروه‌ها',
  'مدیریت کاربران',
  'تغییر رمز عبور',
  'مدیریت پشتیبان‌گیری',
  'مدیریت Google Authenticator',
];
const routes = [
  'dashboard',
  'live',
  'playback',
  'events',
  'cases',
  'devices',
  'access',
  'logs',
  'account',
  'groups',
  'users',
  'password',
  'backups',
  'mfa-admin',
];
const roles = { superadmin: 'Superadmin', admin: 'Admin', operator: 'Operator', user: 'User' };
const rolePages = {
  superadmin: [0, 1, 2, 3, 4, 5, 9, 10, 6, 7, 12, 13],
  admin: [0, 1, 2, 3, 4, 5, 9, 10, 6],
  operator: [0, 1, 2, 4],
  user: [0, 1, 2],
};
const canOpen = (index, role = session.user?.role) => Boolean(rolePages[role]?.includes(index));
const managedRoles = () =>
  session.user.role === 'superadmin' ? Object.keys(roles) : ['operator', 'user'];
const roleChoices = () => managedRoles().map((role) => [role, roles[role]]);
const blank = () => ({ devices: [], channels: [], events: [], cases: [], clips: [], users: [] });
let state = blank(),
  session = {},
  page = 0,
  layout = 4,
  columns = 2,
  selectedTile = 0,
  mediaIds = [],
  streamModes = [],
  pollTimer,
  noticeTimer;
let wallStreamMode = 'sub',
  pendingCamera;
let wallPlaying = true;
const wallViews = new Map();
const wallPageCapacity = 25,
  wallRotationDelay = 10000;
let wallPages = [],
  wallPageIndex = 0,
  wallRotationTimer;
const $ = (s) => document.querySelector(s),
  esc = safe;
const action = (text, name, primary = false, value = null) =>
  '<button type="button" class="' +
  (primary ? 'primary' : 'secondary') +
  '" data-action="' +
  name +
  '"' +
  (value === null ? '' : ' data-value="' + Number(value) + '"') +
  '>' +
  t(text) +
  '</button>';
const icons = {
  play: 'M8 5l12 7-12 7z',
  pause: 'M9 5v14m6-14v14',
  logout: 'M11 4H5v16h6m-2-8h12m-5-5 5 5-5 5',
};
function iconAction(label, actionName, icon) {
  const text = esc(t(label));
  return '<button type="button" class="secondary icon-action" data-action="' + actionName +
    '" aria-label="' + text + '" title="' + text +
    '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[icon] + '"/></svg></button>';
}

const buttonActions = new Map(
  Object.entries({
    closeModal: () => modal.close(),
    account: () => toggleAccountCard(),
    logout: () => logout(),
    changePassword: () => pickPage(11),
    toggleWall: () => toggleWall(),
    toggleNavigation: () => toggleNavigation(),
    fullWall: () => fullWall(),
    pickCamera: (id) => pickCamera(id),
    editArchiveRange: () => editArchiveRange(),
    playClip: (id) => playClip(id),
    refresh: () => refresh(),
    newCase: () => newCase(),
    testDevice: (id, button) => testDevice(id, button),
    checkDiskHealth: (id, button) => checkDiskHealth(id, button),
    addRecorder: () => chooseRecorderType(),
    addNvr: () => deviceForm(undefined, 'NVR'),
    addDvr: () => deviceForm(undefined, 'DVR'),
    deviceForm: (id) => deviceForm(id),
    removeDevice: (id) => removeDevice(id),
    renameChannel: (id) => renameChannel(id),
    viewCamera: (id) => viewCamera(id),
    playRecorder: (id) => playRecorder(id),
    checkCamera: (id) => checkCamera(id),
    roleForm: (index) => roleForm(index),
    newUser: () => newUser(),
    logsPage: () => logsPage(),
  }),
);
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  const tile = event.target.closest('.tile[data-index]');
  if (tile) markTile(Number(tile.dataset.index));
  const handler = button && buttonActions.get(button.dataset.action);
  if (handler) handler(button.hasAttribute('data-value') ? Number(button.dataset.value) : null, button);
});
let cameraMenu, cameraMenuTarget;
function closeCameraMenu(restoreFocus = false) {
  if (restoreFocus === true) cameraMenuTarget?.focus({ preventScroll: true });
  cameraMenu?.remove();
  cameraMenu = cameraMenuTarget = null;
}
function openCameraMenu(event, target, items) {
  closeCameraMenu();
  const bounds = target.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.className = 'camera-context-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', t('عملیات دوربین'));
  menu.innerHTML = items
    .map(
      ([label, handler, id]) =>
        '<button type="button" role="menuitem" tabindex="-1" data-action="' +
        handler +
        '" data-value="' +
        id +
        '">' +
        t(label) +
        '</button>',
    )
    .join('');
  document.body.append(menu);
  const fromKeyboard = !event.clientX && !event.clientY;
  menu.style.left =
    Math.max(0, Math.min(fromKeyboard ? bounds.left : event.clientX, innerWidth - menu.offsetWidth)) +
    'px';
  menu.style.top =
    Math.max(
      0,
      Math.min(fromKeyboard ? bounds.bottom : event.clientY, innerHeight - menu.offsetHeight),
    ) + 'px';
  cameraMenu = menu;
  cameraMenuTarget = target;
  menu.querySelector('button').focus({ preventScroll: true });
}
function cameraActions(id) {
  return [
    ['پخش زنده', 'viewCamera', id],
    ...(canOpen(5) ? [['تغییر نام دوربین', 'renameChannel', id]] : []),
  ];
}
document.addEventListener('contextmenu', (event) => {
  const recorder = page === 1 && event.target.closest('.camera-recorder > summary');
  if (recorder) {
    event.preventDefault();
    openCameraMenu(event, recorder, [
      ['پخش دیوار تصویر', 'playRecorder', Number(recorder.parentElement.dataset.recorder)],
    ]);
    return;
  }
  const target =
    page === 1
      ? event.target.closest('.recorder-channels [data-action="pickCamera"]')
      : page === 5
        ? event.target.closest('tr')?.querySelector('[data-camera-id]')
        : null;
  if (!target) return;
  event.preventDefault();
  const id = Number(target.dataset.cameraId || target.dataset.value);
  const menu = cameraActions(id);
  if (page === 1) menu.unshift(['پخش', 'pickCamera', id]);
  openCameraMenu(event, target, menu);
});
function mapCameraMenu(event, target, id) {
  event.stopPropagation();
  const menu = cameraActions(id);
  if (canOpen(5)) menu.splice(1, 0, ['تست دوربین', 'checkCamera', id]);
  openCameraMenu(event, target, menu);
}
async function checkCamera(id) {
  const channel = state.channels.find((c) => c.id === id);
  if (!channel) return;
  popup('تست دوربین', '<p role="status">' + t('در حال بررسی…') + '</p>');
  const result = modal.querySelector('[role="status"]');
  try {
    const { ping, video } = await api('channelcheck', { id });
    result.textContent =
      channel.name +
      ' · Ping: ' +
      t(pingLabel(ping)) +
      ' · ' +
      t(video === 'skipped' ? 'بررسی نشد' : videoLabel(video));
  } catch (error) {
    result.textContent = t(error.message);
  }
}
document.addEventListener('click', closeCameraMenu);
window.addEventListener('scroll', closeCameraMenu, true);
document.addEventListener('keydown', (event) => {
  if (cameraMenu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const items = [...cameraMenu.querySelectorAll('button')],
      index = items.indexOf(document.activeElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + items.length + (event.key === 'ArrowDown' ? 1 : -1)) % items.length;
    items[next].focus({ preventScroll: true });
    return;
  }
  if (cameraMenu && event.key === 'Tab') closeCameraMenu(true);
  if (event.key !== 'Escape') return;
  closeCameraMenu(true);
  closeAccountCard(true);
  closeExpandedTile();
});
let expandedTile;
function viewCamera(id) {
  if (!state.channels.some((channel) => channel.id === id)) return;
  wallPlaying = true;
  if (page === 1) {
    showSingleCamera(id);
    livePage();
  } else {
    pendingCamera = id;
    pickPage(1);
  }
  window.scrollTo(0, 0);
}
function showSingleCamera(id) {
  wallPages = [];
  wallPageIndex = 0;
  applyWallLayout({ layout: 1, columns: 1, mediaIds: [id], streamModes: [] });
}
function closeExpandedTile() {
  if (!expandedTile) return;
  expandedTile.classList.remove('expanded');
  expandedTile = null;
  scheduleWallRotation();
}
async function toggleTileFullscreen(tile) {
  if (expandedTile === tile) {
    closeExpandedTile();
    return;
  }
  if (document.fullscreenElement === tile) {
    await document.exitFullscreen();
    return;
  }
  try {
    if (document.fullscreenEnabled && tile.requestFullscreen) {
      await tile.requestFullscreen();
      return;
    }
  } catch (error) {
    // Keep the existing player visible when the browser denies native fullscreen.
  }
  if (!tile.isConnected) return;
  expandedTile = tile;
  tile.classList.add('expanded');
  scheduleWallRotation();
}
document.addEventListener('dblclick', (event) => {
  const tile = event.target.closest('.wall .tile[data-assigned="true"]');
  if (!tile || event.target.closest('select,.archive-player')) return;
  event.preventDefault();
  toggleTileFullscreen(tile).catch((error) => toast(error.message));
});
document.addEventListener('change', (event) => {
  const select = event.target;
  switch (select.dataset.change) {
    case 'stream':
      setStream(Number(select.dataset.tileIndex), select.value);
      break;
    case 'wall-stream':
      setWallStream(select.value);
      break;
    case 'layout':
      if (select.value === 'custom') customLayout();
      else changeLayout(Math.sqrt(Number(select.value)), Math.sqrt(Number(select.value)));
      break;
    case 'wall-page':
      selectWallPage(Number(select.value));
      break;
    case 'logs':
      logsPage();
      break;
  }
});
const option = (v, label, sel) =>
  '<option value="' +
  esc(v) +
  '" ' +
  (String(sel) === String(v) ? 'selected' : '') +
  '>' +
  esc(t(label)) +
  '</option>';
const row = (label, content) => '<label>' + t(label) + content + '</label>';
const input = (name, label, value = '', type = 'text', req = true) =>
  row(
    label,
    '<input name="' +
      name +
      '" type="' +
      type +
      '" ' +
      (type === 'datetime-local' ? 'step="1"' : '') +
      ' value="' +
      esc(value) +
      '" ' +
      (req ? 'required' : '') +
      '>',
  );
const choice = (name, label, opts, value) =>
  row(
    label,
    '<select name="' + name + '">' + opts.map(([k, v]) => option(k, v, value)).join('') + '</select>',
  );
const empty = (text) => '<p class="empty">' + esc(t(text)) + '</p>';
const table = (heads, lines) =>
  lines.length
    ? '<div class="scroll"><table><thead><tr>' +
      heads.map((h) => '<th>' + t(h) + '</th>').join('') +
      '</tr></thead><tbody>' +
      lines.map((c) => '<tr>' + c.map((v) => '<td>' + v + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>'
    : '';
const panel = (title, body, tools = '') =>
  '<section class="pane"><div class="panehead"><h2>' +
  t(title) +
  '</h2>' +
  tools +
  '</div>' +
  body +
  '</section>';
function toast(text) {
  notice.hidden = false;
  notice.textContent = t(text);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (notice.hidden = true), 5500);
}
async function api(path, data) {
  const res = await fetch(
    '/api/' + path,
    data === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) },
  );
  if (res.status === 401) {
    session = {};
    location.replace('/');
    throw Error('لطفاً دوباره وارد شوید.');
  }
  const result = await res.json();
  if (!res.ok) throw Error(result.error || 'عملیات انجام نشد');
  return result;
}
function popup(title, body) {
  if (modal.open) modal.close();
  modal.innerHTML =
    '<div class="panehead"><h2>' + t(title) + '</h2>' + action('×', 'closeModal') + '</div>' + body;
  modal.showModal();
}
function form(title, fields, submit, handler) {
  popup(
    title,
    '<form><div class="fields">' +
      fields +
      '</div><p class="feedback" role="alert"></p><button class="primary">' +
      t(submit) +
      '</button></form>',
  );
  const el = modal.querySelector('form');
  el.onsubmit = async (e) => {
    e.preventDefault();
    const button = el.querySelector('button');
    button.disabled = true;
    el.querySelector('.feedback').textContent = t('در حال انجام…');
    try {
      await handler(Object.fromEntries(new FormData(el)));
      modal.close();
      await refresh();
    } catch (e) {
      el.querySelector('.feedback').textContent = t(e.message);
    } finally {
      button.disabled = false;
    }
  };
}
function toggleAccountCard() {
  const card = $('#account-card');
  if (!card.hidden) {
    closeAccountCard();
    return;
  }
  card.hidden = false;
  $('[data-action="account"].account-avatar').setAttribute('aria-expanded', 'true');
}
function closeAccountCard(restoreFocus = false) {
  const card = $('#account-card');
  if (!card || card.hidden) return;
  card.hidden = true;
  const avatar = $('.account-avatar');
  avatar.setAttribute('aria-expanded', 'false');
  if (restoreFocus) avatar.focus({ preventScroll: true });
}
document.addEventListener('click', (event) => {
  if (!event.target.closest('.account-menu')) closeAccountCard();
});
async function logout() {
  await api('logout', {});
  location.replace('/');
}
function permitted(index) {
  if (!session.user) {
    location.replace('/');
    return false;
  }
  if (!canOpen(index)) {
    toast('این عملیات برای نقش شما فعال نیست');
    return false;
  }
  return true;
}
async function refresh() {
  state = await api('state');
  render();
}
function accountPage() {
  contents.innerHTML = panel(
    'حساب کاربری',
    table(['نام کاربری', 'نقش'], [[esc(session.user.name), t(roles[session.user.role])]]),
    '<div class="account-actions">' + action('تغییر رمز عبور', 'changePassword') +
      iconAction('خروج', 'logout', 'logout') + '</div>',
  );
  if (session.mfa) {
    const button = document.createElement('button');
    button.className = 'secondary';
    button.textContent = language === 'en' ? 'Replace recovery codes' : 'صدور کدهای بازیابی جدید';
    contents.querySelector('.account-actions').append(button);
    button.onclick = () => {
      popup('Google Authenticator','<form>'+input('password','رمز فعلی','','password')+
        input('code','Authenticator')+'<p class="feedback" role="status"></p><button class="primary">'+esc(button.textContent)+'</button></form>');
      const fields = modal.querySelector('form');
      fields.onsubmit = async event => {
        event.preventDefault();
        const submit = fields.querySelector('button');
        submit.disabled = true;
        try {
          const result = await api('account/mfa/regenerate',Object.fromEntries(new FormData(fields)));
          if (modal.open && fields.isConnected) {
            const output = document.createElement('pre');
            output.dir = 'ltr';
            output.textContent = result.codes.join('\n');
            fields.replaceWith(output);
            modal.addEventListener('close',()=>output.remove(),{once:true});
          }
        } catch (error) { fields.querySelector('.feedback').textContent = error.message; }
        finally { submit.disabled = false; }
      };
    };
  }
}
function passwordPage() {
  const field = (name, label, autocomplete, minimum = '') => row(label,
    '<input type="password" dir="ltr" name="' + name + '" required maxlength="500" ' + minimum +
    ' autocomplete="' + autocomplete + '">');
  contents.innerHTML = panel('تغییر رمز عبور',
    '<form class="settings-form"><div class="fields">' +
    field('current_password', 'رمز فعلی', 'current-password') +
    field('password', 'رمز جدید', 'new-password', 'minlength="12"') +
    field('confirm_password', 'تکرار رمز جدید', 'new-password', 'minlength="12"') +
    '</div><p class="feedback" role="status"></p><button class="primary">' + t('ذخیرهٔ رمز جدید') +
    '</button></form>');
  const form = contents.querySelector('form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    const feedback = form.querySelector('.feedback');
    const data = Object.fromEntries(new FormData(form));
    if (data.password !== data.confirm_password) {
      feedback.textContent = t('تکرار رمز جدید با رمز جدید یکسان نیست.');
      form.elements.confirm_password.focus();
      return;
    }
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      await api('change-password', data);
      form.reset();
      toast('رمز عبور تغییر کرد.');
      if (page === 11) pickPage(8);
    } catch (error) {
      feedback.textContent = t(error.message);
    } finally {
      submit.disabled = false;
    }
  };
}
function chooseBackupFolder(input) {
  const picker = document.createElement('dialog');
  picker.className = 'backup-picker';
  picker.setAttribute('aria-label', t('انتخاب پوشه'));
  picker.innerHTML = '<div class="btns"><button class="secondary" disabled>↑ ' + t('پوشهٔ بالاتر') +
    '</button><bdi dir="ltr"></bdi></div><div class="folder-list" aria-live="polite"></div>' +
    '<div class="btns"><button class="primary" disabled>' + t('انتخاب این پوشه') +
    '</button><button class="secondary">' + t('انصراف') + '</button></div>';
  contents.append(picker);
  const [up, select, cancel] = picker.querySelectorAll('button');
  const list = picker.querySelector('.folder-list');
  const address = picker.querySelector('bdi');
  cancel.onclick = () => picker.close();
  picker.onclose = () => picker.remove();
  select.onclick = () => {
    input.value = address.textContent;
    picker.close();
  };
  async function browse(path) {
    up.disabled = select.disabled = true;
    list.textContent = '…';
    try {
      const result = await api('backups/folders', { path });
      address.textContent = result.path || t('درایوهای سرور');
      up.disabled = result.parent === null;
      up.onclick = () => browse(result.parent);
      select.disabled = !result.path;
      list.textContent = result.folders.length ? '' : t('زیرپوشه‌ای وجود ندارد.');
      for (const name of result.folders) {
        const entry = document.createElement('button');
        entry.className = 'secondary';
        entry.dir = 'auto';
        entry.textContent = name;
        entry.onclick = () => browse(result.path ? result.path.replace(/\\?$/, '\\') + name : name);
        list.append(entry);
      }
      list.scrollTop = 0;
    } catch (error) {
      address.textContent = path;
      list.textContent = t(error.message);
      up.disabled = !path;
      up.onclick = () => browse('');
    }
  }
  picker.showModal();
  void browse(input.value.trim());
}
function backupsPage() {
  contents.innerHTML = panel('پشتیبان‌گیری پایگاه داده',
    '<form class="settings-form"><div class="fields">' +
    choice('kind', 'نوع مقصد', [['local', 'پوشهٔ محلی روی سرور'], ['remote', 'پوشهٔ اشتراکی شبکه']]) +
    '<div class="backup-target"><div><label for="backup-path"></label>' +
    '<button class="backup-help" type="button" aria-label="' + t('راهنما') + '" aria-describedby="backup-destination-help">?</button>' +
    '<span id="backup-destination-help" role="tooltip"></span></div><div>' +
    '<button type="button" class="secondary">' + t('انتخاب پوشه') + '</button>' +
    '<input id="backup-path" name="path" dir="ltr" maxlength="500"></div></div>' +
    '</div><p class="feedback" role="status"></p><button class="primary">Backup</button></form>') +
    panel('پشتیبان‌گیری‌های اخیر', '<div id="backup-history" aria-live="polite"></div>');
  const form = contents.querySelector('form');
  const status = contents.querySelector('#backup-history');
  const button = form.querySelector('button.primary');
  const hint = form.querySelector('#backup-destination-help');
  const browse = form.querySelector('.backup-target .secondary');
  browse.onclick = async () => {
    const path = form.elements.path;
    browse.disabled = true;
    const feedback = form.querySelector('.feedback');
    feedback.textContent = '';
    try {
      const result = await api('backups/folders', { native: true });
      if (!form.isConnected || form.elements.kind.value !== 'local') return;
      if (result.native === true) {
        if (result.path) path.value = result.path;
      } else {
        chooseBackupFolder(path);
      }
    } catch (error) {
      feedback.textContent = t(error.message);
    } finally {
      browse.disabled = false;
    }
  };
  const paths = { local: '', remote: '' };
  let kind = 'local';
  let poll, submitting = false;
  function updateDestination() {
    const remote = form.elements.kind.value === 'remote';
    paths[kind] = form.elements.path.value;
    kind = form.elements.kind.value;
    form.elements.path.value = paths[kind];
    browse.hidden = remote;
    form.querySelector('label[for="backup-path"]').textContent = t(remote ? 'مسیر پوشه یا لینک SMB' : 'مسیر پوشه');
    form.elements.path.required = remote;
    form.elements.path.placeholder = remote ? 'smb://192.168.1.20/backups' : 'D:\\Backups';
    hint.textContent = t(remote ? 'حساب سرویس باید در پوشهٔ اشتراکی اجازهٔ نوشتن داشته باشد.' :
      'اگر مسیر خالی باشد، فایل در پوشهٔ پشتیبان برنامه روی سرور ذخیره می‌شود.');
  }
  form.elements.kind.addEventListener('change', updateDestination);
  updateDestination();
  async function load() {
    if (!status.isConnected) return;
    try {
      const jobs = await api('backups');
      if (!status.isConnected) return;
      status.innerHTML = table(['زمان', 'مقصد', 'وضعیت'], jobs.map((job) => [
        esc(new Date(job.started).toLocaleString(language === 'en' ? 'en' : 'fa-IR')),
        '<bdi dir="ltr">' + esc(job.path) + '</bdi>',
        esc(t(({ ready: 'آماده', failed: 'ناموفق', running: 'در حال پشتیبان‌گیری…' })[job.state])) +
          (job.message ? '<br><small>' + esc(t(job.message)) + '</small>' : ''),
      ])) || empty('هنوز نسخهٔ پشتیبانی ثبت نشده است.');
      const busy = jobs.some((job) => job.state === 'running');
      button.disabled = submitting || busy;
      if (busy) poll = setTimeout(load, 1500);
    } catch (error) {
      status.textContent = t(error.message);
      button.disabled = submitting;
    }
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    clearTimeout(poll);
    submitting = button.disabled = true;
    const feedback = form.querySelector('.feedback');
    feedback.textContent = '';
    try {
      await api('backups', Object.fromEntries(new FormData(form)));
    } catch (error) {
      feedback.textContent = t(error.message);
    } finally {
      submitting = false;
      await load();
    }
  };
  void load();
}
document.addEventListener('keydown', (event) => {
  const tile = event.target.closest('.tile[data-index]');
  if (event.target === tile && tile && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    markTile(Number(tile.dataset.index));
  }
});
const cameraStatus = (channel) =>
  channel.ping_status === 'قطع'
    ? 'قطع'
    : channel.video_status === 'unavailable'
      ? 'هشدار'
      : channel.ping_status || (channel.video_status === 'available' ? 'سالم' : 'نامشخص');
const pingLabel = (status) =>
  status === 'سالم' ? 'پاسخ می‌دهد' : status === 'قطع' ? 'بدون پاسخ' : 'نامشخص';
const videoLabel = (status) =>
  status === 'available' ? 'تصویر دارد' : status === 'unavailable' ? 'بدون تصویر' : 'در انتظار نمونه';
let navigationCollapsed = false;
try {
  navigationCollapsed = localStorage.getItem('nodra-navigation-collapsed') === 'yes';
} catch {}
function toggleNavigation() {
  navigationCollapsed = !navigationCollapsed;
  document.body.classList.toggle('nav-collapsed', navigationCollapsed);
  $('[data-action="toggleNavigation"]').setAttribute('aria-expanded', String(!navigationCollapsed));
  try {
    localStorage.setItem('nodra-navigation-collapsed', navigationCollapsed ? 'yes' : 'no');
  } catch {}
}
function mapData() {
  mapEditor.sync(state.mapLayout, canOpen(5));
  cams.splice(0);
  companies.splice(0);
  const devices = new Map(state.devices.map((device) => [device.id, device]));
  const recorders = new Map();
  for (const channel of state.channels) {
    const device = devices.get(channel.device);
    if (!device) continue;
    let site = recorders.get(device.id);
    if (!site) {
      const index = recorders.size;
      const [x, z] = tehranPosition(
        ((index % 3) - 1) * 0.65,
        0.25 + Math.floor(index / 3) * 0.33 + (index % 2) * 0.28,
      );
      site = { deviceId: device.id, name: device.name, x, z, channels: [] };
      recorders.set(device.id, site);
      companies.push(site);
    }
    site.channels.push(cams.length);
    cams.push([
      device.name,
      channel.name,
      cameraStatus(channel),
      channel.camera_ip,
      channel.ping_status,
      channel.camera_mac,
      channel.video_status,
      channel.id,
    ]);
  }
  if (active !== null || motion) resetMap();
  const stats = [
    cams.length,
    ...['سالم', 'هشدار', 'قطع'].map((status) => cams.filter((c) => c[2] === status).length),
  ];
  document.querySelectorAll('.summary b').forEach((el, i) => (el.textContent = f(stats[i])));
  showNodes();
  resize();
  if (!cams.length)
    details.textContent = t(
      canOpen(5)
        ? 'برای نمایش دوربین‌ها، از تب دستگاه‌ها یک رکوردر اضافه کنید.'
        : 'هنوز دوربینی برای نمایش ثبت نشده است.',
    );
}
function pickPage(i) {
  location.hash = routes[i];
  if (page === i) render();
}
const isWallPage = (index) => index === 1 || index === 2;
function syncAdministrationNav(openActivePage = false) {
  const visible = canOpen(6);
  const activeLink = visible && administrationLinks.find((link) => link.hash === '#' + routes[page]);
  administrationNav.hidden = !visible;
  administrationToggle.classList.toggle('current', Boolean(activeLink));
  for (const link of administrationLinks) {
    if (link === activeLink) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (activeLink && openActivePage) setAdministrationExpanded(true);
}
function render() {
  if (!session.user) return;
  const requested = Math.max(0, routes.indexOf(location.hash.slice(1)));
  const nextPage = requested !== 4 && (requested === 8 || requested === 11 || canOpen(requested))
    ? requested : 0;
  if (requested !== nextPage) history.replaceState(null, '', '#dashboard');
  if (page !== nextPage && (isWallPage(page) || isWallPage(nextPage))) {
    closeExpandedTile();
    if (isWallPage(page)) wallViews.set(page, {
      ...currentWallLayout(), selectedTile, wallPages, wallPageIndex, wallStreamMode,
    });
    const saved = wallViews.get(nextPage);
    applyWallLayout(saved ?? { layout: 4, columns: 2, mediaIds: [], streamModes: [] });
    selectedTile = saved?.selectedTile ?? 0;
    wallPages = saved?.wallPages ?? [];
    wallPageIndex = saved?.wallPageIndex ?? 0;
    wallStreamMode = saved?.wallStreamMode ?? 'sub';
    if (nextPage === 1) {
      wallPlaying = true;
      if (pendingCamera !== undefined) showSingleCamera(pendingCamera);
    }
    pendingCamera = undefined;
  }
  const changedPage = page !== nextPage;
  page = nextPage;
  closeCameraMenu();
  if (page !== 1) clearTimeout(wallRotationTimer);
  dashboard.hidden = page !== 0;
  workspace.hidden = !page;
  $('#adminNav').hidden = !canOpen(5);
  document.body.classList.toggle('live-view', isWallPage(page));
  document.body.classList.toggle('nav-collapsed', navigationCollapsed);
  navItems.forEach((el, i) => {
    if (el === administrationToggle || el.matches('.account-nav')) return;
    el.hidden = !canOpen(i);
    if (el.matches('[aria-disabled="true"]')) return;
    el.classList.toggle('current', i === page);
    el.onclick = () => pickPage(i);
    el.tabIndex = 0;
    el.onkeydown = (e) => {
      if (['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        pickPage(i);
      }
    };
  });
  syncAdministrationNav(changedPage);
  const accountLink = $('.account-nav');
  accountLink.classList.toggle('current', page === 8);
  if (page === 8) accountLink.setAttribute('aria-current', 'page');
  else accountLink.removeAttribute('aria-current');
  const backupsLink = $('#backup-nav');
  $('#mfa-nav').hidden = !session.mfa || !canOpen(13);
  backupsLink.hidden = !canOpen(12);
  backupsLink.classList.toggle('current', page === 12);
  if (page === 12) backupsLink.setAttribute('aria-current', 'page');
  else backupsLink.removeAttribute('aria-current');
  const username = esc(session.user.name);
  const toggle =
    '<button type="button" class="secondary sidebar-toggle" data-action="toggleNavigation" aria-controls="main-navigation" aria-expanded="' +
    !navigationCollapsed +
    '" aria-label="' +
    t('باز و بسته کردن منو') +
    '" title="' +
    t('باز و بسته کردن منو') +
    '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>';
  const account =
    '<div class="account-menu"><button type="button" class="secondary account-avatar" data-action="account" aria-expanded="false" aria-controls="account-card" title="' +
    username +
    '" aria-label="' +
    t('حساب') +
    ' ' +
    username +
    '">' +
    esc(Array.from(session.user.name)[0]?.toLocaleUpperCase() || '؟') +
    '</button><section class="account-card" id="account-card" aria-label="' +
    t('حساب کاربری') +
    '" hidden>' +
    '<dl><dt>' +
    t('نام کاربری') +
    '</dt><dd><bdi>' +
    username +
    '</bdi></dd><dt>' +
    t('نقش') +
    '</dt><dd>' +
    t(roles[session.user.role]) +
    '</dd></dl>' +
    '<div class="account-actions">' + action('تغییر رمز عبور', 'changePassword') +
    iconAction('خروج', 'logout', 'logout') +
    '</div></section></div>';
  document.querySelector('header').innerHTML =
    '<div class="btns header-nav">' +
    toggle +
    '<span class="crumb"><bdi>Nodra VMS</bdi>　 /　 ' +
    t(pages[page]) +
    '</span></div><div class="btns">' +
    languageButton() +
    account +
    '</div>';
  stopLiveStreams();
  stopArchiveTiles();
  workspace.replaceChildren();
  if (!page) {
    mapData();
    return;
  }
  const subtitles = [
    '',
    'پایش هم‌زمان تصویر کانال‌ها',
    '',
    'پیگیری خطاهای اتصال و هشدارها',
    'نگهداری یادداشت‌ها و کلیپ‌های بررسی حادثه',
    'ثبت رکوردر و کشف کانال‌ها',
    '',
    'بررسی رخدادها و خطاهای سرویس',
    '',
    '',
    '',
  ];
  workspace.innerHTML =
    '<div class="intro"><h1>' +
    t(pages[page]) +
    '</h1>' +
    (isWallPage(page) || !subtitles[page] ? '' : '<p class="mut">' + t(subtitles[page]) + '</p>') +
    '</div><div id="contents"></div>';
  [
    null, livePage, livePage, eventPage, casePage, devicePage, accessPage, logsPage,
    accountPage, groupsPage, usersPage, passwordPage, backupsPage, mfaAdminPage,
  ][page]();
}
const presets = [1, 4, 9, 16, 25];
const validLayout = (n) => Number.isInteger(n) && n >= 1 && n <= wallPageCapacity;
const currentWallLayout = () => ({ layout, columns, mediaIds, streamModes });
function recorderChannels(recorder) {
  return state.channels.filter((channel) => channel.device === Number(recorder.dataset.recorder));
}
function splitWallPages(cameras) {
  const result = [];
  for (let offset = 0; offset < cameras.length; offset += wallPageCapacity) {
    const ids = cameras.slice(offset, offset + wallPageCapacity).map((channel) => channel.id);
    result.push({
      layout: ids.length,
      columns: Math.ceil(Math.sqrt(ids.length)),
      mediaIds: ids,
      streamModes: [],
    });
  }
  return result;
}
function applyWallLayout(view) {
  ({ layout, columns, mediaIds, streamModes } = view);
  selectedTile = 0;
}
function playRecorder(id) {
  const recorder = workspace.querySelector('.camera-recorder[data-recorder="' + id + '"]');
  const cameras = recorder && recorderChannels(recorder);
  if (cameras?.length) showRecorder(recorder, cameras);
  else toast('دوربینی ثبت نشده است.');
}
function showRecorder(recorder, cameras) {
  wallPlaying = true;
  const views = splitWallPages(cameras);
  recorder.open = true;
  wallPages = views.length > 1 ? views : [];
  wallPageIndex = 0;
  applyWallLayout(views[0]);
  livePage();
}
function scheduleWallRotation() {
  clearTimeout(wallRotationTimer);
  if (
    page !== 1 ||
    !wallPlaying ||
    document.hidden ||
    modal.open ||
    wallPages.length < 2 ||
    expandedTile ||
    document.fullscreenElement?.matches('.tile')
  )
    return;
  wallRotationTimer = setTimeout(
    () => selectWallPage((wallPageIndex + 1) % wallPages.length),
    wallRotationDelay,
  );
}
function selectWallPage(index) {
  if (!Number.isInteger(index) || !wallPages[index]) return;
  if (index !== wallPageIndex) {
    const wall = workspace.querySelector('.wall');
    detachWallPage(wallRequests.get(wallPageIndex));
    wallPageIndex = index;
    applyWallLayout(wallPages[index]);
    if (!wall) {
      livePage();
      return;
    }
    wall.className = 'wall';
    wall.style.setProperty('--columns', columns);
    wall.style.setProperty('--rows', Math.ceil(layout / columns));
    wall.innerHTML = wallTiles();
    workspace.querySelector('[data-change="wall-page"]').value = String(index);
    const layoutControl = workspace.querySelector('[data-change="layout"]');
    layoutControl.options[0].textContent = wallLayoutLabel();
    layoutControl.value = '';
    resumeLiveStreams();
  }
  scheduleWallRotation();
}
function renderTile(i) {
  const channel = state.channels.find((c) => c.id === Number(mediaIds[i]));
  const mode = streamMode(channel, streamModes[i]);
  const stream = channel && page === 1
    ? markup(' <select aria-label="جریان تصویر ') +
      f(i + 1) +
      '" data-change="stream" data-tile-index="' +
      i +
      '">' +
      '<option value="sub" ' +
      (mode === 'sub' ? 'selected ' : '') +
      (!channel.has_sub ? 'disabled' : '') +
      '>Substream</option>' +
      option('main', 'Mainstream', mode) +
      '</select>'
    : '';
  const feed = channel ? channel.id + ':' + mode : '';
  const image =
    page === 2
      ? '<div class="tile-media"><video data-archive-tile="' +
        channel?.id +
        '" muted playsinline preload="none" hidden></video>' +
        markup('<div class="idle" role="status">آمادهٔ بازپخش؛ بازه را انتخاب کنید.</div></div>')
      : '<div class="tile-media" data-wall-feed="' +
        feed +
        '"><video muted autoplay playsinline hidden></video><img alt="" hidden>' +
        '<div class="idle feed-status" role="status">' +
        t(wallPlaying ? 'در حال اتصال…' : 'پخش متوقف است.') + '</div></div>';
  return (
    '<article class="tile' +
    (i === selectedTile ? ' selected' : '') +
    '" data-index="' +
    i +
    '" data-assigned="' +
    Boolean(channel) +
    markup('" tabindex="0" aria-label="تصویر ') +
    f(i + 1) +
    (channel ? '، ' + esc(channel.name) : '') +
    '"><div class="tile-head"><span>' +
    esc(channel?.name || t('تصویر') + ' ' + f(i + 1)) +
    '</span>' +
    stream +
    '</div>' +
    (channel ? image : markup('<div class="idle">انتخاب دوربین</div>')) +
    (channel && page === 2 ? archiveControls(false) : '') +
    '</article>'
  );
}
function markTile(i) {
  selectedTile = i;
  document
    .querySelectorAll('.wall .tile')
    .forEach((tile) => tile.classList.toggle('selected', Number(tile.dataset.index) === i));
}
async function updateTile(i) {
  const tile = document.querySelector('.wall [data-index="' + i + '"]');
  const request = wallRequests.get(wallPageIndex);
  if (request) {
    for (const [key, feed] of request.feeds) {
      if (feed.slot !== i) continue;
      detachWallFeed(feed);
      request.feeds.delete(key);
    }
  }
  tile.outerHTML = renderTile(i);
  if (!request) {
    resumeLiveStreams();
    return;
  }
  const element = document.querySelector('.wall [data-index="' + i + '"] [data-wall-feed]');
  if (!element) return;
  const [channel, mode] = element.dataset.wallFeed.split(':');
  await replaceWallFeed(request, { slot: i, channel, mode, element });
}
async function replaceWallFeed(request, feed, format) {
  const key = request.nextKey++;
  request.feeds.set(key, feed);
  try {
    await request.ready;
    if (request.signal.aborted) return;
    await api('wallslot', {
      wall: request.wallId,
      index: feed.slot,
      key,
      channel: feed.channel,
      mode: feed.mode,
      format,
    });
  } catch (error) {
    if (!request.signal.aborted && feed.element)
      feed.element.lastElementChild.textContent = t('تغییر جریان انجام نشد');
  }
}
function pickCamera(id) {
  const channel = state.channels.find((c) => c.id === id);
  if (!channel) return;
  const playback = page === 2;
  const slot = selectedTile;
  if (Number(mediaIds[slot]) === id && (playback || wallRequests.has(wallPageIndex))) return;
  const tile = playback && workspace.querySelector('.wall [data-index="' + slot + '"]');
  if (playback && !tile) return;
  const wasEmpty = !mediaIds[slot];
  mediaIds[slot] = id;
  if (tile) {
    const leader = archiveLeader();
    const position = leader && archivePosition(leader);
    const playing = leader && archiveSessions.get(leader).playing;
    if (expandedTile === tile || document.fullscreenElement === tile) closeExpandedTile();
    stopArchiveTiles(tile);
    tile.outerHTML = renderTile(slot);
    const player = workspace.querySelector('.wall [data-index="' + slot + '"] video');
    if (selectedArchiveRange && leader && player) {
      startArchivePlayer(player, selectedArchiveRange, position, playing);
    }
    syncArchiveControls();
  } else {
    const control = workspace.querySelector('[data-action="toggleWall"]');
    if (control) control.outerHTML = wallPlayControl();
    updateTile(slot);
  }
  if (wasEmpty) {
    for (let offset = 1; offset < layout; offset++) {
      const next = (slot + offset) % layout;
      if (!mediaIds[next]) {
        markTile(next);
        break;
      }
    }
  }
}
function setStream(i, mode) {
  streamModes[i] = mode;
  workspace.querySelector('[data-change="wall-stream"]').value = wallStreamSelection();
  updateTile(i);
}
function streamMode(channel, override) {
  return channel?.has_sub && (override || wallStreamMode) !== 'main' ? 'sub' : 'main';
}
function wallStreamSelection() {
  const views = wallPages.length ? wallPages : [currentWallLayout()];
  return views.some((view) => view.streamModes.some(Boolean)) ? '' : wallStreamMode;
}
function setWallStream(mode) {
  wallStreamMode = mode;
  streamModes.length = 0;
  for (const view of wallPages) view.streamModes.length = 0;
  livePage();
}
const wallRequests = new Map();
const wallStreamCapacity = 32;
const wallVideoBytes = 4 * 1024 * 1024;
const wallMp4 =
  typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E"');
class WallVideo {
  constructor(video, init, fragments, onError) {
    this.video = video;
    this.events = new AbortController();
    this.source = new MediaSource();
    this.address = URL.createObjectURL(this.source);
    this.queue = [init.data, ...fragments];
    this.bytes = this.queue.reduce((size, part) => size + part.byteLength, 0);
    const options = { signal: this.events.signal };
    this.fail = () => {
      if (!this.events.signal.aborted) onError();
    };
    video.addEventListener('error', this.fail, options);
    video.addEventListener(
      'loadeddata',
      () => {
        video.hidden = false;
        video.parentElement.lastElementChild.hidden = true;
        video.play().catch(this.fail);
      },
      options,
    );
    this.source.addEventListener(
      'sourceopen',
      () => {
        try {
          this.buffer = this.source.addSourceBuffer(init.type);
          this.buffer.addEventListener('error', this.fail, options);
          this.buffer.addEventListener('updateend', () => this.pump(), options);
          this.pump();
        } catch (error) {
          this.fail();
        }
      },
      { ...options, once: true },
    );
    video.src = this.address;
  }
  append(part) {
    if (this.bytes + part.byteLength > wallVideoBytes || this.queue.length >= 100) return false;
    this.queue.push(part);
    this.bytes += part.byteLength;
    this.pump();
    return true;
  }
  pump() {
    if (!this.buffer || this.buffer.updating || this.events.signal.aborted) return;
    try {
      const ranges = this.buffer.buffered;
      if (ranges.length) {
        const start = ranges.start(0),
          end = ranges.end(ranges.length - 1);
        if (this.video.currentTime < start || end - this.video.currentTime > 1.5) {
          this.video.currentTime = Math.max(ranges.start(ranges.length - 1), end - 0.25);
        }
        if (this.video.currentTime - start > 6) {
          this.buffer.remove(0, this.video.currentTime - 3);
          return;
        }
      }
      const next = this.queue.shift();
      if (next) {
        this.bytes -= next.byteLength;
        this.buffer.appendBuffer(next);
      }
    } catch (error) {
      this.fail();
    }
  }
  close() {
    this.events.abort();
    this.video.hidden = true;
    this.video.removeAttribute('src');
    this.video.load();
    URL.revokeObjectURL(this.address);
  }
}
function clearWallFeed(feed) {
  feed.player?.close();
  feed.player = null;
  if (!feed.element) return;
  const image = feed.element.querySelector('img');
  if (image.hasAttribute('src')) URL.revokeObjectURL(image.src);
  image.removeAttribute('src');
  image.hidden = true;
  feed.element.lastElementChild.hidden = false;
}
function detachWallFeed(feed) {
  clearWallFeed(feed);
  feed.element = null;
}
function detachWallPage(request) {
  if (request) for (const feed of request.feeds.values()) detachWallFeed(feed);
}
function stopLiveStreams() {
  for (const request of wallRequests.values()) {
    request.abort();
    detachWallPage(request);
  }
  wallRequests.clear();
}
function resumeLiveStreams() {
  if (page !== 1 || !wallPlaying || document.hidden) return;
  const views = wallPages.length ? wallPages : [currentWallLayout()];
  // Prioritize the visible page and leave a browser connection for API calls.
  const indices = [];
  let streams = 0;
  for (const index of new Set([wallPageIndex, ...views.keys()])) {
    const count = views[index].mediaIds.slice(0, views[index].layout).filter(Boolean).length;
    if (!count || indices.length === 5 || streams + count > wallStreamCapacity) continue;
    streams += count;
    indices.push(index);
  }
  for (const [index, request] of wallRequests) {
    if (index !== wallPageIndex || !indices.includes(index)) detachWallPage(request);
    if (!indices.includes(index)) {
      wallRequests.delete(index);
      request.abort();
    }
  }
  for (const index of indices) {
    if (!wallRequests.has(index)) readWall(index, views[index]);
  }
  const request = wallRequests.get(wallPageIndex);
  if (!request) return;
  for (const [key, feed] of request.feeds) {
    feed.element = workspace.querySelector('.wall [data-index="' + feed.slot + '"] [data-wall-feed]');
    paintWallFeed(request, key, feed);
  }
}
function paintWallFeed(request, key, feed) {
  if (!feed.element?.isConnected) return;
  const status = feed.element.lastElementChild;
  if (feed.unavailable) {
    status.textContent = t('تصویر در دسترس نیست؛ اتصال مجدد…');
  } else if (feed.jpeg) {
    const image = feed.element.querySelector('img');
    if (image.hasAttribute('src')) URL.revokeObjectURL(image.src);
    image.src = URL.createObjectURL(feed.jpeg);
    image.hidden = false;
    status.hidden = true;
  } else if (feed.init && feed.fragments?.length && !feed.player) {
    const video = feed.element.querySelector('video');
    feed.player = new WallVideo(video, feed.init, feed.fragments, () => {
      if (request.signal.aborted || request.feeds.get(key) !== feed || !feed.element) return;
      clearWallFeed(feed);
      request.feeds.delete(key);
      replaceWallFeed(
        request,
        { slot: feed.slot, channel: feed.channel, mode: feed.mode, element: feed.element },
        'jpeg',
      );
    });
  }
}
function receiveWallPacket(request, key, feed, packet) {
  if (!packet.length) {
    clearWallFeed(feed);
    feed.unavailable = true;
    feed.init = feed.jpeg = feed.fragments = null;
  } else if (packet[0] === 0xff) {
    if (feed.init) clearWallFeed(feed);
    feed.unavailable = false;
    feed.init = feed.fragments = null;
    feed.jpeg = new Blob([packet], { type: 'image/jpeg' });
  } else if (packet[0] === 1) {
    clearWallFeed(feed);
    const end = packet.indexOf(0, 1);
    const codec = new TextDecoder().decode(packet.subarray(1, end));
    const type = 'video/mp4; codecs="' + codec + '"';
    if (!wallMp4 || !MediaSource.isTypeSupported(type)) {
      request.feeds.delete(key);
      replaceWallFeed(
        request,
        { slot: feed.slot, channel: feed.channel, mode: feed.mode, element: feed.element },
        'jpeg',
      );
      return;
    }
    feed.unavailable = false;
    feed.jpeg = feed.fragments = null;
    feed.init = { type, data: packet.slice(end + 1) };
  } else if (feed.init && (packet[0] === 2 || packet[0] === 3)) {
    const fragment = packet.slice(1);
    if (packet[0] === 2) {
      feed.fragments = [];
      feed.fragmentBytes = 0;
    }
    if (feed.fragments) {
      feed.fragmentBytes += fragment.byteLength;
      if (feed.fragmentBytes > wallVideoBytes || feed.fragments.length >= 100) feed.fragments = null;
      else feed.fragments.push(fragment);
    }
    if (feed.player) {
      if (feed.player.append(fragment)) return;
      clearWallFeed(feed);
      if (packet[0] !== 2) feed.fragments = null;
    }
  }
  paintWallFeed(request, key, feed);
}
async function readWall(pageIndex, view) {
  const request = new AbortController();
  request.wallId = crypto.randomUUID();
  request.feeds = new Map();
  request.nextKey = 25;
  const params = new URLSearchParams({
    wall: request.wallId,
    dense: view.layout > 6 ? '1' : '0',
    format: wallMp4 ? 'mp4' : 'jpeg',
  });
  for (let slot = 0; slot < view.layout; slot++) {
    const channel = state.channels.find((c) => c.id === Number(view.mediaIds[slot]));
    if (!channel) continue;
    const mode = streamMode(channel, view.streamModes[slot]);
    request.feeds.set(slot, { slot, channel: channel.id, mode });
    params.append('feed', slot + ':' + channel.id + ':' + mode);
  }
  if (!request.feeds.size) return;
  wallRequests.set(pageIndex, request);
  let reader;
  try {
    const response = await (request.ready = fetch('/api/wall?' + params, {
      signal: request.signal,
    }).then((response) => {
      if (response.status === 401) {
        session = {};
        location.replace('/');
        request.abort();
      }
      if (!response.ok || !response.body) throw Error('پخش دیوار تصویر شروع نشد.');
      return response;
    }));
    reader = response.body.getReader();
    let remainder = new Uint8Array();
    while (!request.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = new Uint8Array(remainder.length + value.length);
      bytes.set(remainder);
      bytes.set(value, remainder.length);
      const header = new DataView(bytes.buffer);
      let offset = 0;
      while (bytes.length - offset >= 6) {
        const index = header.getUint16(offset),
          size = header.getUint32(offset + 2);
        if (bytes.length - offset < 6 + size) break;
        const feed = request.feeds.get(index);
        if (feed) receiveWallPacket(request, index, feed, bytes.subarray(offset + 6, offset + 6 + size));
        offset += 6 + size;
      }
      remainder = bytes.slice(offset);
    }
  } catch (error) {
    if (!request.signal.aborted) toast(error.message);
  } finally {
    reader?.releaseLock();
    detachWallPage(request);
    if (wallRequests.get(pageIndex) === request) {
      wallRequests.delete(pageIndex);
      if (!request.signal.aborted) setTimeout(resumeLiveStreams, 3000);
    }
  }
}
function suspendWall() {
  clearTimeout(wallRotationTimer);
  stopLiveStreams();
}
function resumeWall() {
  resumeLiveStreams();
  scheduleWallRotation();
}
function wallPlayControl() {
  const playing = wallPlaying && mediaIds.some(Boolean);
  return iconAction(playing ? 'توقف پخش' : 'شروع پخش', 'toggleWall', playing ? 'pause' : 'play');
}
function toggleWall() {
  if (page !== 1) return;
  if (!mediaIds.some(Boolean)) return toast('ابتدا یک دوربین انتخاب کنید.');
  wallPlaying = !wallPlaying;
  const control = workspace.querySelector('[data-action="toggleWall"]');
  control.outerHTML = wallPlayControl();
  workspace.querySelector('[data-action="toggleWall"]').focus({ preventScroll: true });
  if (wallPlaying) resumeWall();
  else suspendWall();
  for (const status of workspace.querySelectorAll('[data-wall-feed] .feed-status')) {
    if (!status.hidden || !wallPlaying) status.textContent = t(wallPlaying ? 'در حال اتصال…' : 'پخش متوقف است.');
  }
}
document.addEventListener('visibilitychange', () => (document.hidden ? suspendWall() : resumeWall()));
document.addEventListener('fullscreenchange', scheduleWallRotation);
window.addEventListener('pagehide', suspendWall);
window.addEventListener('pageshow', resumeWall);
const wallLayoutLabel = () => f(layout) + ' ' + t('تصویر') + ' · ' + t('چیدمان');
const wallTiles = () => Array.from({ length: layout }, (_, i) => renderTile(i)).join('');
function wallPageSelector() {
  if (wallPages.length < 2) return '';
  const label = t('صفحهٔ دیوار تصویر');
  return (
    '<select aria-label="' +
    label +
    '" data-change="wall-page">' +
    wallPages
      .map((_, i) => option(i, t('صفحه') + ' ' + f(i + 1) + ' / ' + f(wallPages.length), wallPageIndex))
      .join('') +
    '</select>'
  );
}
function livePage() {
  closeExpandedTile();
  suspendWall();
  stopArchiveTiles();
  const streamSelection = wallStreamSelection();
  const tools =
    '<div class="btns wall-controls">' +
    (page === 1 ? wallPlayControl() : '<div class="archive-stream-controls">' + action('انتخاب بازه', 'editArchiveRange')) +
    markup(
      '<select aria-label="جریان همهٔ دوربین‌ها" data-change="wall-stream"' +
      (page === 2 ? ' disabled>' : '>'),
    ) +
    '<option value="" disabled' +
    (!streamSelection ? ' selected' : '') +
    '>' +
    t('جریان همهٔ دوربین‌ها') +
    '</option>' +
    option('main', 'Mainstream', streamSelection) +
    option('sub', 'Substream', streamSelection) +
    '</select>' +
    (page === 2 ? '</div>' : '') +
    markup('<select aria-label="تعداد تصاویر" data-change="layout">') +
    '<option value="" selected disabled>' +
    wallLayoutLabel() +
    '</option>' +
    presets.map((n) => option(n, f(n) + ' ' + t('تصویر'), '')).join('') +
    option('custom', 'سفارشی', '') +
    '</select>' +
    markup(
      '<button class="secondary fullscreen-button" type="button" data-action="fullWall" title="تمام‌صفحه" aria-label="تمام‌صفحه">',
    ) +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg></button></div>';
  const openRecorders = new Set(
    [...workspace.querySelectorAll('.camera-recorder[open]')].map((group) =>
      Number(group.dataset.recorder),
    ),
  );
  const list = state.devices
    .map((device) => {
      const cameras = state.channels.filter((channel) => channel.device === device.id);
      return (
        '<details class="camera-recorder" data-recorder="' +
        device.id +
        '" ' +
        (openRecorders.has(device.id) ? 'open' : '') +
        '><summary>' +
        esc(device.name) +
        '</summary>' +
        '<div class="recorder-channels">' +
        (cameras.map((channel) => action(esc(channel.name), 'pickCamera', false, channel.id)).join('') ||
          empty('دوربینی ثبت نشده است.')) +
        '</div></details>'
      );
    })
    .join('');
  contents.innerHTML =
    '<div class="live-stage"><section class="pane"><div class="panehead"><div class="wall-title"><h2>' +
    t('دیوار تصویر') +
    '</h2>' +
    wallPageSelector() +
    '</div>' +
    tools +
    '</div>' +
    (page === 2 ? '<p class="mut wall-range-summary" id="archiveRangeSummary" role="status" hidden></p>' : '') +
    (page === 2 ? '<div class="archive-stage">' : '') +
    '<div class="wall-viewport"><div class="wall" style="--columns:' +
    columns +
    ';--rows:' +
    Math.ceil(layout / columns) +
    '">' +
    wallTiles() +
    '</div></div>' +
    (page === 2 ? archiveControls(true) + '</div>' : '') + '</section>' +
    markup('<aside class="pane camera-list" aria-label="رکوردرها"><h2>رکوردرها</h2>') +
    (list || empty('هنوز کانالی ثبت نشده است.')) +
    '</aside></div>';
  resumeWall();
}
async function fullWall() {
  const wall = document.querySelector('.wall');
  if (!wall.querySelector('[data-assigned="true"]')) {
    toast('ابتدا یک دوربین انتخاب کنید.');
    return;
  }
  await (wall.closest('.archive-stage') || wall).requestFullscreen();
}
function changeLayout(cols, rows) {
  if (!validLayout(cols) || !validLayout(rows) || !validLayout(cols * rows)) return false;
  wallPages = [];
  wallPageIndex = 0;
  applyWallLayout({ layout: cols * rows, columns: cols, mediaIds: [], streamModes: [] });
  livePage();
  return true;
}
function customLayout() {
  clearTimeout(wallRotationTimer);
  const dimension = (name, label, value) =>
    row(
      label,
      '<input type="number" dir="ltr" name="' +
        name +
        '" min="1" max="25" step="1" required value="' +
        value +
        '">',
    );
  modal.addEventListener(
    'close',
    () => {
      if (isWallPage(page)) {
        const select = document.querySelector('[data-change="layout"]');
        if (select) select.value = '';
        scheduleWallRotation();
      }
    },
    { once: true },
  );
  popup(
    'چیدمان سفارشی',
    '<form><div class="fields">' +
      dimension('cols', 'ستون (عرض)', columns) +
      dimension('rows', 'ردیف (ارتفاع)', Math.ceil(layout / columns)) +
      markup(
        '</div><p class="feedback" role="alert"></p><button class="primary">اعمال چیدمان</button></form>',
      ),
  );
  modal.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const fields = e.currentTarget.elements,
      cols = fields.cols.valueAsNumber,
      rows = fields.rows.valueAsNumber;
    if (!validLayout(cols * rows)) {
      e.currentTarget.querySelector('.feedback').textContent = t('حداکثر ۲۵ تصویر قابل نمایش است.');
      return;
    }
    if (changeLayout(cols, rows)) modal.close();
  };
}
const persianDate = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'UTC',
});
function persianParts(date) {
  const parts = Object.fromEntries(persianDate.formatToParts(date).map((p) => [p.type, p.value]));
  return [Number(parts.year), Number(parts.month), Number(parts.day)];
}
const pad = (n) => String(n).padStart(2, '0');
function archiveDay(date) {
  const [year, month, day] = persianParts(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  return year + '/' + pad(month) + '/' + pad(day);
}
function archiveTime(date) {
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
}
function parsePersian(date, time) {
  const normalized = date
    .trim()
    .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(normalized);
  if (!match) throw Error('تاریخ شمسی را به صورت سال/ماه/روز وارد کنید.');
  const [y, m, d] = match.slice(1).map(Number);
  if (y < 1200 || y > 1600 || m < 1 || m > 12 || d < 1 || d > 31) throw Error('تاریخ شمسی نامعتبر است.');
  const target = y * 10000 + m * 100 + d,
    dayMs = 86400000;
  let lo = Date.UTC(y + 621, 0, 1) / dayMs,
    hi = Date.UTC(y + 622, 11, 31) / dayMs;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2),
      [py, pm, pd] = persianParts(mid * dayMs),
      current = py * 10000 + pm * 100 + pd;
    if (current < target) {
      lo = mid + 1;
      continue;
    }
    if (current > target) {
      hi = mid - 1;
      continue;
    }
    const gregorian = new Date(mid * dayMs),
      [hours, minutes, seconds = 0] = time.split(':').map(Number);
    const local = new Date(
      gregorian.getUTCFullYear(),
      gregorian.getUTCMonth(),
      gregorian.getUTCDate(),
      hours,
      minutes,
      seconds,
    );
    if (!Number.isFinite(+local) || local.getHours() !== hours || local.getMinutes() !== minutes) break;
    return Math.floor(+local / 1000);
  }
  throw Error('تاریخ شمسی یا ساعت محلی نامعتبر است.');
}
function archiveCalendar(name, value = '') {
  return '<div class="archive-date-field"><label for="' + name + '">' + t('تاریخ شمسی') +
    '</label><div class="archive-date-trigger"><input id="' + name + '" name="' + name +
    '" type="text" dir="ltr" placeholder="' + f(archiveDay(new Date())) + '" value="' + value +
    '" required' + (name === 'endDate' ? ' readonly' : '') + '>' +
    '<button type="button" class="secondary" aria-label="' + t('باز کردن تقویم') +
    '" aria-expanded="false" aria-controls="' + name + 'Calendar">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v15H4zM8 3v6m8-6v6M4 11h16"/></svg>' +
    '</button></div><div class="archive-calendar" id="' + name + 'Calendar" hidden></div></div>';
}
function bindArchiveCalendar(input, limits = () => ['', '']) {
  const trigger = input.nextElementSibling;
  const panel = input.closest('.archive-date-field').querySelector('.archive-calendar');
  const form = input.form;
  const fa = language !== 'en';
  const monthLabel = new Intl.DateTimeFormat(fa ? 'fa-IR-u-ca-persian' : 'en-u-ca-persian', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  const weekdays = fa ? ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  let year, month;
  function close() {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  function renderCalendar(focus) {
    const monthKey = year + '/' + pad(month);
    const local = new Date(parsePersian(monthKey + '/01', '12:00') * 1000);
    const first = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
    const [min, max] = limits();
    let selected = '';
    try {
      selected = archiveDay(new Date(parsePersian(input.value, '12:00') * 1000));
    } catch {}
    const today = archiveDay(new Date());
    const prevKey = (month === 1 ? year - 1 : year) + '/' + pad(month === 1 ? 12 : month - 1);
    const nextKey = (month === 12 ? year + 1 : year) + '/' + pad(month === 12 ? 1 : month + 1);
    const previous = year === 1200 && month === 1 || min && prevKey < min.slice(0, 7);
    const next = year === 1600 && month === 12 || max && nextKey > max.slice(0, 7);
    const offset = (local.getDay() + 1) % 7;
    let days = weekdays.map((day) => '<span class="archive-weekday">' + day + '</span>').join('');
    days += '<span aria-hidden="true"></span>'.repeat(offset);
    for (let day = 1; day <= 31; day++) {
      if (persianParts(first + (day - 1) * 86400000)[1] !== month) break;
      const key = monthKey + '/' + pad(day);
      days += '<button type="button" data-day="' + key + '" aria-pressed="' + (key === selected) + '"' +
        (key === today ? ' aria-current="date"' : '') +
        (min && key < min || max && key > max ? ' disabled' : '') + '>' + f(day) + '</button>';
    }
    panel.innerHTML = '<div class="archive-calendar-head"><strong aria-live="polite">' +
      monthLabel.format(first) + '</strong><div class="archive-month-buttons">' +
      '<button type="button" data-month="-1" aria-label="' + t('ماه قبل') + '"' +
      (previous ? ' disabled' : '') + '>' + (fa ? '›' : '‹') + '</button>' +
      '<button type="button" data-month="1" aria-label="' + t('ماه بعد') + '"' +
      (next ? ' disabled' : '') + '>' + (fa ? '‹' : '›') + '</button></div></div>' +
      '<div class="archive-calendar-grid">' + days + '</div>';
    if (focus) (panel.querySelector(focus + ':not(:disabled)') ||
      panel.querySelector('[data-day]:not(:disabled)'))?.focus();
  }
  function open() {
    form.querySelectorAll('.archive-date-trigger button[aria-expanded="true"]').forEach((button) => button.click());
    let initial;
    try {
      initial = archiveDay(new Date(parsePersian(input.value, '12:00') * 1000));
    } catch {
      initial = limits()[0] || archiveDay(new Date());
    }
    [year, month] = initial.split('/').map(Number);
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    renderCalendar('[aria-pressed="true"]');
  }
  trigger.onclick = () => panel.hidden ? open() : close();
  if (input.readOnly) input.onclick = () => { if (panel.hidden) open(); };
  panel.onclick = (event) => {
    const day = event.target.closest('[data-day]');
    if (day) {
      input.value = f(day.dataset.day);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      close();
      trigger.focus();
      return;
    }
    const direction = event.target.closest('[data-month]')?.dataset.month;
    if (!direction) return;
    month += Number(direction);
    if (month < 1) { month = 12; year--; }
    if (month > 12) { month = 1; year++; }
    renderCalendar('[data-month="' + direction + '"]');
  };
  panel.onkeydown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
    trigger.focus();
  };
  return close;
}
const maxReplaySeconds = 2 * 24 * 60 * 60;
let selectedArchiveRange = null;
const archiveStreams = new Map();
const archiveSessions = new Map();
let archiveMaster = null;
let archiveControlsFrame = 0;

function archiveControls(group) {
  const button = (command, label, content) =>
    '<button type="button" data-replay-command="' + command + '" title="' + esc(t(label)) +
    '" aria-label="' + esc(t(label)) + '" disabled>' + content + '</button>';
  return '<div class="archive-player' + (group ? ' archive-player-all' : '') +
    '" role="group" aria-label="' + esc(t(group ? 'کنترل همهٔ دوربین‌ها' : 'کنترل بازپخش دوربین')) + '">' +
    (group ? '<strong>' + t('کنترل همهٔ دوربین‌ها') + '</strong>' : '') +
    '<div class="archive-player-buttons">' +
    button('back', '۱۰ ثانیه عقب', '−' + f(10)) +
    button('toggle', 'پخش بازپخش', '▶') +
    button('forward', '۳۰ ثانیه جلو', '+' + f(30)) +
    '</div><input type="range" min="0" max="0" step="1" value="0" aria-label="' +
    esc(t('زمان بازپخش')) + '" disabled><output dir="ltr">--:--:--</output></div>';
}
function archivePosition(player) {
  const playback = archiveSessions.get(player);
  if (playback.seek !== null) return playback.seek;
  return Math.min(playback.end, playback.origin + (player.currentTime || 0));
}
function archiveLeader() {
  const players = [...archiveSessions.keys()];
  const ready = (player) => !archiveSessions.get(player).failed && player.readyState >= 2;
  if (archiveSessions.has(archiveMaster) && ready(archiveMaster)) return archiveMaster;
  return players.find((player) => ready(player) && !player.paused && !player.ended) ||
    players.find(ready) || (archiveSessions.has(archiveMaster) ? archiveMaster : players[0]);
}
function archiveClock(position) {
  return f(archiveTime(new Date(position * 1000)));
}
function syncArchiveControls() {
  const leader = archiveLeader();
  for (const controls of workspace.querySelectorAll('.archive-player')) {
    const group = controls.classList.contains('archive-player-all');
    const player = group ? leader : controls.closest('.tile')?.querySelector('video');
    const playback = archiveSessions.get(player);
    const playing = group
      ? [...archiveSessions.values()].some((session) => session.playing)
      : !!playback?.playing;
    const slider = controls.querySelector('input');
    const toggle = controls.querySelector('[data-replay-command="toggle"]');
    const label = t(playing ? 'مکث بازپخش' : 'پخش بازپخش');
    toggle.textContent = playing ? '❚❚' : '▶';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    for (const control of controls.querySelectorAll('button,input')) control.disabled = !playback;
    if (!playback) {
      controls.querySelector('output').textContent = '--:--:--';
      continue;
    }
    const duration = playback.end - playback.start;
    slider.max = duration;
    const value = slider.dataset.preview ?? Math.floor(archivePosition(player) - playback.start);
    slider.value = value;
    const clock = archiveClock(playback.start + Number(slider.value));
    slider.setAttribute('aria-valuetext', clock);
    controls.querySelector('output').textContent = clock;
  }
}
function queueArchiveControls() {
  if (archiveControlsFrame) return;
  archiveControlsFrame = requestAnimationFrame(() => {
    archiveControlsFrame = 0;
    syncArchiveControls();
  });
}
function stopArchiveStream(video) {
  const stream = archiveStreams.get(video);
  if (stream) {
    stream.abort();
    if (stream.objectURL) URL.revokeObjectURL(stream.objectURL);
    archiveStreams.delete(video);
  }
  video.onerror = video.onplaying = video.onloadeddata = null;
  if (!video.hasAttribute('src')) return;
  video.pause();
  video.removeAttribute('src');
  video.load();
}
function stopArchiveTiles(container = workspace) {
  for (const video of container.querySelectorAll('video[data-archive-tile]')) {
    const session = archiveSessions.get(video);
    if (session) {
      session.events.abort();
      archiveSessions.delete(video);
    }
    if (archiveMaster === video) archiveMaster = null;
    stopArchiveStream(video);
  }
}
function setArchivePlaying(player, playing) {
  const playback = archiveSessions.get(player);
  playback.playing = playing;
  if (!playing) player.pause();
  else if (playback.failed || player.ended) {
    seekArchive(player, player.ended ? playback.start : archivePosition(player));
  } else if (player.readyState >= 2) player.play().catch(() => {});
}
function seekArchive(player, time) {
  const playback = archiveSessions.get(player);
  const target = Math.max(playback.start, Math.min(playback.end - 1, Math.floor(time)));
  const local = target - playback.origin;
  if (!playback.failed && Array.from({ length: player.buffered.length }, (_, index) => index)
    .some((index) => player.buffered.start(index) <= local && local < player.buffered.end(index))) {
    playback.seek = null;
    player.currentTime = local;
    if (playback.playing) player.play().catch(() => {});
    return;
  }
  if (target === playback.seek && !playback.failed) return;
  stopArchiveStream(player);
  Object.assign(playback, { origin: target, seek: target, failed: false });
  streamArchive(player, '/api/replay?' + new URLSearchParams({
    id: player.dataset.archiveTile, start: target, end: playback.end,
  }), playback);
}
function startArchivePlayer(player, range, time, playing) {
  const playback = { ...range, playing, origin: range.start, seek: null, events: new AbortController() };
  archiveSessions.set(player, playback);
  const options = { signal: playback.events.signal };
  for (const event of ['timeupdate', 'playing', 'loadeddata', 'seeked']) {
    player.addEventListener(event, queueArchiveControls, options);
  }
  player.addEventListener('ended', () => {
    playback.playing = false;
    queueArchiveControls();
  }, options);
  seekArchive(player, time);
}
function controlArchive(control, command) {
  const group = control.classList.contains('archive-player-all');
  const player = group ? archiveLeader() : control.closest('.tile')?.querySelector('video');
  const playback = archiveSessions.get(player);
  if (!playback) return;
  const targets = group ? [...archiveSessions.keys()] : [player];
  const position = archivePosition(player);
  if (group) archiveMaster = player;
  if (command === 'toggle') {
    const playing = !targets.some((target) => archiveSessions.get(target).playing);
    for (const target of targets) {
      if (group && playing && Math.abs(archivePosition(target) - position) >= 1) seekArchive(target, position);
      setArchivePlaying(target, playing);
    }
  } else {
    const time = command === 'seek' ? playback.start + Number(control.querySelector('input').value)
      : position + (command === 'forward' ? 30 : -10);
    for (const target of targets) seekArchive(target, time);
  }
  syncArchiveControls();
}
workspace.addEventListener('click', (event) => {
  const button = event.target.closest('[data-replay-command]');
  if (button) controlArchive(button.closest('.archive-player'), button.dataset.replayCommand);
});
workspace.addEventListener('input', (event) => {
  if (!event.target.matches('.archive-player input')) return;
  event.target.dataset.preview = event.target.value;
  syncArchiveControls();
});
workspace.addEventListener('change', (event) => {
  if (!event.target.matches('.archive-player input')) return;
  delete event.target.dataset.preview;
  controlArchive(event.target.closest('.archive-player'), 'seek');
});
function editArchiveRange() {
  const wall = workspace.querySelector('.wall');
  const channels = [...new Set(mediaIds)].flatMap((id) => {
    const channel = state.channels.find((item) => item.id === id);
    return channel ? [[channel.id, channel.name]] : [];
  });
  if (page !== 2 || !wall) return;
  if (!channels.length) {
    toast('ابتدا یک دوربین انتخاب کنید.');
    return;
  }
  const previous = selectedArchiveRange && new Date(selectedArchiveRange.start * 1000);
  const previousEnd = selectedArchiveRange && new Date(selectedArchiveRange.end * 1000);
  const exportFields = canOpen(4)
    ? '<div class="archive-export"><button type="button" class="secondary" id="archiveExportToggle" aria-controls="archiveExportFields" aria-expanded="false">' +
      t('خروجی MP4 از بازه') + '</button>' +
      '<fieldset class="archive-export-fields" id="archiveExportFields" hidden disabled><div class="fields">' +
      choice('channel', 'دوربین', channels, mediaIds[selectedTile] ?? channels[0][0]) +
      input('name', 'نام کلیپ', 'بازبینی دوربین', 'text', false) +
      choice('case_id', 'پرونده', [[0, 'بدون پرونده'], ...state.cases.map((item) => [item.id, item.name])]) +
      '</div>' +
      markup('<button class="secondary" value="export">ساخت فایل MP4</button></fieldset></div>')
    : '';
  popup(
    'انتخاب بازهٔ بازپخش',
    markup('<form><div class="archive-dates"><fieldset class="rangefield"><legend>شروع بازه</legend>') +
      archiveCalendar('startDate', previous ? f(archiveDay(previous)) : '') +
      row('ساعت محلی', '<input dir="ltr" type="time" step="1" required name="startTime" value="' +
        (previous ? archiveTime(previous) : '') + '">') +
      markup('</fieldset><fieldset class="rangefield" id="archiveEnd" disabled><legend>پایان بازه</legend>') +
      archiveCalendar('endDate') +
      row('ساعت محلی', '<input dir="ltr" type="time" step="1" required name="endTime">') +
      markup('</fieldset></div><p class="mut">حداکثر بازهٔ بازپخش: ۲ روز</p><p class="feedback" role="alert"></p>' +
        '<button class="primary" value="play" disabled>شروع بازپخش</button>') +
      exportFields +
      '</form>',
  );
  const dialogForm = modal.querySelector('form');
  const { startDate, startTime, endDate, endTime } = dialogForm.elements;
  const endFields = dialogForm.querySelector('#archiveEnd');
  const feedback = dialogForm.querySelector('.feedback');
  const play = dialogForm.querySelector('[value="play"]');
  const exportToggle = dialogForm.querySelector('#archiveExportToggle');
  let firstAllowed, lastAllowed, actionsBusy = false;
  bindArchiveCalendar(startDate);
  const closeEndCalendar = bindArchiveCalendar(endDate, () =>
    [firstAllowed ? archiveDay(firstAllowed) : '', lastAllowed ? archiveDay(lastAllowed) : '']);
  const endKey = () => endDate.value.replace(/[۰-۹]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
  function syncRange() {
    const first = firstAllowed && archiveDay(firstAllowed);
    const last = lastAllowed && archiveDay(lastAllowed);
    endTime.min = endKey() === first ? archiveTime(firstAllowed) : '';
    endTime.max = endKey() === last ? archiveTime(lastAllowed) : '';
    const invalid = endTime.validity.rangeUnderflow || endTime.validity.rangeOverflow;
    feedback.textContent = invalid ? t('پایان بازه باید بعد از شروع بازه و حداکثر دو روز بعد باشد.') : '';
    const ready = !endFields.disabled && endDate.value && endTime.value && endTime.validity.valid;
    play.disabled = actionsBusy || !ready;
    if (exportToggle) {
      exportToggle.disabled = actionsBusy || !ready;
      dialogForm.querySelector('[value="export"]').disabled = actionsBusy || !ready;
    }
  }
  function syncStart() {
    let start;
    try {
      if (startDate.value && startTime.value) start = parsePersian(startDate.value, startTime.value);
    } catch (error) {
      startDate.setCustomValidity(t(error.message));
    }
    if (start !== undefined) startDate.setCustomValidity('');
    endFields.disabled = start === undefined;
    closeEndCalendar();
    if (endFields.disabled) {
      endDate.value = '';
      endTime.value = '';
      firstAllowed = lastAllowed = null;
      syncRange();
      return;
    }
    firstAllowed = new Date((start + 1) * 1000);
    lastAllowed = new Date((start + maxReplaySeconds) * 1000);
    const selected = endKey();
    if (selected < archiveDay(firstAllowed) || selected > archiveDay(lastAllowed))
      endDate.value = f(archiveDay(firstAllowed));
    syncRange();
  }
  startDate.addEventListener('input', () => { startDate.setCustomValidity(''); syncStart(); });
  startTime.addEventListener('input', syncStart);
  endDate.addEventListener('input', syncRange);
  endTime.addEventListener('input', syncRange);
  if (exportToggle) exportToggle.onclick = () => {
    const fields = dialogForm.querySelector('#archiveExportFields');
    fields.hidden = fields.disabled = !fields.hidden;
    exportToggle.setAttribute('aria-expanded', String(!fields.hidden));
  };
  syncStart();
  if (previousEnd) {
    endDate.value = f(archiveDay(previousEnd));
    endTime.value = archiveTime(previousEnd);
    syncRange();
  }
  dialogForm.onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    try {
      const start = parsePersian(data.startDate, data.startTime);
      const end = parsePersian(data.endDate, data.endTime);
      const duration = end - start;
      const exporting = event.submitter?.value === 'export' && canOpen(4);
      if (exporting) {
        if (duration < 1 || duration > 1800) throw Error('بازه باید بین یک ثانیه و ۳۰ دقیقه باشد.');
        const button = event.submitter;
        actionsBusy = button.disabled = true;
        syncRange();
        try {
          await api('export', { start, end, channel: data.channel, name: data.name, case_id: data.case_id });
        } finally {
          actionsBusy = button.disabled = false;
          syncRange();
        }
        if (form.isConnected && modal.open) modal.close();
        toast('درخواست ثبت شد. کلیپ در فهرست خروجی‌ها ظاهر می‌شود.');
        state = await api('state');
        startPoll();
        return;
      }
      if (duration < 1 || duration > maxReplaySeconds)
        throw Error('بازهٔ بازپخش باید بین یک ثانیه و ۲ روز باشد.');
      modal.close();
      if (page !== 2 || !wall.isConnected) return;
      selectedArchiveRange = { start, end };
      playArchiveWall(wall, start, end);
    } catch (error) {
      form.querySelector('.feedback').textContent = t(error.message);
    }
  };
}
function playArchiveWall(wall, start, end) {
  stopArchiveTiles(wall);
  const time = new Intl.DateTimeFormat(language === 'en' ? 'en-u-ca-persian' : 'fa-IR-u-ca-persian', {
    dateStyle: 'short',
    timeStyle: 'medium',
    hourCycle: 'h23',
  });
  const summary = workspace.querySelector('#archiveRangeSummary');
  summary.textContent = time.format(start * 1000) + ' ' + t('تا') + ' ' + time.format(end * 1000);
  summary.hidden = false;
  for (const player of wall.querySelectorAll('video[data-archive-tile]')) {
    startArchivePlayer(player, { start, end }, start, true);
  }
  syncArchiveControls();
}
function archiveEvent(element, name, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    function finish(error) {
      element.removeEventListener(name, onEvent);
      element.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    }
    const onEvent = () => finish();
    const onError = () => finish(Error('بازپخش این دوربین در دسترس نیست.'));
    const onAbort = () => finish(signal.reason);
    element.addEventListener(name, onEvent, { once: true });
    element.addEventListener('error', onError, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
async function streamArchive(player, url, playback) {
  const status = player.nextElementSibling;
  const stream = new AbortController();
  const { signal } = stream;
  archiveStreams.set(player, stream);
  status.textContent = t('در حال دریافت بازپخش…');
  status.hidden = false;
  player.hidden = true;
  player.onplaying = () => { status.hidden = true; };
  player.onloadeddata = () => {
    if (signal.aborted) return;
    playback.seek = null;
    player.hidden = false;
    status.hidden = true;
    syncArchiveControls();
  };
  const resume = () => { if (playback.playing && !signal.aborted) player.play().catch(() => {}); };
  const fail = (message) => {
    if (signal.aborted) return;
    stopArchiveStream(player);
    playback.failed = true;
    playback.playing = false;
    playback.seek = playback.origin;
    player.hidden = true;
    status.textContent = t(message);
    status.hidden = false;
    syncArchiveControls();
  };
  player.onerror = () => fail('بازپخش این دوربین در دسترس نیست.');
  const native = () => {
    player.src = url;
    resume();
  };
  if (!wallMp4) {
    native();
    return;
  }
  let reader;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw Error(error.error || 'بازپخش این دوربین در دسترس نیست.');
    }
    const codec = response.headers.get('X-Video-Codec');
    const type = 'video/mp4; codecs="' + codec + '"';
    if (!codec || !response.body) throw Error('بازپخش این دوربین در دسترس نیست.');
    if (!MediaSource.isTypeSupported(type)) {
      if (!player.canPlayType(type)) {
        throw Error('مرورگر از کدک ضبط دوربین پشتیبانی نمی‌کند.');
      }
      void response.body.cancel().catch(() => {});
      if (!signal.aborted) native();
      return;
    }
    const source = new MediaSource();
    stream.objectURL = URL.createObjectURL(source);
    const opened = archiveEvent(source, 'sourceopen', signal);
    player.src = stream.objectURL;
    await opened;
    const buffer = source.addSourceBuffer(type);
    reader = response.body.getReader();
    const bufferedEnd = () => buffer.buffered.length ? buffer.buffered.end(buffer.buffered.length - 1) : 0;
    let started = false;
    for (;;) {
      while (bufferedEnd() - player.currentTime > 30)
        await archiveEvent(player, 'timeupdate', signal);
      if (buffer.buffered.length && buffer.buffered.start(0) < player.currentTime - 100) {
        buffer.remove(0, player.currentTime - 75);
        await archiveEvent(buffer, 'updateend', signal);
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer.appendBuffer(value);
      await archiveEvent(buffer, 'updateend', signal);
      // Absorb short network bursts before starting several decoders together.
      if (!started && buffer.buffered.length && bufferedEnd() - buffer.buffered.start(0) >= 0.8) {
        started = true;
        resume();
      }
    }
    if (source.readyState === 'open') source.endOfStream();
    if (!started && buffer.buffered.length) resume();
  } catch (error) {
    fail(error.message);
  } finally {
    if (reader) {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
}
function playClip(n) {
  popup('بازپخش کلیپ', '<video src="/api/clip?id=' + n + '" controls autoplay playsinline></video>');
}
function clipsPanel() {
  return panel(
    'خروجی‌های ویدئویی',
    table(
      ['نام کلیپ', 'پرونده', 'وضعیت', 'عملیات'],
      state.clips.map((c) => [
        esc(c.name),
        esc(state.cases.find((k) => k.id === c.case_id)?.name || '—'),
        esc(t(c.state)),
        c.state === 'آماده'
          ? action('پخش', 'playClip', false, c.id) +
            ' <a download="clip-' +
            c.id +
            '.mp4" href="/api/clip?id=' +
            c.id +
            markup('">دانلود MP4</a>')
          : '—',
      ]),
    ) || empty('هنوز خروجی ثبت نشده است.'),
    action('به‌روزرسانی', 'refresh'),
  );
}
function startPoll() {
  clearTimeout(pollTimer);
  if (!session.user || !state.clips.some((c) => c.state === 'در حال آماده‌سازی')) return;
  pollTimer = setTimeout(async () => {
    state = await api('state');
    if (page === 4) {
      const old = [...contents.querySelectorAll('.pane')].at(-1);
      old.outerHTML = clipsPanel();
    }
    startPoll();
  }, 1800);
}
function eventPage() {
  const recorderNames = new Map(state.devices.map((device) => [device.id, device.name]));
  const cameras = state.channels.map((channel) =>
    '<label><input type="checkbox" name="channel" value="' + channel.id + '"> ' +
      esc((recorderNames.get(channel.device) || '') + ' · ' + channel.name) + '</label>',
  ).join('');
  contents.innerHTML = panel(
    'تحلیل دوربین با YOLO',
    '<form id="yolo-form"><fieldset disabled><legend>' +
      esc(t('حداکثر ۱۰ دوربین انتخاب کنید.')) + '</legend><div class="yolo-cameras">' +
      (cameras || empty('هنوز کانالی ثبت نشده است.')) +
      '</div><button type="submit">' + esc(t('ذخیرهٔ انتخاب دوربین‌ها')) +
      '</button></fieldset><p id="yolo-feedback" role="alert" hidden></p></form>' +
      '<p id="yolo-status" role="status"></p><div id="yolo-streams"></div>',
  ) + panel('تشخیص‌های اخیر', '<div id="yolo-results"></div>');
  const form = $('#yolo-form');
  const fields = form.querySelector('fieldset');
  const feedback = $('#yolo-feedback');
  const status = $('#yolo-status');
  const streams = $('#yolo-streams');
  const results = $('#yolo-results');
  const names = new Map(state.channels.map((channel) => [channel.id, channel.name]));
  let saving = false;
  let revision = 0;
  let timer;
  let loaded = false;
  const modelStates = {
    idle: 'برای شروع، دوربین‌ها را انتخاب کنید.',
    loading: 'در حال بارگذاری مدل YOLO…',
    missing_model: 'مدل yolox_nano.onnx در پوشهٔ models داده‌های Nodra پیدا نشد.',
    model_error: 'بارگذاری مدل YOLO ناموفق بود. مدل و وابستگی‌ها را بررسی کنید.',
    analysis_error: 'تحلیل با خطا روبه‌رو شد. گزارش سرور را بررسی کنید.',
    ready: 'YOLO فعال است. هدف هر دوربین یک فریم در ثانیه است.',
  };
  const cameraStates = {
    connecting: 'در حال اتصال…',
    busy: 'ظرفیت پردازش تکمیل است',
    streaming: 'در حال دریافت تصویر',
    offline: 'تصویر در دسترس نیست؛ اتصال مجدد…',
  };
  const clothingLabels = { upper: 'لباس بالاتنه', lower: 'لباس پایین‌تنه' };
  const objectLabels = {
    person: 'فرد', backpack: 'کوله‌پشتی', umbrella: 'چتر',
    handbag: 'کیف دستی', tie: 'کراوات', suitcase: 'چمدان',
  };
  const colors = {
    black: 'سیاه', gray: 'خاکستری', white: 'سفید', red: 'قرمز', orange: 'نارنجی',
    yellow: 'زرد', green: 'سبز', blue: 'آبی', purple: 'بنفش', pink: 'صورتی',
    brown: 'قهوه‌ای', beige: 'بژ',
  };
  const localLabel = (label, labels) => language === 'en' ? label : (labels[label] || label);
  const colorLabel = (color, hexCode) =>
    esc(localLabel(color, colors)) + ' (<bdi>' + esc(hexCode) + '</bdi>)';
  const detectionLine = ({ name, color, details }) => {
    const clothing = Object.entries(clothingLabels).flatMap(([region, label]) => {
      const estimate = details.clothing?.[region];
      return estimate ? [esc(t(label)) + ' ' + colorLabel(estimate.color, estimate.color_hex)] : [];
    });
    const appearance = name === 'person' && details.clothing !== undefined
      ? (clothing.join(' · ') || esc(t('رنگ لباس قابل برآورد نیست')))
      : colorLabel(color, details.color_hex);
    return '<li>' + esc(localLabel(name, objectLabels)) + ' · ' + appearance +
      ' · <bdi>' + Math.round(details.confidence * 100) + '%</bdi></li>';
  };
  const show = (data) => {
    if (!form.isConnected) return;
    status.textContent = t(modelStates[data.model] || modelStates.idle);
    if (!loaded || saving) {
      const selected = new Set(data.selected);
      form.querySelectorAll('input').forEach((input) => {
        input.checked = selected.has(Number(input.value));
      });
      fields.disabled = false;
      loaded = true;
    }
    streams.innerHTML = table(['دوربین', 'وضعیت', 'فریم‌های تحلیل‌شده در ۳۰ ثانیه'], data.cameras.map((camera) => [
      esc(names.get(camera.id) || camera.id),
      esc(t(cameraStates[camera.state])),
      f(camera.frames_30s),
    ]));
    results.innerHTML = table(['زمان', 'شناسه (UID)', 'دوربین', 'اشیای تشخیص‌داده‌شده'], data.recent.map((sample) => [
      esc(new Date(sample.sampled_at).toLocaleString(language === 'en' ? 'en-GB' : 'fa-IR')),
      '<code dir="ltr">' + esc(sample.uid) + '</code>',
      esc(sample.camera_name || sample.camera_id),
      '<ul>' + sample.objects.map(detectionLine).join('') + '</ul>',
    ])) || empty('در ۱۵ دقیقهٔ اخیر تشخیصی ثبت نشده است.');
  };
  const refreshYolo = async () => {
    if (!form.isConnected) return;
    if (!saving) {
      const requestRevision = revision;
      try {
        const data = await api('yolo');
        if (requestRevision === revision) show(data);
      } catch (error) {
        if (requestRevision === revision && form.isConnected) status.textContent = t(error.message);
      }
    }
    if (!saving && form.isConnected) {
      clearTimeout(timer);
      timer = setTimeout(refreshYolo, 3000);
    }
  };
  form.addEventListener('change', () => { feedback.hidden = true; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const selected = new FormData(form).getAll('channel').map(Number);
    feedback.hidden = true;
    if (selected.length > 10) {
      feedback.textContent = t('حداکثر ۱۰ دوربین انتخاب کنید.');
      feedback.hidden = false;
      return;
    }
    saving = true;
    revision++;
    fields.disabled = true;
    clearTimeout(timer);
    try {
      show(await api('yolo', { channels: selected }));
    } catch (error) {
      if (form.isConnected) {
        feedback.textContent = t(error.message);
        feedback.hidden = false;
      }
    } finally {
      saving = false;
      fields.disabled = false;
      if (form.isConnected) {
        clearTimeout(timer);
        timer = setTimeout(refreshYolo, 3000);
      }
    }
  });
  refreshYolo();
}
const timeText = (s) =>
  new Date(s.replace(' ', 'T') + 'Z').toLocaleString(language === 'en' ? 'en-GB' : 'fa-IR');
function casePage() {
  contents.innerHTML =
    panel(
      'پرونده‌های بررسی',
      table(
        ['عنوان', 'یادداشت', 'تاریخ ثبت', 'کلیپ‌ها'],
        state.cases.map((c) => [
          esc(c.name),
          esc(c.note),
          timeText(c.at),
          f(state.clips.filter((k) => k.case_id === c.id).length),
        ]),
      ) || empty('برای گردآوری کلیپ‌های یک حادثه، پرونده بسازید.'),
      action('پروندهٔ جدید', 'newCase', true),
    ) + clipsPanel();
}
function newCase() {
  if (permitted(4))
    form(
      'پروندهٔ جدید',
      input('name', 'عنوان حادثه') + row('یادداشت بررسی', '<textarea name="note"></textarea>'),
      'ثبت پرونده',
      (d) => api('case', d),
    );
}
const openRecorderGroups = new Set();
function devicePage() {
  contents.innerHTML =
    panel(
      'رکوردرهای ثبت‌شده',
      '<div class="recorder-table">' +
        (table(
          ['نام رکوردر', 'سایت', 'IP', 'پروتکل', 'عملیات'],
          state.devices.map((d) => [
            esc(d.name),
            esc(d.site),
            esc(d.ip),
            d.kind,
            action('آزمایش اتصال', 'testDevice', false, d.id) +
              ' ' +
              action('سلامت هارد', 'checkDiskHealth', false, d.id) +
              ' ' +
              action('ویرایش', 'deviceForm', false, d.id) +
              ' ' +
              action('حذف', 'removeDevice', false, d.id),
          ]),
        ) || empty('اولین رکوردر را با IP و اطلاعات ورود اضافه کنید.')) +
        '</div>',
      action('＋ افزودن رکوردر', 'addRecorder', true),
    ) +
    panel(
      'پایش کانال‌ها',
      state.devices.map((device) => {
        const channels = state.channels.filter((channel) => channel.device === device.id);
        const body = table(
          ['کانال', 'Ping', 'تصویر', 'وضعیت'],
          channels.map((c) => [
          '<button type="button" class="secondary channel-name" data-camera-id="' +
            c.id +
            '" title="' +
            esc(c.name) +
            '">' +
            esc(c.name) +
            '</button>',
          c.ping_status === 'سالم' ? 'Reachable' : c.ping_status === 'قطع' ? 'No response' : 'Unknown',
          c.video_status === 'available' ? 'Video available' :
            c.video_status === 'unavailable' ? 'No video' : 'Awaiting sample',
          ({ سالم: 'Healthy', هشدار: 'Warning', قطع: 'Offline' })[cameraStatus(c)] || 'Unknown',
        ]),
        ) || empty('هنوز کانالی ثبت نشده است.');
        return '<details class="monitor-recorder" data-recorder="' + device.id + '"' +
          (openRecorderGroups.has(device.id) ? ' open' : '') + '><summary>' +
          esc(device.name) + '<span>' + esc(mapCount(channels.length, 'دوربین')) +
          '</span></summary>' + body + '</details>';
      }).join('') || empty('هنوز کانالی ثبت نشده است.'),
      action('به‌روزرسانی', 'refresh'),
    );
  for (const group of contents.querySelectorAll('.monitor-recorder')) {
    group.addEventListener('toggle', () => {
      if (!group.isConnected) return;
      const id = Number(group.dataset.recorder);
      if (group.open) openRecorderGroups.add(id);
      else openRecorderGroups.delete(id);
    });
  }
}
function removeDevice(id) {
  if (!permitted(5)) return;
  const name = state.devices.find((d) => d.id === id).name;
  form(
    t('حذف') + ' ' + esc(name),
    markup('<p>رکوردر و کانال‌های آن از سامانه حذف می‌شوند.</p>'),
    'حذف رکوردر',
    () => api('remove', { id }),
  );
}
function renameChannel(id) {
  if (permitted(5))
    form(
      'نام کانال',
      input('name', 'نام دوربین', state.channels.find((c) => c.id === id).name),
      'ذخیره',
      (d) => api('rename', { ...d, id }),
    );
}
const dahuaDvrPaths = {
  main: '/cam/realmonitor?channel={n}&subtype=0',
  sub: '/cam/realmonitor?channel={n}&subtype=1',
  archive: '/cam/playback?channel={n}&starttime={start_local}&endtime={end_local}',
};
function chooseRecorderType() {
  if (!permitted(5)) return;
  popup(
    'نوع رکوردر را انتخاب کنید',
    '<div class="btns">' + action('NVR', 'addNvr') + action('DVR', 'addDvr') + '</div>',
  );
  modal.querySelector('[data-action="addNvr"]').focus();
}
function deviceForm(id, recorderType) {
  if (!permitted(5)) return;
  const manualDvr = recorderType === 'DVR';
  const d = state.devices.find((r) => r.id === id) || {};
  const mode = manualDvr ? 'RTSP' : d.kind;
  const dahua = manualDvr || d.path === dahuaDvrPaths.main;
  const basic =
    '<div class="device-basic">' +
    input('name', 'نام رکوردر', d.name) +
    input('ip', 'آدرس IP', d.ip) +
    choice(
      'kind',
      'پروتکل اتصال',
      [
        ['ONVIF', 'ONVIF'],
        ['RTSP', 'RTSP'],
      ],
      mode,
    ) +
    input('username', 'نام کاربری دستگاه', d.username) +
    input('password', id ? 'رمز جدید دستگاه (اختیاری)' : 'رمز دستگاه', '', 'password', !id) +
    '</div>';
  const count = Math.max(1, state.channels.filter((c) => c.device === id).length);
  const manual =
    '<div class="fields device-manual" hidden>' +
    choice(
      'template',
      'الگوی اتصال DVR',
      [
        ['dahua', 'Dahua DVR/XVR'],
        ['custom', 'RTSP سفارشی'],
      ],
      dahua ? 'dahua' : 'custom',
    ) +
    row(
      'تعداد کانال‌ها',
      '<input name="count" type="number" min="1" max="128" step="1" value="' + count + '">',
    ) +
    input(
      'path',
      'مسیر تصویر دستی',
      d.path || (manualDvr ? dahuaDvrPaths.main : '/Streaming/Channels/{n}01'),
      'text',
      false,
    ) +
    input(
      'sub_path',
      'مسیر Sub Stream (اختیاری)',
      d.sub_path ?? (manualDvr ? dahuaDvrPaths.sub : ''),
      'text',
      false,
    ) +
    markup('<small>برای چند کانال، {n} را جای شمارهٔ کانال در مسیر قرار بده.</small></div>');
  const advanced =
    markup('<details class="device-advanced"><summary>تنظیمات پیشرفته</summary><div class="fields">') +
    input('site', 'شرکت / سایت (اختیاری)', d.site, 'text', false) +
    choice(
      'scheme',
      'پروتکل مدیریتی',
      [
        ['http', 'HTTP'],
        ['https', 'HTTPS'],
      ],
      d.scheme,
    ) +
    input('port', 'پورت مدیریتی', d.port || 80, 'number', false) +
    input('rtsp', 'پورت RTSP', d.rtsp || 554, 'number', false) +
    input(
      'archive',
      'الگوی مسیر آرشیو (اختیاری)',
      d.archive ?? (manualDvr ? dahuaDvrPaths.archive : ''),
      'text',
      false,
    ) +
    markup(
      '<small class="device-archive-help">در مسیر آرشیو از {start} و {end} برای زمان UTC یا {start_local} و {end_local} برای زمان محلی استفاده کن.</small></div></details>',
    );
  form(
    id ? 'ویرایش دستگاه' : manualDvr ? 'افزودن DVR' : 'افزودن NVR',
    basic + manual + advanced,
    'ذخیرهٔ دستگاه',
    async (data) => {
      const ip = data.ip.trim();
      await api('device', {
        ...data,
        id,
        name: data.name.trim() || ip,
        site: data.site.trim() || 'تجهیزات',
        port: data.port || (data.scheme === 'https' ? 443 : 80),
        rtsp: data.rtsp || 554,
        count: data.count || 1,
      });
      toast('دستگاه ذخیره شد. برای بررسی اتصال، Test Connection را بزن.');
    },
  );
  const el = modal.querySelector('form');
  el.autocomplete = 'off';
  el.elements.password.autocomplete = 'new-password';
  const syncManual = () => {
    const visible = el.elements.kind.value === 'RTSP';
    const fields = el.querySelector('.device-manual');
    fields.hidden = !visible;
    for (const control of fields.querySelectorAll('input,select')) control.disabled = !visible;
    el.elements.path.required = visible;
    el.elements.count.required = visible;
  };
  syncManual();
  el.elements.kind.addEventListener('change', syncManual);
  el.elements.template.addEventListener('change', () => {
    if (el.elements.template.value !== 'dahua') return;
    el.elements.path.value = dahuaDvrPaths.main;
    el.elements.sub_path.value = dahuaDvrPaths.sub;
    el.elements.archive.value = dahuaDvrPaths.archive;
  });
  el.elements.scheme.addEventListener('change', () => {
    if (['', '80', '443'].includes(el.elements.port.value))
      el.elements.port.value = el.elements.scheme.value === 'https' ? 443 : 80;
  });
  el.elements.ip.focus();
}
async function testDevice(id, b) {
  if (!permitted(5)) return;
  b.disabled = true;
  b.textContent = t('در حال آزمایش…');
  try {
    await api('test', { id });
    toast('دسترسی به منبع تأیید شد');
  } finally {
    await refresh();
  }
}
async function checkDiskHealth(id, button) {
  if (!permitted(5)) return;
  button.disabled = true;
  button.textContent = t('در حال بررسی…');
  const messages = {
    denied: 'ضبط‌کننده دسترسی به اطلاعات هارد را نداد. حساب و مجوز دستگاه را بررسی کنید.',
    unavailable: 'به رابط مدیریتی دستگاه دسترسی نیست. IP، پورت و HTTP یا HTTPS را بررسی کنید.',
    unsupported: 'این دستگاه از طریق رابط‌های پشتیبانی‌شده اطلاعات هارد را گزارش نکرد.',
  };
  const label = (value) => esc(value || t('گزارش نشده'));
  const number = (value, suffix) =>
    value == null ? label(null) : esc(new Intl.NumberFormat(language).format(value) + ' ' + suffix);
  try {
    const report = await api('diskhealth', { id });
    if (!permitted(5) || !button.isConnected) return;
    const recorder = state.devices.find((device) => device.id === id);
    const title = '<p>' + esc(recorder?.name || '') + '</p>';
    const details = report.status !== 'ok'
      ? empty(messages[report.status] || 'گزارش هارد در دسترس نیست.')
      : report.disks.length
        ? '<div class="recorder-table">' +
          table(
            ['هارد', 'وضعیت دستگاه', 'S.M.A.R.T.', 'درصد سلامت', 'دما'],
            report.disks.map((disk) => [
              label(disk.slot), label(disk.status), label(disk.smart),
              number(disk.health_percent, '%'), number(disk.temperature_c, '°C'),
            ]),
          ) +
          '</div><p>' + t('وضعیت دستگاه با نتیجهٔ S.M.A.R.T. فرق دارد.') + '</p>'
        : empty('ضبط‌کننده هیچ هاردی گزارش نکرد.');
    popup('سلامت هارد', title + details);
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = t('سلامت هارد');
  }
}
function groupsPage() {
  contents.innerHTML = panel('گروه‌ها', empty('تعریف گروه هنوز فعال نیست.'));
}
function usersPage() {
  const allowed = managedRoles();
  contents.innerHTML = panel(
    'کاربران و نقش‌ها',
    table(
      ['کاربر', 'نقش', 'عملیات'],
      state.users.map((u, i) => [
        esc(u.name),
        roles[u.role],
        u.name === session.user.name
          ? t('حساب فعلی')
          : allowed.includes(u.role)
            ? action('ویرایش نقش', 'roleForm', false, i)
            : '—',
      ]),
    ),
    action('＋ کاربر جدید', 'newUser', true),
  );
}
function accessPage() {
  contents.innerHTML =
    panel(
      'مجوزهای نقش‌ها',
      table(
        ['نقش', 'دسترسی'],
        Object.entries(roles).map(([role, label]) => [
          label,
          rolePages[role].map((index) => t(pages[index])).join(language === 'en' ? ', ' : '، '),
        ]),
      ),
    ) +
    '<details class="pane audit-history"><summary>' +
    t('سابقهٔ عملیات') +
    '</summary><div class="audit-entries"></div></details>';
  const history = contents.querySelector('.audit-history');
  const entries = history.querySelector('.audit-entries');
  let loading = false,
    loaded = false;
  history.addEventListener('toggle', async () => {
    if (!history.open || loaded || loading) return;
    loading = true;
    entries.textContent = t('در حال بررسی…');
    try {
      const data = Array.isArray(state.audit) ? { entries: state.audit } : await api('audit');
      entries.innerHTML =
        table(
          ['زمان', 'کاربر', 'عملیات'],
          data.entries.map((r) => [timeText(r.at), esc(r.actor), esc(r.msg)]),
        ) || '—';
      loaded = true;
    } catch (error) {
      entries.textContent = t(error.message);
    } finally {
      loading = false;
    }
  });
}
function newUser() {
  form(
    'کاربر جدید',
    input('name', 'نام کاربری') +
      row(
        'رمز اولیه (حداقل ۱۲ کاراکتر)',
        '<input name="password" type="password" required minlength="12" maxlength="500" autocomplete="new-password">',
      ) +
      choice('role', 'نقش', roleChoices(), 'user') +
      '<label class="password-checkbox"><input type="checkbox" name="must_change_password" checked>' +
      t('تغییر رمز در اولین ورود') +
      '</label>',
    'ساخت کاربر',
    (d) => api('user', { ...d, must_change_password: d.must_change_password === 'on' }),
  );
}
function roleForm(i) {
  const u = state.users[i];
  if (!u || !managedRoles().includes(u.role) || u.name === session.user.name) return;
  form(
    t('نقش') + ' ' + esc(u.name),
    choice('role', 'سطح دسترسی', roleChoices(), u.role),
    'ذخیرهٔ نقش',
    (d) => api('role', { ...d, name: u.name }),
  );
}
async function logsPage() {
  const target = contents;
  if (!canOpen(7)) return;
  const filter = target.querySelector('#logLevel')?.value || 'all';
  const data = await api('logs');
  if (!target.isConnected) return;
  const entries = data.entries.filter((line) => filter === 'all' || line.includes(' [' + filter + '] '));
  target.innerHTML = panel(
    'لاگ‌های سرور',
    '<pre class="serverlog" dir="ltr">' + esc(entries.join('\n') || '—') + '</pre>',
    markup('<div class="btns"><select id="logLevel" aria-label="سطح لاگ" data-change="logs">') +
      [
        ['all', 'همهٔ سطح‌ها'],
        ['INFO', 'اطلاع'],
        ['WARNING', 'هشدار'],
        ['ERROR', 'خطا'],
      ]
        .map((o) => option(...o, filter))
        .join('') +
      '</select>' +
      action('به‌روزرسانی', 'logsPage') +
      '</div>',
  );
}
const logNav = document.createElement('div');
logNav.className = 'navitem';
logNav.innerHTML = markup(
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h6"/></svg>لاگ‌ها',
);
const navigation = document.querySelector('.navigation');
$('#backup-nav').before(logNav);
const navItems = [...navigation.querySelectorAll('.navitem')];
const administrationNav = $('#administration-nav');
const administrationToggle = administrationNav.querySelector('button');
const administrationList = $('#administration-links');
const administrationLinks = [...administrationList.querySelectorAll('a')];
function setAdministrationExpanded(expanded) {
  administrationToggle.setAttribute('aria-expanded', String(expanded));
  administrationList.hidden = !expanded;
}
administrationToggle.onclick = () => setAdministrationExpanded(administrationList.hidden);
window.addEventListener('hashchange', render);
window.addEventListener('unhandledrejection', (e) => {
  toast(e.reason?.message || 'عملیات انجام نشد');
  e.preventDefault();
});
(async () => {
  session = await api('session');
  if (!session.user) {
    location.replace('/');
    return;
  }
  await refresh();
  loadCountyIndex();
  startPoll();
})();

setInterval(async () => {
  if (document.hidden || !session.user || modal.open || motion || drag) return;
  if (page !== 0) return;
  const prev = state.channels;
  const next = await api('state');
  if (!session.user) return;
  state = next;
  mapEditor.sync(state.mapLayout, canOpen(5));
  if (page !== 0) return;
  if (
    prev.length !== state.channels.length ||
    prev.some((c, i) => c.id !== state.channels[i].id || c.name !== state.channels[i].name)
  ) {
    mapData();
    return;
  }
  let statusChanged = false;
  for (let i = 0; i < cams.length; i++) {
    const channel = state.channels[i];
    const status = cameraStatus(channel);
    statusChanged ||= cams[i][2] !== status;
    cams[i][2] = status;
    cams[i][4] = channel.ping_status;
    cams[i][5] = channel.camera_mac;
    cams[i][6] = channel.video_status;
  }
  const counts = [
    cams.length,
    ...['سالم', 'هشدار', 'قطع'].map((status) => cams.filter((c) => c[2] === status).length),
  ];
  document.querySelectorAll('.summary b').forEach((el, i) => (el.textContent = f(counts[i])));
  if (active === null && statusChanged) refreshRecorderMarkers();
  if (active !== null) {
    nodes.forEach((n, i) => {
      if (n.camera !== undefined) labels[i].dataset.status = cams[n.camera][2];
    });
    select(selected);
  }
  needsDraw = true;
}, 5000);

async function mfaAdminPage() {
  const box = document.createElement('section');
  box.className = 'pane';
  contents.replaceChildren(box);
  try {
    const data = await api('admin/mfa');
    if (!box.isConnected) return;
    const en = language === 'en';
    const word = (fa, english) => en ? english : fa;
    const active = data.users.filter(user=>user.enabled).length;
    box.innerHTML = '<h2>Google Authenticator</h2><p></p><input type="search"><div class="mfa-users"></div><details><summary></summary><div></div></details>';
    box.querySelector('p').textContent = word('حساب‌های فعال','Enrolled accounts') + ' ' + f(active) + ' / ' + f(data.users.length);
    const now=Date.now()/1000;
    const pending=data.users.filter(u=>['enroll','codes'].includes(u.phase)).length;
    const locked=data.users.filter(u=>u.locked_until>now).length;
    box.querySelector('p').append(' · '+f(Math.round(active*100/Math.max(1,data.users.length)))+'% · '+
      word('فاقد ثبت','Unenrolled')+' '+f(data.users.length-active)+' · '+word('در حال ثبت','Pending')+' '+f(pending)+' · '+
      word('قفل','Locked')+' '+f(locked)+' · '+word('چالش فعال','Active challenges')+' '+f(data.users.filter(u=>u.phase).length));
    const search = box.querySelector('input');
    search.placeholder = word('جستجوی کاربر','Search users');
    const operations = [['reset',word('ثبت مجدد','Reset enrollment')],['revoke',word('لغو نشست‌ها','Revoke sessions')],['unlock',word('رفع قفل','Unlock')]];
    const renderRows = () => {
      box.querySelector('.mfa-users').innerHTML = table([word('کاربر','User'),word('نقش','Role'),word('وضعیت','Status'),word('کدهای باقی‌مانده','Codes left'),word('ثبت / آخرین ورود','Enrolled / last verified'),word('خطا','Failures'),word('آخرین بازنشانی','Last reset'),word('مدیریت','Manage')],
        data.users.filter(u=>u.name.toLowerCase().includes(search.value.toLowerCase())).map(u=>[
          esc(u.name),esc(u.role),u.locked_until>Date.now()/1000?word('قفل','Locked'):u.enabled?word('فعال','Active'):word('نیاز به ثبت','Enrollment required'),f(u.remaining),[u.enrolled_at,u.verified_at].map(v=>v?esc(new Date(v*1000).toLocaleString(en?"en":"fa")):"—").join(" / "),f(u.failures),esc(u.last_reset||"—"),
          u.name===session.user.name?'—':operations.map(([key,title])=>'<button class="secondary" data-mfa="'+key+'" data-user="'+Number(u.id)+'">'+title+'</button>').join(' ')
        ]));
    };
    search.oninput = renderRows;
    renderRows();
    box.querySelector('summary').textContent = word('رویدادهای احراز هویت','Authentication events');
    box.querySelector('details div').innerHTML = table([word('زمان','Time'),word('رویداد','Event'),'IP'],data.events.map(e=>[esc(e.occurred),esc(e.event),esc(e.source)]));
    mfaTools(box,data,word);
    box.onclick = event=>{
      const button = event.target.closest('[data-mfa]');
      if (!button) return;
      form('Google Authenticator',input('reason',word('دلیل','Reason'))+
        input('password',word('رمز مدیر','Administrator password'),'','password')+
        input('code',word('کد جدید Authenticator','Fresh Authenticator code')), 'تأیید',
        d=>api('admin/mfa',{...d,id:Number(button.dataset.user),action:button.dataset.mfa}));
    };
  } catch (error) { box.textContent = t(error.message); }
}
function mfaTools(box, data, word) {
  const panel = document.createElement('section');
  box.append(panel);
  const title = text => {
    const h = document.createElement('h3');
    h.textContent = text;
    panel.append(h);
  };
  title(word('سیاست ورود', 'Sign-in policy'));
  const line = document.createElement('p');
  line.textContent = 'TOTP · SHA-1 · 6 digits · 30 s · ±1 · 10 × 80-bit · ' + data.sessionSeconds/3600 + ' h';
  panel.append(line);
  const labels = {
    verify: word('مهلت ورود (ثانیه)','Sign-in timeout (s)'), enroll: word('مهلت ثبت (ثانیه)','Enrollment timeout (s)'),
    codes: word('مهلت ذخیرهٔ کدها (ثانیه)','Recovery code confirmation (s)'), attempts: word('حداکثر تلاش','Attempt limit'),
    lockout: word('زمان قفل (ثانیه)','Lock duration (s)'), retention: word('نگهداری گزارش (روز)','Audit retention (days)')
  };
  const button = (parent, text, click) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'secondary'; btn.textContent = text; btn.onclick = click; parent.append(btn);
    return btn;
  };
  button(panel,word('ویرایش سیاست','Edit policy'),()=>{
    const fields = Object.keys(labels).map(k=>input(k,labels[k],String(data.policy[k]),'number')).join('');
    form(word('سیاست ورود','Sign-in policy'),fields+input('reason',word('دلیل','Reason'))+
      input('password',word('رمز مدیر','Administrator password'),'','password')+
      input('code',word('کد جدید','Fresh Authenticator code')), 'تأیید',
      values=>api('admin/mfa',{action:'policy',reason:values.reason,password:values.password,code:values.code,
        policy:Object.fromEntries(Object.keys(labels).map(k=>[k,Number(values[k])]))}));
    Object.keys(labels).forEach(k=>{
      const el=modal.querySelector('[name="'+k+'"]'); [el.min,el.max]=data.limits[k];
    });
  });
  const audit = box.querySelector('details div');
  const filters = document.createElement('form');
  filters.className = 'fields';
  filters.innerHTML = input('user',word('کاربر','User'))+input('event',word('رویداد','Event'))+
    input('source','IP')+input('correlation',word('شناسهٔ پیگیری','Correlation ID'))+
    input('from',word('از تاریخ','From'),'','date')+input('to',word('تا تاریخ','To'),'','date');
  filters.querySelectorAll('input').forEach(el=>el.required=false);
  for (const [name, options] of [['hours',[['',word('بازهٔ سفارشی','Custom dates')],['24','24 h'],['168','7 d'],['720','30 d']]],
    ['outcome',[['',word('همه','All outcomes')],['failure',word('خطا','Failure')],['success',word('موفق','Success')]]]]) {
    const select=document.createElement('select'); select.name=name; select.setAttribute('aria-label',name);
    options.forEach(([value,text])=>select.add(new Option(text,value))); filters.append(select);
  }
  audit.replaceChildren(filters);
  const results=document.createElement('div'); audit.append(results);
  let page=0, events=[], request=0;
  function show(report) {
    events=report.events;
    results.innerHTML=table([word('رویداد','Event'),word('تعداد','Count')],report.counts.map(e=>[esc(e.event),f(e.total)]))+
      table([word('زمان','Time'),word('کاربر','User'),word('رویداد','Event'),'IP','ID'],events.map(e=>[esc(e.occurred),esc(e.name||''),esc(e.event),esc(e.source),esc(e.correlation)]));
  }
  async function load(next) {
    const current=++request;
    const params=new URLSearchParams([...new FormData(filters)].filter(([,v])=>v)); params.set('page',next);
    try {const response=await api('admin/mfa?'+params); if(request===current){page=next; show(response);}}
    catch(error){if(request===current)results.textContent=t(error.message);}
  }
  filters.onsubmit=e=>{e.preventDefault();load(0);};
  button(filters,word('جستجو','Search'),()=>load(0));
  button(audit,word('قبلی','Previous'),()=>load(Math.max(0,page-1)));
  button(audit,word('بعدی','Next'),()=>{if(events.length===50)load(page+1);});
  button(audit,word('دانلود این صفحه (JSON)','Download page (JSON)'),()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(events,null,2)],{type:'application/json'}));
    const a=document.createElement('a'); a.href=url; a.download='mfa-events.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  show(data);
  title(word('وضعیت سرویس','Service status'));
  const health=document.createElement('p'); health.textContent='UTC '+data.utc+' · PyOTP '+data.totp+' · QR '+data.qr+
    ' · '+word('فایل کلید','Keyring file')+' '+(data.keyring?'✓':'×'); panel.append(health);
  button(panel,word('بررسی زمان ویندوز','Check Windows Time'),async()=>{
    try {
      const status=await api('admin/mfa?clock=1');
      health.textContent=status.clock||word('وضعیت همگام‌سازی در دسترس نیست','Synchronization status unavailable');
    } catch(error) {health.textContent=t(error.message);}
  });
  title(word('راهنمای بازیابی','Recovery help'));
  const help=document.createElement('p'); help.textContent=word('برای گوشی گم‌شده از یک کد بازیابی استفاده کنید. اگر کدی باقی نمانده، مدیر دوم پس از احراز هویت سازمانی کاربر می‌تواند ثبت مجدد را الزامی کند.',
    'Use a saved recovery code after losing a device. If no codes remain, a second administrator can require enrollment again after verifying the user’s identity.'); panel.append(help);
}
