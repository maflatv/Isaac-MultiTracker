// Panel de configuración: cada cambio se guarda al momento y la vista lo recoge en su siguiente lectura.
// Fuera de la suite el panel está en la raíz: no hay hub al que volver.
if (location.pathname === '/') document.querySelector('a.back').remove();
// «Acerca de» lleva al apartado del final del panel y lo resalta un momento.
document.getElementById('about').addEventListener('click', () => {
  showTab('general');
  const box = document.getElementById('aboutBox');
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  box.classList.remove('flash');
  void box.offsetWidth;
  box.classList.add('flash');
});

const STATUS_POLL_MS = 3000;
const CUSTOM_SAVE = 'custom';
const MIN_AUTO_ICON = 24;
const FLOOR_LABEL_HEIGHT = 14;
const KOFI = 'https://ko-fi.com/maflatv';
const RUN_SHOW = ['character', 'seed', 'floor', 'runTime', 'items', 'description', 'transforms'];
const PROGRESS_SHOW = ['winStreak', 'playtime', 'achievements', 'collection', 'marksHard', 'marksAny', 'challenges'];
// Cada tema parte de la apariencia por defecto y cambia solo lo indicado.
const THEMES = {
  default: {},
  stream: { fontSize: 16, textEffect: 'outline', textColor: '#ffffff', accentColor: '#ffd84d', doneColor: '#7dff7d', iconEffect: 'shadow' },
  minimal: { fontSize: 12, bold: false, textEffect: 'none', iconGap: 0, rowGap: 2, padding: 4 },
  dungeon: { font: 'Georgia', accentColor: '#e0655f', doneColor: '#f0ad4e', iconEffect: 'shadow', background: 'brick', padding: 10 },
  contrast: { textEffect: 'none', textColor: '#ffffff', accentColor: '#ffe600', doneColor: '#00ff66', background: 'solid', color: '#000000', padding: 10 },
};
// Controles que solo tienen efecto con otra opción: se desactivan para que se vea que ahora no cambian nada.
const ITEMS_SHOWN = c => c.show.items;
const DEPENDS = {
  iconSize: c => !c.options.iconAuto,
  maxItems: ITEMS_SHOWN, removed: ITEMS_SHOWN, markItem: ITEMS_SHOWN, hoverDesc: ITEMS_SHOWN, floorGroups: ITEMS_SHOWN,
  transformsClose: c => c.show.transforms,
  runCharScale: c => c.show.character,
  // Con «Solo los míos» ya solo cuenta lo propio.
  coopHighlight: c => c.options.coopItems !== 'mine',
  runInfoScale: c => c.show.floor || c.show.seed || c.show.runTime,
  runTransformsScale: c => c.show.transforms,
  runDescScale: c => c.show.description,
  pendingLook: c => c.options.progressStyle !== 'text',
  progressSwapSeconds: c => c.options.progressStyle === 'both',
  progressFadeMs: c => c.options.progressStyle === 'both',
  highlightSeconds: c => c.options.highlight,
  whoOutlineColor: c => c.options.whoOutline !== 'none',
  whoOutlineSize: c => c.options.whoOutline !== 'none',
  blindColor: c => c.options.blindMark !== 'none',
  color: c => c.options.background === 'solid',
  backgroundOpacity: c => c.options.background !== 'transparent',
  radius: c => c.options.background !== 'transparent' || !!c.options.bgImage,
  bgImageOpacity: c => !!c.options.bgImage,
  bgImageFit: c => !!c.options.bgImage,
  bgImageScale: c => !!c.options.bgImage && c.options.bgImageFit !== 'stretch',
  bgImageX: c => !!c.options.bgImage && c.options.bgImageFit !== 'stretch',
  bgImageY: c => !!c.options.bgImage && c.options.bgImageFit !== 'stretch',
  highlightStyle: c => c.options.highlight,
  sideAuto: c => c.options.layout === 'banner',
  sideWidth: c => c.options.layout === 'banner' && !c.options.sideAuto,
  // El mínimo solo cuenta en tamaño automático: con tamaño fijo, las páginas usan ese tamaño.
  overflow: ITEMS_SHOWN,
  pageMinIcon: c => c.show.items && c.options.overflow !== 'shrink' && c.options.iconAuto,
  marqueeSpeed: c => c.show.items && c.options.overflow === 'marquee',
  pageDots: c => c.show.items && c.options.overflow === 'pages',
  pageEffect: c => c.show.items && c.options.overflow === 'pages',
  pageDirection: c => c.show.items && (c.options.overflow === 'marquee' || (c.options.overflow === 'pages' && c.options.pageEffect === 'slide')),
  pageAnimMs: c => c.show.items && c.options.overflow === 'pages' && c.options.pageEffect !== 'none',
};
const MAIN = 'main';
// Comunes a todos los perfiles: no se exportan ni se importan (la ventana es una sola y la imagen, un archivo).
const GLOBAL_OPTIONS = ['viewWidth', 'viewHeight', 'bgImage'];
// Perfil que edita este panel (?profile= en la dirección). Sus peticiones y su vista previa usan ese perfil.
const PROFILE = new URLSearchParams(location.search).get('profile') || MAIN;
const api = path => path + (PROFILE !== MAIN ? '?profile=' + encodeURIComponent(PROFILE) : '');
const withProfile = (url, id) => url + (id && id !== MAIN ? '?profile=' + encodeURIComponent(id) : '');
const $ = id => document.getElementById(id);
const overlayUrl = new URL('overlay.html', location.href).href;
// Vista que se ve en la vista previa y cuyo enlace de OBS sale debajo: '' (todo), 'tracker', 'achievements' o 'timer' (avanzada).
let previewPart = '';
const withPart = (url, part) => (part ? url + (url.includes('?') ? '&' : '?') + 'part=' + part : url);
if (PROFILE !== MAIN) $('preview').src = withProfile('overlay.html', PROFILE);
let config = null;
let defaults = null;
let appearance = {};
let lang = 'en';
let desktop = false;
let obsUrl = overlayUrl;
let saveFileError = '';
const tr = (key, vars) => I18N.t(lang, key, vars);

