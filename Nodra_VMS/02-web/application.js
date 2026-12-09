'use strict';
const pages = [
  'داشبورد',
  'نمای زنده',
  'بازپخش',
  'رویدادها و هشدارها',
  'پرونده‌ها و خروجی‌ها',
  'دستگاه‌ها و کانال‌ها',
  'مدیریت و دسترسی‌ها',
  'لاگ‌ها',
  'حساب من',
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
];
const roles = { superadmin: 'Superadmin', admin: 'Admin', operator: 'Operator', user: 'User' };
const rolePages = {
  superadmin: [0, 1, 2, 3, 4, 5, 6, 7],
  admin: [0, 1, 2, 3, 4, 5, 6],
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

const buttonActions = new Map(
  Object.entries({
    closeModal: () => modal.close(),
    account: () => toggleAccountCard(),
    logout: () => logout(),
    toggleNavigation: () => toggleNavigation(),
    fullWall: () => fullWall(),
    pickCamera: (id) => pickCamera(id),
    editArchiveRange: () => editArchiveRange(),
    playClip: (id) => playClip(id),
    refresh: () => refresh(),
    newCase: () => newCase(),
    testDevice: (id, button) => testDevice(id, button),
    checkDiskHealth: (id, button) => checkDiskHealth(id, button),
    deviceForm: (id) => deviceForm(id ?? undefined),
    manualDvr: () => deviceForm(undefined, true),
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
    ['پخش زنده تکی', 'viewCamera', id],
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
  if (!tile || event.target.closest('select')) return;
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
    action('خروج', 'logout'),
  );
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
      site = { name: device.name, x, z, channels: [] };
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
  resetMap();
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
function render() {
  if (!session.user) return;
  const requested = Math.max(0, routes.indexOf(location.hash.slice(1)));
  const nextPage = requested === 8 || canOpen(requested) ? requested : 0;
  if (requested !== nextPage) history.replaceState(null, '', '#dashboard');
  if (page !== nextPage && (isWallPage(page) || isWallPage(nextPage))) {
    closeExpandedTile();
    wallPages = [];
    wallPageIndex = 0;
    wallStreamMode = 'sub';
    applyWallLayout({ layout: 4, columns: 2, mediaIds: [], streamModes: [] });
    if (nextPage === 1 && pendingCamera !== undefined) showSingleCamera(pendingCamera);
    pendingCamera = undefined;
  }
  page = nextPage;
  closeCameraMenu();
  if (page !== 1) clearTimeout(wallRotationTimer);
  dashboard.hidden = page !== 0;
  workspace.hidden = !page;
  $('#adminNav').hidden = !canOpen(5);
  document.body.classList.toggle('live-view', isWallPage(page));
  document.body.classList.toggle('nav-collapsed', navigationCollapsed);
  navItems.forEach((el, i) => {
    el.hidden = !canOpen(i);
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
    action('خروج', 'logout') +
    '</section></div>';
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
    'مدیریت حساب‌ها، نقش‌ها و سابقهٔ عملیات',
    'بررسی رخدادها و خطاهای سرویس',
    '',
  ];
  workspace.innerHTML =
    '<div class="intro"><h1>' +
    t(pages[page]) +
    '</h1>' +
    (isWallPage(page) ? '' : '<p class="mut">' + t(subtitles[page]) + '</p>') +
    '</div><div id="contents"></div>';
  [null, livePage, livePage, eventPage, casePage, devicePage, accessPage, logsPage, accountPage][page]();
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
        '" controls muted playsinline preload="none" hidden></video>' +
        markup('<div class="idle" role="status">آمادهٔ بازپخش؛ بازه را انتخاب کنید.</div></div>')
      : '<div class="tile-media" data-wall-feed="' +
        feed +
        '"><video muted autoplay playsinline hidden></video><img alt="" hidden>' +
        markup('<div class="idle feed-status" role="status">در حال اتصال…</div></div>');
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
    if (expandedTile === tile || document.fullscreenElement === tile) closeExpandedTile();
    stopArchiveTiles(tile);
    tile.outerHTML = renderTile(slot);
    if (!workspace.querySelector('video[data-archive-tile][src]')) {
      workspace.querySelector('#archiveRangeSummary').hidden = true;
    }
  } else {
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
  if (page !== 1 || document.hidden) return;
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
    markup(
      '<div class="btns wall-controls"><select aria-label="جریان همهٔ دوربین‌ها" data-change="wall-stream"' +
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
    (page === 2 ? action('انتخاب بازه', 'editArchiveRange') : '') +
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
    '<div class="wall-viewport"><div class="wall" style="--columns:' +
    columns +
    ';--rows:' +
    Math.ceil(layout / columns) +
    '">' +
    wallTiles() +
    '</div></div></section>' +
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
  await wall.requestFullscreen();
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
function rangeField(name, label, ms) {
  const d = new Date(ms),
    localDay = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const [y, m, day] = persianParts(localDay);
  return (
    '<fieldset class="rangefield"><legend>' +
    t(label) +
    '</legend>' +
    input(name + 'Date', 'تاریخ شمسی', f(y + '/' + pad(m) + '/' + pad(day))) +
    row(
      'ساعت محلی',
      '<input dir="ltr" type="time" step="1" required name="' +
        name +
        'Time" value="' +
        [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':') +
        '">',
    ) +
    '</fieldset>'
  );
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
const maxReplaySeconds = 2 * 24 * 60 * 60;
let selectedArchiveRange = null;
function stopArchiveTiles(container = workspace) {
  for (const video of container.querySelectorAll('video[data-archive-tile][src]')) {
    video.onerror = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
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
  const now = Date.now();
  const exportFields = canOpen(4)
    ? '<details><summary>' +
      t('خروجی MP4 از بازه') +
      '</summary><div class="fields">' +
      choice('channel', 'دوربین', channels, mediaIds[selectedTile] ?? channels[0][0]) +
      input('name', 'نام کلیپ', 'بازبینی دوربین', 'text', false) +
      choice('case_id', 'پرونده', [[0, 'بدون پرونده'], ...state.cases.map((item) => [item.id, item.name])]) +
      '</div>' +
      markup('<button class="secondary" value="export">خروجی MP4 از بازه</button></details>')
    : '';
  popup(
    'انتخاب بازهٔ بازپخش',
    '<form><div class="archive-dates">' +
      rangeField(
        'start',
        'شروع بازه',
        selectedArchiveRange ? selectedArchiveRange.start * 1000 : now - 60000,
      ) +
      rangeField(
        'end',
        'پایان بازه',
        selectedArchiveRange ? selectedArchiveRange.end * 1000 : now - 30000,
      ) +
      markup(
        '</div><p class="mut">حداکثر بازهٔ بازپخش: ۲ روز</p><p class="feedback" role="alert"></p><button class="primary" value="play">پخش بازه برای همهٔ تایل‌ها</button>',
      ) +
      exportFields +
      '</form>',
  );
  modal.querySelector('form').onsubmit = async (event) => {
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
        button.disabled = true;
        try {
          await api('export', { start, end, channel: data.channel, name: data.name, case_id: data.case_id });
        } finally {
          button.disabled = false;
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
    const status = player.nextElementSibling;
    status.hidden = true;
    player.hidden = false;
    player.onerror = () => {
      player.hidden = true;
      status.textContent = t('بازپخش این دوربین در دسترس نیست.');
      status.hidden = false;
    };
    player.src = '/api/replay?' + new URLSearchParams({ id: player.dataset.archiveTile, start, end });
    player.play().catch(() => {});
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
  contents.innerHTML = panel('صف رویدادها', empty('فعلاً رویدادی نمایش داده نمی‌شود.'));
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
      '<div class="btns">' +
        action('＋ افزودن رکوردر', 'deviceForm', true) +
        ' ' +
        action('افزودن DVR دستی', 'manualDvr') +
        '</div>',
    ) +
    panel(
      'پایش کانال‌ها',
      table(
        ['کانال', 'رکوردر', 'Ping', 'تصویر', 'وضعیت'],
        state.channels.map((c) => [
          '<button type="button" class="secondary channel-name" data-camera-id="' +
            c.id +
            '" title="' +
            esc(c.name) +
            '">' +
            esc(c.name) +
            '</button>',
          esc(state.devices.find((d) => d.id === c.device)?.name),
          t(pingLabel(c.ping_status)),
          t(videoLabel(c.video_status)),
          t(cameraStatus(c)),
        ]),
      ) || empty('هنوز کانالی ثبت نشده است.'),
      action('به‌روزرسانی', 'refresh'),
    );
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
function deviceForm(id, manualDvr = false) {
  if (!permitted(5)) return;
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
    id ? 'ویرایش دستگاه' : manualDvr ? 'افزودن DVR دستی' : 'افزودن دستگاه',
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
function accessPage() {
  const allowed = managedRoles();
  contents.innerHTML =
    panel(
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
    ) +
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
navigation.querySelector('.navitem:last-child').before(logNav);
const navItems = [...navigation.querySelectorAll('.navitem')];
navItems[4].after(navItems[3]);
navItems[8].remove();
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
  if (page !== 0) return;
  if (
    prev.length !== state.channels.length ||
    prev.some((c, i) => c.id !== state.channels[i].id || c.name !== state.channels[i].name)
  ) {
    mapData();
    return;
  }
  for (let i = 0; i < cams.length; i++) {
    const channel = state.channels[i];
    cams[i][2] = cameraStatus(channel);
    cams[i][4] = channel.ping_status;
    cams[i][5] = channel.camera_mac;
    cams[i][6] = channel.video_status;
  }
  const counts = [
    cams.length,
    ...['سالم', 'هشدار', 'قطع'].map((status) => cams.filter((c) => c[2] === status).length),
  ];
  document.querySelectorAll('.summary b').forEach((el, i) => (el.textContent = f(counts[i])));
  if (active !== null) {
    nodes.forEach((n, i) => {
      if (n.camera !== undefined) labels[i].dataset.status = cams[n.camera][2];
    });
    select(selected);
  }
  needsDraw = true;
}, 5000);