// data: { show: clave } para lo que se muestra, o { list: 'goals' | 'watched', id } para contadores y logros.
// Así syncChecks() puede volver a marcarlas tras restablecer o deshacer.
function checkbox(parent, label, data, onChange) {
  const l = document.createElement('label'), c = document.createElement('input');
  c.type = 'checkbox';
  Object.assign(c.dataset, data);
  c.addEventListener('change', () => { onChange(c.checked); syncLookButtons(); });
  l.append(c, ' ' + label);
  // Con el estilo «Elegir para cada uno», los totales, contadores y logros marcados eligen barra o icono.
  const lookId = data.list ? data.id : BAR_TOTALS.includes(data.show) ? data.show : null;
  if (lookId) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'look-toggle';
    b.dataset.look = lookId;
    b.addEventListener('click', e => {
      e.preventDefault();
      toggleInList(config.asBars, lookId, !config.asBars.includes(lookId));
      syncLookButtons();
      hideToast();
      save();
    });
    l.append(b);
  }
  parent.append(l);
}

// Totales del progreso que pueden ir como barra o icono (como PROGRESS_TOTALS en tracker.js).
const BAR_TOTALS = ['achievements', 'collection', 'marksHard', 'marksAny', 'challenges'];

function syncLookButtons() {
  if (!config) return;
  if (!Array.isArray(config.asBars)) config.asBars = [];
  const mixed = config.options.progressStyle === 'mixed';
  for (const b of document.querySelectorAll('.look-toggle')) {
    const box = b.parentElement.querySelector('input');
    b.hidden = !mixed || !box.checked;
    const bar = config.asBars.includes(b.dataset.look);
    b.textContent = tr(bar ? 'progress.asBar' : 'progress.asIcon');
    b.title = tr('progress.lookToggle');
    b.classList.toggle('bar', bar);
  }
}

function syncChecks() {
  for (const c of document.querySelectorAll('input[data-show]')) c.checked = !!config.show[c.dataset.show];
  for (const c of document.querySelectorAll('input[data-list]')) c.checked = config[c.dataset.list].includes(c.dataset.id);
  updateListCounts();
  syncLookButtons();
}

function syncDependents() {
  for (const e of document.querySelectorAll('[data-option]')) {
    const on = DEPENDS[e.dataset.option];
    if (on) e.disabled = !on(config);
  }
  syncLookButtons();
  $('testHighlight').disabled = !config.options.highlight;
  $('highlightNote').textContent = config.options.highlight ? tr('highlight.about.' + config.options.highlightStyle) : '';
}

// Petición POST con JSON. Lanza un error con el mensaje del servidor si no se pudo.
async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const res = await r.json();
  if (!r.ok) throw new Error(res.error || tr('save.failed'));
  return res;
}

// Pide un nombre en la fila indicada (el programa de escritorio no admite prompt()). Enter acepta y Esc cancela.
function askName(rowId, initial, onOk) {
  const row = $(rowId), input = row.querySelector('input');
  const close = () => { row.hidden = true; };
  const ok = async () => {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    close();
    await onOk(name);
  };
  row.querySelector('.name-ok').onclick = ok;
  row.querySelector('.name-cancel').onclick = close;
  input.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); ok(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  input.value = initial || '';
  row.hidden = false;
  input.focus();
  input.select();
}

// Mientras se arrastra un deslizador o se elige un color, la vista previa cambia sin esperar a guardarlo.
function livePreview() {
  const preview = $('preview').contentWindow;
  if (preview && preview.previewConfig) preview.previewConfig(config);
}

// La ventana del tracker guarda su tamaño al estirarla: el panel solo lo envía si el usuario lo cambia en sus campos,
// para no devolverla al tamaño anterior al cambiar cualquier otra opción.
const SIZE_OPTIONS = ['viewWidth', 'viewHeight'];

// Devuelve el mensaje de error del servidor, o '' si se guardó.
async function save(sizeChanged = false) {
  const payload = { ...config, options: { ...config.options } };
  if (!sizeChanged) for (const k of SIZE_OPTIONS) delete payload.options[k];
  const r = await fetch(api('api/config'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const body = await r.json();
  if (!r.ok) return body.error || tr('save.failed');
  applyConfig(body);
  return '';
}

function applyConfig(next) {
  config = next;
  syncPreviewSize();
  syncIconControls();
  syncBgImage();
  syncDependents();
  const preview = $('preview').contentWindow;
  if (preview && preview.refresh) preview.refresh();
}

// En modo banner la vista previa tiene el tamaño real de la ventana.
function syncPreviewSize() {
  // El tamaño real de la ventana solo vale para la vista del tracker; los logros y los splits ocupan lo que necesitan.
  const banner = config.options.layout === 'banner' && previewPart !== 'timer' && previewPart !== 'achievements', p = $('preview');
  p.classList.toggle('banner', banner);
  p.style.width = banner ? config.options.viewWidth + 'px' : '';
  p.style.height = banner ? config.options.viewHeight + 'px' : '';
}

// El tamaño fijo no se aplica en automático; y unas filas que no caben se avisan en vez de cambiarlas.
function syncIconControls() {
  const o = config.options;
  const size = o.iconAuto ? MIN_AUTO_ICON : o.iconSize;
  const floorRow = o.floorGroups ? FLOOR_LABEL_HEIGHT : 0;
  const needed = o.rows * (size + floorRow) + (o.rows - 1) * o.iconGap + o.padding * 2;
  $('iconNote').textContent = o.layout === 'banner' && o.rows && needed > o.viewHeight ? tr('look.rowsTooTall', { needed, height: o.viewHeight }) : '';
}

// ---------- Imagen de fondo ----------
const BG_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

function syncBgImage() {
  const o = config.options, has = !!o.bgImage;
  $('bgImageStatus').textContent = tr(has ? 'look.bgImageSet' : 'look.bgImageNone');
  $('bgImageRemove').hidden = !has;
}

async function sendBackground(body) {
  const r = await fetch(api('api/background'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const res = await r.json();
  $('bgImageError').textContent = r.ok ? '' : res.error || tr('save.failed');
  if (r.ok) applyConfig(res);
}

// La vista previa llama a esto mientras se arrastra la imagen: se ve al momento y se guarda al soltarla.
const BG_POS_LIMITS = [-100, 200];
window.moveBgImage = (x, y, done) => {
  const clamp = v => Math.min(BG_POS_LIMITS[1], Math.max(BG_POS_LIMITS[0], Math.round(v)));
  config.options.bgImageX = clamp(x);
  config.options.bgImageY = clamp(y);
  for (const k of ['bgImageX', 'bgImageY']) showOption(document.querySelector(`[data-option="${k}"]`));
  livePreview();
  if (done) save();
};

function initBgImage() {
  const input = $('bgImageFile');
  $('bgImageChoose').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    if (f.size > BG_IMAGE_MAX_BYTES) { $('bgImageError').textContent = tr('err.bgImage'); return; }
    const reader = new FileReader();
    reader.onload = () => sendBackground({ data: reader.result });
    reader.readAsDataURL(f);
  });
  $('bgImageRemove').addEventListener('click', () => sendBackground({ remove: true }));
  syncBgImage();
}

function toggleInList(list, id, on) {
  const i = list.indexOf(id);
  if (on && i < 0) list.push(id);
  if (!on && i >= 0) list.splice(i, 1);
}

function saveLabel(s) {
  const owner = s.account === 'local' ? tr('save.local') : s.account === 'rgon' ? tr('save.rgon', { dir: s.dir || '' }) : tr('save.account', { account: s.account });
  const prog = s.deadGod ? 'Dead God' : s.achievements ? `${tr('save.achievements', s.achievements)} (${Math.floor((s.achievements.done / s.achievements.total) * 1000) / 10}%)` : tr('save.noData');
  const time = s.playtime ? ` · ${I18N.duration(lang, s.playtime)}` : '';
  return `${owner} · ${tr('save.slot', { slot: s.slot })} · ${prog}${time} · ${new Date(s.mtime).toLocaleDateString(lang)}`;
}

async function setSaveFile(file) {
  // "Copiar como ruta" de Windows añade comillas.
  const clean = file.trim().replace(/^"(.*)"$/, '$1');
  const previous = config.saveFile;
  config.saveFile = clean;
  saveFileError = await save();
  if (saveFileError) config.saveFile = previous;
  $('saveFile').value = saveFileError ? clean : config.saveFile;
  refreshStatus();
}

function initSavePicker(choices) {
  const select = $('saveId');
  for (const s of choices.saves) select.add(new Option(saveLabel(s), s.id));
  select.add(new Option(tr('save.other'), CUSTOM_SAVE));
  if (!config.saveId) select.add(new Option(tr('save.choose'), ''), 0);
  // Si el guardado elegido ya no existe, se indica en vez de mostrar otro en su lugar.
  if (config.saveId && config.saveId !== CUSTOM_SAVE && !choices.saves.some(s => s.id === config.saveId)) {
    select.add(new Option(tr('save.notFound', { id: config.saveId }), config.saveId), 0);
  }
  select.value = config.saveId || '';
  $('saveFile').value = config.saveFile;
  $('customSave').hidden = config.saveId !== CUSTOM_SAVE;

  select.addEventListener('change', async () => {
    config.saveId = select.value || null;
    $('customSave').hidden = config.saveId !== CUSTOM_SAVE;
    saveFileError = '';
    await save();
    refreshStatus();
  });
  $('saveFile').addEventListener('change', () => setSaveFile($('saveFile').value));
  $('browseSave').addEventListener('click', async () => {
    $('browseSave').disabled = true;
    try {
      const r = await fetch('api/pick-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(x => x.json());
      if (r.path) await setSaveFile(r.path);
    } finally { $('browseSave').disabled = false; }
  });
}

function showOption(e) {
  if (e.dataset.option === 'font') ensureFontOption(config.options.font);
  e[e.type === 'checkbox' ? 'checked' : 'value'] = config.options[e.dataset.option];
  const out = e.parentElement.querySelector('output');
  if (out) out.value = e.value;
}

const readOption = e => (e.type === 'checkbox' ? e.checked : e.type === 'number' || e.type === 'range' ? Number(e.value) : e.value);

function initOptions() {
  for (const e of document.querySelectorAll('[data-option]')) {
    const key = e.dataset.option;
    showOption(e);
    e.addEventListener('input', () => {
      const out = e.parentElement.querySelector('output');
      if (out) out.value = e.value;
      // Los números a medio escribir (un ancho de "9") no se muestran: se aplican al confirmar el campo.
      if (e.type === 'number') return;
      config.options[key] = readOption(e);
      syncDependents();
      livePreview();
    });
    e.addEventListener('change', async () => {
      config.options[key] = readOption(e);
      hideToast();
      await save(SIZE_OPTIONS.includes(key));
      // El servidor rechaza los valores no válidos: el control vuelve al valor guardado.
      showOption(e);
    });
  }
}

// ---------- Cambios en bloque: temas y «Restablecer», con «Deshacer» ----------
let toastTimer = null;
const TOAST_MS = 15000;
const snapshot = () => JSON.parse(JSON.stringify({ show: config.show, goals: config.goals, watched: config.watched, asBars: config.asBars || [], options: config.options }));

// La imagen de fondo solo se cambia con sus botones: ni un tema ni deshacer la quitan o la recuperan.
async function restore(state) {
  const sizeChanged = SIZE_OPTIONS.some(k => state.options[k] !== config.options[k]);
  const bgImage = config.options.bgImage;
  Object.assign(config, JSON.parse(JSON.stringify(state)));
  config.options.bgImage = bgImage;
  await save(sizeChanged);
  document.querySelectorAll('[data-option]').forEach(showOption);
  syncChecks();
}

async function bulkChange(message, change) {
  const before = snapshot();
  const after = snapshot();
  change(after);
  await restore(after);
  showToast(message, () => restore(before));
}

// Sin onUndo, el aviso solo informa.
function showToast(message, onUndo) {
  $('toastText').textContent = message;
  $('toastUndo').hidden = !onUndo;
  $('toastUndo').onclick = async () => { hideToast(); await onUndo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_MS);
}

function hideToast() {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
}

// Cada sección con data-reset lleva su botón: vuelve a los valores por defecto de los controles que contiene.
function initResets() {
  for (const box of document.querySelectorAll('[data-reset]')) {
    const heading = box.querySelector('h2, h3');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reset';
    button.textContent = tr('panel.reset');
    button.title = tr('panel.resetTitle');
    heading.classList.add('with-reset');
    heading.append(button);
    button.addEventListener('click', () => bulkChange(tr('panel.sectionReset', { name: heading.firstChild.textContent }), next => {
      for (const e of box.querySelectorAll('[data-option]')) next.options[e.dataset.option] = defaults.options[e.dataset.option];
      for (const c of box.querySelectorAll('input[data-show]')) next.show[c.dataset.show] = defaults.show[c.dataset.show];
      for (const list of new Set([...box.querySelectorAll('input[data-list]')].map(c => c.dataset.list))) next[list] = [...defaults[list]];
    }));
  }
}

// ---------- Contadores y logros vigilados: búsqueda y recuento ----------
const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function initListTools() {
  for (const box of document.querySelectorAll('.pick-list')) {
    const search = box.querySelector('.list-search');
    search.addEventListener('input', () => {
      const q = fold(search.value.trim());
      let shown = 0;
      for (const label of box.querySelectorAll('.checks label')) {
        const hit = !q || fold(label.textContent).includes(q);
        label.hidden = !hit;
        if (hit) shown++;
      }
      box.querySelector('.list-empty').hidden = shown > 0;
    });
  }
  updateListCounts();
}

function updateListCounts() {
  for (const box of document.querySelectorAll('.pick-list')) {
    const checks = box.querySelectorAll('.checks input');
    const n = [...checks].filter(c => c.checked).length;
    box.querySelector('.list-count').textContent = tr('list.count', { n, total: checks.length });
  }
}

function initThemes() {
  const select = $('theme');
  select.add(new Option(tr('look.applyTheme'), ''));
  for (const id of Object.keys(THEMES)) select.add(new Option(tr('theme.' + id), id));
  select.addEventListener('change', async () => {
    const id = select.value;
    select.value = '';
    if (!id) return;
    await bulkChange(tr('panel.themeApplied', { name: tr('theme.' + id) }), next => Object.assign(next.options, appearance, THEMES[id]));
  });
  $('themeSave').addEventListener('click', () => askName('themeNameRow', '', name => themeRequest({ action: 'save', name, options: config.options },
    () => showToast(tr('theme.saved', { name }), null))));
  renderMyThemes();
}

// ---------- Temas del usuario ----------
async function themeRequest(body, after) {
  $('themeError').textContent = '';
  try {
    config.themes = (await post('api/themes', body)).themes;
    renderMyThemes();
    if (after) await after();
  } catch (e) { $('themeError').textContent = e.message; }
}

function button(text, onClick, title) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  b.addEventListener('click', onClick);
  return b;
}

function renderMyThemes() {
  const box = $('myThemes');
  box.replaceChildren();
  if (!config.themes.length) return;
  const head = document.createElement('div');
  head.className = 'my-themes-title';
  head.textContent = tr('theme.mine');
  box.append(head);
  for (const t of config.themes) {
    const row = document.createElement('div'), name = document.createElement('span');
    row.className = 'my-theme';
    name.textContent = t.name;
    row.append(name,
      button(tr('theme.apply'), () => bulkChange(tr('panel.themeApplied', { name: t.name }), next => Object.assign(next.options, appearance, t.options))),
      button('✎', () => askName('themeNameRow', t.name, n => themeRequest({ action: 'rename', id: t.id, name: n })), tr('theme.rename')),
      button('×', () => themeRequest({ action: 'delete', id: t.id },
        () => showToast(tr('theme.deleted', { name: t.name }), () => themeRequest({ action: 'save', name: t.name, options: t.options }))), tr('theme.delete')));
    box.append(row);
  }
}

// ---------- Perfiles ----------
const profileName = p => (p.id === MAIN ? tr('profile.main') : p.name);
const gotoProfile = id => { location.href = withProfile(location.pathname, id); };

function fillProfileSelects() {
  for (const [id, value] of [['profileSelect', config.profile], ['windowProfile', config.windowProfile], ['obsProfile', config.obsProfile]]) {
    const select = $(id);
    select.replaceChildren(...config.profileList.map(p => new Option(profileName(p), p.id)));
    select.value = value;
  }
  $('profileRename').disabled = $('profileDelete').disabled = config.profile === MAIN;
  fillRaceProfile();
}

async function profileRequest(body, after) {
  $('profileError').textContent = '';
  try { await after(await post('api/profiles', body)); } catch (e) { $('profileError').textContent = e.message; }
}

function initProfiles() {
  fillProfileSelects();
  $('profileSelect').addEventListener('change', () => gotoProfile($('profileSelect').value));
  $('profileNew').addEventListener('click', () => askName('profileNameRow', '', name =>
    profileRequest({ action: 'create', name, from: config.profile }, c => gotoProfile(c.profile))));
  $('profileRename').addEventListener('click', () => {
    const current = config.profileList.find(p => p.id === config.profile);
    askName('profileNameRow', current && current.name, name => profileRequest({ action: 'rename', id: config.profile, name }, c => {
      config.profileList = c.profileList;
      fillProfileSelects();
    }));
  });
  $('profileDelete').addEventListener('click', () => {
    const current = config.profileList.find(p => p.id === config.profile);
    if (!confirm(tr('profile.confirmDelete', { name: current ? current.name : '' }))) return;
    profileRequest({ action: 'delete', id: config.profile }, () => gotoProfile(MAIN));
  });
  for (const key of ['windowProfile', 'obsProfile']) {
    $(key).addEventListener('change', async () => {
      config[key] = $(key).value;
      await save();
      fillProfileSelects();
      $('link').textContent = currentLink();
    });
  }
}

// ---------- Exportar e importar ----------
// look: solo la apariencia (lo que cambia un tema). all: también qué se muestra, contadores, logros vigilados y temas.
function exportSettings(scope) {
  const data = { app: 'MultiTracker', kind: 'settings', version: 1, scope };
  if (scope === 'look') data.options = Object.fromEntries(Object.keys(appearance).map(k => [k, config.options[k]]));
  else {
    data.options = Object.fromEntries(Object.entries(config.options).filter(([k]) => !GLOBAL_OPTIONS.includes(k)));
    Object.assign(data, { show: config.show, goals: config.goals, watched: config.watched, asBars: config.asBars || [], themes: config.themes.map(({ name, options }) => ({ name, options })) });
  }
  const current = config.profileList.find(p => p.id === config.profile);
  const slug = fold(profileName(current || { id: MAIN })).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'perfil';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `multitracker-${scope === 'look' ? 'look' : 'settings'}-${slug}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function importSettings(file) {
  $('transferError').textContent = '';
  let data = null;
  try { data = JSON.parse(await file.text()); } catch { /* se avisa abajo */ }
  if (!data || data.app !== 'MultiTracker' || data.kind !== 'settings' || !data.options || typeof data.options !== 'object') {
    $('transferError').textContent = tr('transfer.invalid');
    return;
  }
  // El servidor descarta lo que no conozca; aquí solo se evita tocar lo común a todos los perfiles.
  const options = Object.fromEntries(Object.entries(data.options).filter(([k]) => !GLOBAL_OPTIONS.includes(k) && k in config.options));
  let themes = 0;
  for (const t of Array.isArray(data.themes) ? data.themes : []) {
    try { config.themes = (await post('api/themes', { action: 'save', name: t && t.name, options: t && t.options })).themes; themes++; } catch { /* nombre vacío o demasiados temas */ }
  }
  renderMyThemes();
  const message = tr('transfer.imported', { name: file.name }) + (themes ? ' ' + tr('transfer.themesAdded', { n: themes }) : '');
  await bulkChange(message, next => {
    Object.assign(next.options, options);
    if (data.show && typeof data.show === 'object') Object.assign(next.show, data.show);
    for (const k of ['goals', 'watched', 'asBars']) if (Array.isArray(data[k])) next[k] = data[k].filter(x => typeof x === 'string');
  });
}

function initTransfer() {
  $('exportLook').addEventListener('click', () => exportSettings('look'));
  $('exportAll').addEventListener('click', () => exportSettings('all'));
  $('importButton').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', () => {
    const f = $('importFile').files[0];
    $('importFile').value = '';
    if (f) importSettings(f);
  });
}

// Lista de fuentes: Upheaval (incluida) y luego todas las instaladas en el PC, por orden alfabético. Windows tarda un
// momento en listarlas: hasta entonces se ven las sugeridas. Cada nombre se muestra con su propia fuente.
const fontOption = name => {
  const o = new Option(name, name);
  o.style.fontFamily = `"${name}", system-ui, sans-serif`;
  return o;
};

// La fuente guardada puede no estar instalada en este PC (un tema importado): se añade para no perderla.
function ensureFontOption(name) {
  const list = $('fonts');
  if (name && ![...list.options].some(o => o.value === name)) list.append(fontOption(name));
}

async function initFonts() {
  const list = $('fonts');
  for (const o of list.options) o.style.fontFamily = `"${o.value}", system-ui, sans-serif`;
  try {
    const { fonts } = await fetch('api/fonts').then(r => r.json());
    if (!fonts.length) return;
    list.replaceChildren(fontOption('Upheaval'), ...fonts.filter(n => n !== 'Upheaval').map(fontOption));
  } catch { /* se quedan las sugeridas */ }
  ensureFontOption(config.options.font);
  list.value = config.options.font;
}

// Cambiar de idioma recarga el panel: así todos los textos, también los que vienen del servidor, salen ya traducidos.
// ---------- Compartir la partida y ver la de otra persona ----------
function renderShare(sh) {
  if (!sh) return;
  const on = $('shareOn');
  if (on !== document.activeElement) on.checked = sh.enabled;
  on.disabled = !sh.available;
  $('shareCodeRow').hidden = !(sh.enabled && sh.code);
  $('shareCode').textContent = sh.code;
  const status = !sh.available ? 'share.unavailable' : !sh.enabled ? null
    : sh.status === 'ok' ? 'share.live' : sh.status === 'error' ? 'share.error.' + sh.error : 'share.connecting';
  $('shareStatus').className = 'note' + (sh.enabled && sh.status === 'error' ? ' error' : '');
  $('shareStatus').textContent = status ? tr(status, { n: sh.watchers }) : '';
}

function renderWatch(src) {
  const code = config.options.watchCode;
  $('watchStop').disabled = !code;
  if (document.activeElement !== $('watchCode') && !$('watchCode').dataset.dirty) $('watchCode').value = code;
  if (!src) { if (!$('watchStatus').classList.contains('error')) $('watchStatus').textContent = ''; return; }
  const ago = src.at ? Math.max(0, Math.round((Date.now() - src.at) / 1000)) : 0;
  $('watchStatus').className = 'note' + (['notFound', 'offline', 'unavailable'].includes(src.status) ? ' error' : '');
  $('watchStatus').textContent = tr('watch.status.' + src.status, { code: src.code, seconds: ago });
}

async function shareRequest(action) {
  $('shareStatus').className = 'note';
  $('shareStatus').textContent = tr('share.connecting');
  try { renderShare(await post('api/share', { action })); } catch (e) {
    $('shareStatus').className = 'note error';
    $('shareStatus').textContent = e.message;
    $('shareOn').checked = action === 'stop';
  }
}

async function setWatchCode(text) {
  const code = String(text || '').toUpperCase().replace(/[\s-]/g, '');
  config.options.watchCode = code;
  await save();
  $('watchCode').dataset.dirty = '';
  // El servidor no guarda un código mal escrito: se queda el anterior.
  if (config.options.watchCode !== code) {
    $('watchStatus').className = 'note error';
    $('watchStatus').textContent = tr('watch.invalid');
    $('watchCode').value = code;
    return;
  }
  $('watchStatus').className = 'note';
  $('watchStatus').textContent = code ? tr('watch.status.connecting', { code }) : '';
  refreshStatus();
}

function initRemote(share) {
  renderShare(share);
  $('shareOn').addEventListener('change', () => shareRequest($('shareOn').checked ? 'start' : 'stop'));
  $('shareRenew').addEventListener('click', () => shareRequest('renew'));
  $('shareCopy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('shareCode').textContent);
    $('shareCopy').textContent = tr('share.copied');
    setTimeout(() => { $('shareCopy').textContent = tr('share.copy'); }, 1500);
  });
  $('watchCode').value = config.options.watchCode;
  $('watchCode').addEventListener('input', () => { $('watchCode').dataset.dirty = '1'; });
  $('watchCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setWatchCode($('watchCode').value); } });
  $('watchStart').addEventListener('click', () => setWatchCode($('watchCode').value));
  $('watchStop').addEventListener('click', () => { $('watchCode').value = ''; setWatchCode(''); });
  renderWatch(null);
}

// ---------- Vista de carrera ----------
const RACE_SLOTS = 4;
let race = null;
// Enlace de la vista de carrera para OBS: el mismo sitio que el de la vista normal.
const raceLink = () => obsUrl.replace(/overlay\.html.*$/, 'race.html');

async function copyButton(button, text, key) {
  await navigator.clipboard.writeText(text);
  button.textContent = tr('panel.linkCopied');
  setTimeout(() => { button.textContent = tr(key); }, 1500);
}

function fillRaceProfile() {
  const select = $('raceProfile');
  if (!race || !select) return;
  select.replaceChildren(...config.profileList.map(p => new Option(profileName(p), p.id)));
  select.value = race.profile;
}

function showRace() {
  for (let i = 0; i < RACE_SLOTS; i++) {
    const name = $('raceName' + i), code = $('raceCode' + i);
    if (name !== document.activeElement) name.value = race.slots[i].name;
    if (code !== document.activeElement) { code.value = race.slots[i].code; code.classList.remove('bad'); }
  }
  $('raceLayout').value = race.layout;
  $('raceDelay').value = race.delay;
  $('raceDelay').parentElement.querySelector('output').value = race.delay;
  fillRaceProfile();
}

// Guarda la carrera tal como está en el panel. Un código mal escrito no se guarda: se marca en rojo.
async function saveRace() {
  const typed = [];
  const body = {
    slots: Array.from({ length: RACE_SLOTS }, (_, i) => {
      typed[i] = $('raceCode' + i).value.toUpperCase().replace(/[\s-]/g, '');
      return { name: $('raceName' + i).value, code: typed[i] };
    }),
    layout: $('raceLayout').value, delay: Number($('raceDelay').value), profile: $('raceProfile').value,
  };
  try { race = await post('api/race', body); } catch (e) { $('raceStatus').className = 'note error'; $('raceStatus').textContent = e.message; return; }
  showRace();
  const bad = typed.map((c, i) => (c && race.slots[i].code !== c ? i : -1)).filter(i => i >= 0);
  for (const i of bad) { $('raceCode' + i).value = typed[i]; $('raceCode' + i).classList.add('bad'); }
  $('raceStatus').className = 'note' + (bad.length ? ' error' : '');
  $('raceStatus').textContent = bad.length ? tr('watch.invalid') : '';
  if (!bad.length) renderRaceStatus();
}

// Estado de cada hueco con código: conectado, sin partida aún, código inexistente...
async function renderRaceStatus() {
  if (!race || $('raceStatus').classList.contains('error')) return;
  const filled = race.slots.map((s, i) => [s, i + 1]).filter(([s]) => s.code);
  if (!filled.length) { $('raceStatus').textContent = ''; return; }
  const lines = await Promise.all(filled.map(async ([s, n]) => {
    try {
      const src = (await fetch('api/state?race=' + n).then(r => r.json())).sources.remote;
      const ago = src.at ? Math.max(0, Math.round((Date.now() - src.at) / 1000)) : 0;
      return `${n}. ${tr('watch.status.' + src.status, { code: s.code, seconds: ago })}`;
    } catch { return `${n}. ${tr('watch.status.offline', { code: s.code, seconds: 0 })}`; }
  }));
  if (!$('raceStatus').classList.contains('error')) $('raceStatus').textContent = lines.join(' ');
}

async function initRace() {
  const box = $('raceSlots');
  for (let i = 0; i < RACE_SLOTS; i++) {
    const name = document.createElement('input'), code = document.createElement('input');
    name.id = 'raceName' + i; name.maxLength = 40; name.spellcheck = false; name.placeholder = tr('race.name');
    name.setAttribute('aria-label', tr('race.name') + ' ' + (i + 1));
    code.id = 'raceCode' + i; code.maxLength = 12; code.spellcheck = false; code.autocomplete = 'off'; code.className = 'race-code';
    code.placeholder = tr('watch.placeholder'); code.setAttribute('aria-label', tr('watch.placeholder') + ' ' + (i + 1));
    for (const input of [name, code]) {
      input.addEventListener('change', saveRace);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    }
    box.append(Object.assign(document.createElement('b'), { textContent: i + 1 }), name, code);
  }
  for (const id of ['raceLayout', 'raceProfile', 'raceDelay']) $(id).addEventListener('change', saveRace);
  $('raceDelay').addEventListener('input', () => { $('raceDelay').parentElement.querySelector('output').value = $('raceDelay').value; });
  $('raceOpen').addEventListener('click', () => window.open(new URL('race.html', location.href).href, 'isaac-race', 'popup,width=900,height=484'));
  try { race = await fetch('api/race').then(r => r.json()); showRace(); renderRaceStatus(); } catch { /* se verá al recargar */ }
}

// ---------- Pestañas ----------
// La pestaña abierta se recuerda en este navegador; si no se puede, se empieza en «General».
const TAB_KEY = 'multitracker.tab';
function showTab(id) {
  $('form').dataset.tab = id;
  for (const b of document.querySelectorAll('[data-tab-button]')) b.setAttribute('aria-selected', String(b.dataset.tabButton === id));
  try { localStorage.setItem(TAB_KEY, id); } catch { /* sin almacenamiento: no se recuerda */ }
}
function initTabs() {
  for (const b of document.querySelectorAll('[data-tab-button]')) b.addEventListener('click', () => showTab(b.dataset.tabButton));
  let saved = null;
  try { saved = localStorage.getItem(TAB_KEY); } catch { /* sin almacenamiento */ }
  showTab(saved === 'multi' ? 'multi' : 'general');
}

function initLanguage(languages) {
  const select = $('language');
  for (const [id, name] of Object.entries(languages)) select.add(new Option(name, id));
  select.value = lang;
  // Idioma de la vista de este perfil: el del panel u otro cualquiera.
  const view = $('viewLanguage');
  view.add(new Option(tr('run.viewLangPanel'), 'panel'));
  for (const [id, name] of Object.entries(languages)) view.add(new Option(name, id));
  select.addEventListener('change', async () => {
    config.language = select.value;
    await save();
    location.reload();
  });
}

// Apartado «Acerca de»: redes de Mafla y apoyo en Ko-fi (también en el botón de la barra superior).
// En la aplicación de escritorio, los enlaces se abren en el navegador (desktop/main.js).
const SOCIAL = [
  ['GitHub', 'https://github.com/maflatv'],
  ['YouTube', 'https://www.youtube.com/@MaflaTV'],
  ['Twitch', 'https://www.twitch.tv/maflatv'],
  ['Instagram', 'https://www.instagram.com/mafla.tv/'],
  ['TikTok', 'https://www.tiktok.com/@maflatv'],
];
const externalLink = (href, text, className) => {
  const a = document.createElement('a');
  a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = text;
  if (className) a.className = className;
  return a;
};

function initAbout() {
  const [before, after = ''] = tr('about.supportText').split('{link}');
  $('supportPanelText').replaceChildren(before, externalLink(KOFI, 'Ko-fi'), after);
  $('supportLink').href = $('supportButton').href = KOFI;
  $('socialLinks').replaceChildren(...SOCIAL.map(([name, href]) => externalLink(href, name, 'button')));
}

// En la aplicación de escritorio, el enlace para OBS solo existe si el usuario lo activa.
function initObs() {
  if (!desktop) return;
  $('obsOption').hidden = false;
  $('obsNote').hidden = false;
  $('obsServer').checked = !!config.obsServer;
  $('obsServer').addEventListener('change', async () => {
    config.obsServer = $('obsServer').checked;
    await save();
    refreshStatus();
  });
}

// Enlace para la fuente de navegador de OBS, con el perfil elegido para OBS.
const obsLink = () => withProfile(obsUrl, config.obsProfile);
// Enlace de la pestaña elegida en la vista previa (la vista entera o una parte suelta con ?part=).
const currentLink = () => withPart(obsLink(), previewPart);

function selectPreview(part) {
  previewPart = part;
  for (const b of $('previewTabs').querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.part === part));
  $('preview').src = withPart(withProfile('overlay.html', PROFILE), part);
  syncPreviewSize();
  $('link').textContent = currentLink();
}

function syncObs(obs) {
  if (!desktop) return;
  const running = !!(obs && obs.running);
  if (obs && obs.url) obsUrl = obs.url;
  $('link').textContent = currentLink();
  $('linkRow').hidden = !running;
  $('obsProfileRow').hidden = !running;
  $('copyLink').hidden = !running;
  $('obsNote').className = 'note' + (obs && obs.error ? ' error' : '');
  $('obsNote').textContent = obs && obs.error ? tr('obs.portBusy', { port: obs.port }) : tr('obs.serverNote');
}

async function refreshStatus() {
  const s = await fetch(api('api/state')).then(r => r.json());
  // Si se ha estirado la ventana del tracker, el ancho y el alto del panel la siguen (salvo mientras se escriben).
  const o = s.config.options;
  if (SIZE_OPTIONS.some(k => o[k] !== config.options[k])) {
    for (const k of SIZE_OPTIONS) {
      config.options[k] = o[k];
      const input = document.querySelector(`[data-option="${k}"]`);
      if (input !== document.activeElement) showOption(input);
    }
    syncPreviewSize();
    syncIconControls();
  }
  renderShare(s.share);
  renderWatch(s.sources.remote);
  renderRaceStatus();
  const logErr = s.sources.log.error, src = s.sources.save;
  $('logStatus').className = 'note' + (logErr ? ' error' : '');
  $('logStatus').textContent = s.sources.remote ? tr('watch.instead', { code: s.sources.remote.code })
    : logErr ? tr('run.logError', { error: logErr })
    : s.run ? tr('run.following', { seed: s.run.seed, slot: s.run.slot })
    : s.sources.log.missing ? tr('run.noLog') : tr('run.none');
  const error = saveFileError || src.error;
  $('saveStatus').className = 'note' + (error ? ' error' : '');
  if (saveFileError) $('saveStatus').textContent = saveFileError;
  else if (src.error) $('saveStatus').textContent = (s.progress ? tr('save.lastValid') : '') + src.error;
  else {
    const time = s.playtime ? tr('save.playtime', { time: I18N.duration(lang, s.playtime) }) : '';
    const fmt = src.format ? tr('save.format', { header: src.format.header || '?', achievements: src.format.achievements }) : '';
    const warns = (src.warnings || []).map(w => '\n' + (w.key.startsWith('save.info.') ? 'ℹ ' : '⚠ ') + w.text).join('');
    $('saveStatus').textContent = tr('save.reading', { file: src.file }) + time + (s.progress && s.progress.complete ? tr('save.complete') : '') + fmt + warns;
    $('saveStatus').style.whiteSpace = warns ? 'pre-line' : '';
  }
  syncObs(s.obs);
  renderUpdate(s.update);
}

// ---------- Actualizaciones (solo la versión instalada) ----------
// Nunca se descarga nada sin que el usuario lo pida: el aviso ofrece descargar y, al terminar, reiniciar.
// «Ahora no» oculta el aviso de esa versión hasta el siguiente arranque.
const UPDATE_POLL_MS = 700;
const UPDATE_MESSAGES = {
  available: ['update.available', 'update.download', 'download'],
  downloading: ['update.downloading', null, null],
  ready: ['update.ready', 'update.restart', 'install'],
  error: ['update.error', null, null],
};
let updateLater = null;
let updatePolling = false;
// Versión del aviso que se ve ahora, para que «Ahora no» oculte esa y no la siguiente.
let shownUpdate = null;

function renderUpdate(u) {
  const enabled = !!(u && u.enabled);
  shownUpdate = enabled ? u.version : null;
  $('updateCheck').hidden = !enabled;
  $('updatePortable').hidden = !(desktop && u && !u.installed);
  const msg = enabled && UPDATE_MESSAGES[u.state];
  $('updateBar').hidden = !msg || (u.state === 'available' && updateLater === u.version);
  if (msg) {
    $('updateBar').classList.toggle('error', u.state === 'error');
    $('updateText').textContent = tr(msg[0], { version: u.version, percent: u.percent, error: u.error });
    $('updateButton').hidden = !msg[1];
    if (msg[1]) { $('updateButton').textContent = tr(msg[1]); $('updateButton').dataset.action = msg[2]; }
    $('updateLater').hidden = u.state !== 'available';
  }
  $('updateNote').textContent = enabled ? ({ checking: tr('update.checking'), latest: tr('update.latest') }[u.state] || '') : '';
  $('checkUpdates').disabled = !enabled || ['checking', 'downloading', 'ready'].includes(u.state);
  // Mientras busca o descarga, se pregunta más a menudo para que el porcentaje avance.
  if (enabled && ['checking', 'downloading'].includes(u.state) && !updatePolling) {
    updatePolling = true;
    setTimeout(async () => {
      updatePolling = false;
      try { renderUpdate((await fetch(api('api/state')).then(r => r.json())).update); } catch { /* se reintenta en el próximo refresco */ }
    }, UPDATE_POLL_MS);
  }
}

async function updateAction(action) {
  const r = await fetch('api/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  if (r.ok) renderUpdate(await r.json());
}

function initUpdates(u) {
  $('updateButton').addEventListener('click', () => updateAction($('updateButton').dataset.action));
  $('checkUpdates').addEventListener('click', () => updateAction('check'));
  $('updateLater').addEventListener('click', () => { updateLater = shownUpdate; $('updateBar').hidden = true; });
  renderUpdate(u);
}

async function init() {
  const [state, choices] = await Promise.all([fetch(api('api/state')).then(r => r.json()), fetch('api/choices').then(r => r.json())]);
  appearance = choices.appearance;
  config = state.config;
  lang = state.lang;
  desktop = state.desktop;
  $('openLiveSplit').hidden = state.edition !== 'avanzada';
  $('previewTabs').querySelector('[data-part="timer"]').hidden = state.edition !== 'avanzada';
  document.documentElement.lang = lang;
  I18N.apply(lang, document);
  // En la aplicación de escritorio, las ventanas se fijan encima de las demás con el clic derecho (desktop/main.js).
  if (desktop) for (const id of ['openWindow', 'raceOpen']) $(id).title = tr('window.pinHint');
  // Para saber qué versión tiene abierta quien informa de un fallo. «dev» al ejecutar desde el código.
  $('appVersion').textContent = tr('about.version', { version: state.version || 'dev' });
  initUpdates(state.update);

  syncPreviewSize();
  initLanguage(choices.languages);
  initAbout();
  initSavePicker(choices);
  defaults = choices.defaults;
  const group = (parent, keys, prefix) => {
    for (const k of keys) checkbox(parent, tr(prefix + k), { show: k }, on => { config.show[k] = on; hideToast(); save(); });
  };
  group($('showRun'), RUN_SHOW, 'run.');
  group($('showCoop'), ['players'], 'run.');
  initTabs();
  initRemote(state.share);
  initRace();
  group($('showProgress'), PROGRESS_SHOW, 'progress.');
  const pick = (list, entries) => {
    for (const x of entries) checkbox($(list), x.name, { list, id: x.id }, on => { toggleInList(config[list], x.id, on); hideToast(); updateListCounts(); save(); });
  };
  pick('goals', choices.goals);
  pick('watched', choices.watched);
  syncChecks();
  initOptions();
  initBgImage();
  syncIconControls();
  syncDependents();
  initThemes();
  initProfiles();
  initTransfer();
  initResets();
  initListTools();
  $('toastClose').addEventListener('click', hideToast);
  initObs();
  initFonts();

  $('testHighlight').addEventListener('click', () => $('preview').contentWindow.testHighlight());
  $('link').textContent = currentLink();
  $('watchLink').addEventListener('click', () => copyButton($('watchLink'), withProfile(obsUrl, PROFILE), 'watch.copyLink'));
  $('raceCopy').addEventListener('click', () => copyButton($('raceCopy'), raceLink(), 'race.copyLink'));
  for (const b of $('previewTabs').querySelectorAll('button')) b.addEventListener('click', () => selectPreview(b.dataset.part));
  $('copyLink').addEventListener('click', async () => {
    await navigator.clipboard.writeText(currentLink());
    $('copyLink').textContent = tr('panel.linkCopied');
    setTimeout(() => { $('copyLink').textContent = tr('panel.copyLink'); }, 1500);
  });
  $('openWindow').addEventListener('click', () => window.open(withProfile(overlayUrl, config.windowProfile), 'isaac-tracker', `popup,width=${config.options.viewWidth},height=${config.options.viewHeight}`));

  refreshStatus();
  setInterval(refreshStatus, STATUS_POLL_MS);
}

init();
