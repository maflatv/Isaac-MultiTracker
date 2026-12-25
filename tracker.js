// Tracker unificado: partida actual (log.txt) y progreso hacia Dead God (guardado). Solo lee archivos del juego.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeJoin, MIME, send, readBody, writeFile, readJson } = require('./lib/http.js');
const { readAsset } = require('./lib/runtime.js');
const { pickFile } = require('./lib/filepicker.js');
const { activeSteamAccount } = require('./paths.js');
const { listFonts } = require('./lib/fonts.js');
const { RunLog } = require('./lib/log.js');
const { createAchievementIcons } = require('./lib/steamicons.js');
const { COSTUMES, OWNER_SPRITES } = require('./lib/resources.js');
const { SaveError, parseSave, summarize, listSaves, formatWarnings, fileSlot, engineSlot, fileKey, COUNTER_GOALS, WATCHED_ACHIEVEMENTS } = require('./lib/save.js');
const { loadGameData, isChristmasItem, christmasIcon, floorLabel, TRANSFORMS, TRANSFORM_GOAL } = require('./lib/gamedata.js');
const { loadModCatalog } = require('./lib/mods.js');
const { LANGUAGES, resolve: resolveLanguage, t } = require('./app/i18n.js');
const { Remote, normalizeCode, isCode, DEFAULT_RELAY } = require('./lib/remote.js');

const LOG_POLL_MS = 1000;
// Los trinkets absorbidos van como objetos con este desplazamiento (igual que en lib/log.js y items.json).
const TRINKET_OFFSET = 2000;
// El contador de frames de la partida avanza 30 veces por segundo.
const GAME_FPS = 30;
const PLAYTIME_VERSION = 1;

const CUSTOM_SAVE = 'custom';
const MAX_SAVE_BYTES = 1024 * 1024;

// Lo que cambian los temas del panel; el resto de opciones no les afecta.
const APPEARANCE = {
  font: 'Upheaval', fontSize: 20, bold: true, textEffect: 'shadow',
  // Resaltado de la línea del personaje (personaje, piso, seed, racha...): contorno o brillo alrededor de cada letra.
  whoOutline: 'outline', whoOutlineColor: '#000000', whoOutlineSize: 2,
  textColor: '#f0e4d8', accentColor: '#f0ad4e', doneColor: '#8fd18f',
  blindColor: '#c77dff',
  // Tamaño del texto de la partida actual, en % del tamaño del texto: así todo sigue a «Tamaño» y se mantienen las
  // proporciones. Con una fuente pixelada, overlay.js lo ajusta al tamaño nítido más cercano.
  runCharScale: 100, runInfoScale: 100, runTransformsScale: 100, runDescScale: 100,
  iconGap: 2, iconEffect: 'none',
  // Cabeza de quien lleva el objeto (Jacob y Esaú, Tainted Lazarus): sobre un círculo de su color o sola, su tamaño
  // respecto al icono y la esquina donde va (bl, br, tl, tr: abajo/arriba e izquierda/derecha).
  ownerBadgeBg: false, ownerBadgeSize: 'medium', ownerBadgeCorner: 'bl',
  rowGap: 6, padding: 8, radius: 0, align: 'left', itemsPosition: 'below',
  // Ancho de la columna lateral del banner: automático (según su contenido) o fijo.
  sideAuto: true, sideWidth: 180,
  background: 'transparent', color: '#1d1714', backgroundOpacity: 100,
};
const DEFAULTS = {
  // Inglés por defecto; el usuario lo cambia en el panel y queda guardado en config.json.
  language: 'en',
  saveId: null,
  saveFile: '',
  // Solo en la aplicación de escritorio: servir la vista por http://localhost para la fuente de navegador de OBS.
  obsServer: false,
  // Perfil que usa la ventana del tracker y el del enlace para OBS ('main' es la configuración principal).
  windowProfile: 'main', obsProfile: 'main',
  // Temas guardados por el usuario: [{ id, name, options }], comunes a todos los perfiles.
  themes: [],
  show: { character: true, players: true, seed: true, floor: true, runTime: false, items: true, description: false, transforms: true, playtime: false, achievements: true, collection: true, winStreak: true, marksHard: false, marksAny: false, challenges: false },
  goals: [],
  watched: [],
  // Con progressStyle 'mixed': lo que se ve como barra (o texto); el resto, como icono. Totales (claves de show),
  // contadores y logros vigilados.
  asBars: [],
  options: {
    ...APPEARANCE, layout: 'banner', iconAuto: true, iconSize: 40, rows: 0, maxItems: 0, removed: 'dim', markItem: 'hover', hoverDesc: true, progressStyle: 'icons', pendingLook: 'color', hideDone: false, floorGroups: true, transformsClose: true, highlight: true, highlightSeconds: 5,
    // Cómo se destaca el objeto recién tomado: pantalla completa, aviso en una esquina, vuelo hasta su hueco, foco sobre
    // él, marquesina o solo un pulso en su icono.
    highlightStyle: 'full',
    // Si no caben los objetos: 'pages' los reparte en páginas que rotan cada pageSeconds (en automático, los iconos
    // no bajan de pageMinIcon); 'shrink' encoge y superpone los iconos. pageSeconds vale también para la columna lateral.
    overflow: 'pages', pageMinIcon: 32, pageSeconds: 5, pageDots: true,
    // Cambio de página: deslizar (de izquierda a derecha o al revés), fundido o sin efecto, y cuánto dura en ms.
    pageEffect: 'slide', pageDirection: 'ltr', pageAnimMs: 600,
    // Velocidad de la pasarela ('marquee'), en píxeles por segundo. pageDirection también vale para ella.
    marqueeSpeed: 40,
    // Progreso con progressStyle 'both': alterna iconos y texto cada progressSwapSeconds, con un fundido de progressFadeMs.
    progressSwapSeconds: 8, progressFadeMs: 600,
    // Tamaño del área útil de la ventana del tracker: por defecto, el de la ventana de Rebirth Item Tracker.
    viewWidth: 900, viewHeight: 121,
    // Maldición del ciego: 'floor' solo en el separador del piso, 'items' también en cada objeto, 'none' sin marca.
    blindMark: 'floor',
    // Idioma de la vista ('panel': el del panel) y nombres del juego (objetos, transformaciones, logros) traducidos a
    // ese idioma o con su nombre original en inglés. Va en cada perfil: OBS puede mostrarse en otro idioma que la ventana.
    viewLanguage: 'panel', gameNames: 'translated',
    // Partidas online: los objetos de todos con la insignia de quién lo tomó ('all'), solo los propios ('mine') o una
    // fila por jugador ('rows'); y si se destaca y describe solo lo que toma uno mismo ('mine') o lo de todos ('all').
    coopItems: 'all', coopHighlight: 'mine',
    // Ver la partida de otra persona en esta vista: su código ('' = la propia) y cuántos segundos de retraso, para ir a
    // la par con su directo.
    watchCode: '', watchDelay: 10,
    // Imagen de fondo propia, aparte de los temas. bgImage: "<extensión>:<marca de tiempo>" o '' sin imagen; solo la cambia /api/background.
    bgImage: '', bgImageOpacity: 100, bgImageFit: 'cover', bgImageScale: 100, bgImageX: 50, bgImageY: 50,
  },
};
const LIMITS = {
  iconSize: [16, 96], rows: [0, 8], maxItems: [0, 200], highlightSeconds: [2, 20], fontSize: [10, 32], iconGap: [0, 16], rowGap: [0, 24], padding: [0, 32], radius: [0, 24], backgroundOpacity: [0, 100],
  viewWidth: [200, 3840], viewHeight: [60, 2160], whoOutlineSize: [1, 4], bgImageOpacity: [0, 100], bgImageScale: [10, 400], bgImageX: [-100, 200], bgImageY: [-100, 200],
  watchDelay: [0, 120],
  runCharScale: [50, 250], runInfoScale: [50, 250], runTransformsScale: [50, 250], runDescScale: [50, 250],
  sideWidth: [120, 400], pageMinIcon: [16, 96], pageSeconds: [3, 20], pageAnimMs: [100, 2000], marqueeSpeed: [10, 300], progressSwapSeconds: [3, 60], progressFadeMs: [100, 3000],
};
const CHOICES = {
  layout: ['banner', 'wide'], removed: ['dim', 'hide'], markItem: ['none', 'latest', 'hover'], background: ['transparent', 'solid', 'brick'], textEffect: ['none', 'shadow', 'outline'],
  iconEffect: ['none', 'glow', 'shadow'], progressStyle: ['icons', 'text', 'both', 'mixed'], pendingLook: ['color', 'gray'], align: ['left', 'center', 'right'], itemsPosition: ['above', 'below'],
  bgImageFit: ['cover', 'contain', 'stretch', 'tile', 'scale'], blindMark: ['floor', 'items', 'none'],
  whoOutline: ['none', 'outline', 'glow'],
  ownerBadgeSize: ['small', 'medium', 'large'], ownerBadgeCorner: ['bl', 'br', 'tl', 'tr'],
  viewLanguage: ['panel', ...Object.keys(LANGUAGES)], gameNames: ['translated', 'original'],
  coopItems: ['all', 'mine', 'rows'], coopHighlight: ['mine', 'all'],
  highlightStyle: ['full', 'toast', 'fly', 'spotlight', 'ticker', 'pulse'],
  overflow: ['pages', 'marquee', 'shrink'], pageEffect: ['slide', 'fade', 'none'], pageDirection: ['ltr', 'rtl'],
};
// Imagen de fondo: se reconoce por sus primeros bytes, no por lo que diga quien la envía.
const BG_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const BG_IMAGE_TYPES = {
  png: { mime: 'image/png', test: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: 'image/jpeg', test: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  gif: { mime: 'image/gif', test: b => /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1')) },
  webp: { mime: 'image/webp', test: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
};
const FLAGS = ['iconAuto', 'hideDone', 'floorGroups', 'transformsClose', 'bold', 'highlight', 'hoverDesc', 'ownerBadgeBg', 'sideAuto', 'pageDots'];
const COLORS = ['color', 'textColor', 'accentColor', 'doneColor', 'blindColor', 'whoOutlineColor'];
// El nombre de la fuente acaba en CSS entre comillas dobles: se admiten los caracteres de los nombres de fuentes
// instaladas (letras, números, espacios, guiones, puntos, paréntesis, &, + y apóstrofos), nunca comillas dobles ni barras.
const FONT_NAME = /^[\p{L}\p{N} _\-.&+'()]{1,60}$/u;

// Perfiles: la configuración principal ('main') y otras con sus propios ajustes de lo que se muestra y cómo.
// Cada vista elige el suyo con ?profile= en la dirección (la ventana del tracker, la fuente de OBS, la vista previa).
const MAIN = 'main';
// Totales del progreso que pueden ir como barra o como icono (claves de show).
const PROGRESS_TOTALS = ['achievements', 'collection', 'marksHard', 'marksAny', 'challenges'];
const PROFILE_ID = /^p[0-9a-z]{1,20}$/;
const THEME_ID = /^t[0-9a-z]{1,20}$/;
const MAX_PROFILES = 10;
// Vista de carrera: cuántas partidas a la vez y cómo se reparten (una franja debajo de otra, o en cuadrícula de 2×2).
const RACE_SLOTS = 4;
const RACE_LAYOUTS = ['rows', 'grid'];
const MAX_THEMES = 30;
const NAME_MAX = 40;
// Comunes a todos los perfiles: la ventana del tracker es una sola y la imagen de fondo, un solo archivo.
const GLOBAL_OPTIONS = ['viewWidth', 'viewHeight', 'bgImage'];
// Lo que no es de un perfil sino del programa: guardado, idioma, OBS y qué perfil usa cada vista.
const GLOBAL_KEYS = ['language', 'obsServer', 'saveId', 'saveFile', 'windowProfile', 'obsProfile'];
// Nombres escritos por el usuario: sin caracteres de control y con un largo razonable.
const cleanName = s => (typeof s === 'string' ? s.replace(/\p{Cc}/gu, '').trim().slice(0, NAME_MAX) : '');
const newId = prefix => prefix + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);

// Copia en out solo las opciones conocidas con valores válidos. Devuelve out.
function sanitizeOptions(o, out) {
  o = o && typeof o === 'object' ? o : {};
  for (const [k, [min, max]] of Object.entries(LIMITS)) if (Number.isFinite(o[k])) out[k] = Math.min(max, Math.max(min, Math.round(o[k])));
  for (const [k, values] of Object.entries(CHOICES)) if (values.includes(o[k])) out[k] = o[k];
  for (const k of FLAGS) if (typeof o[k] === 'boolean') out[k] = o[k];
  for (const k of COLORS) if (/^#[0-9a-f]{6}$/i.test(o[k] || '')) out[k] = o[k];
  if (FONT_NAME.test(o.font || '')) out.font = o.font.trim();
  if (typeof o.watchCode === 'string') {
    const code = normalizeCode(o.watchCode);
    if (!code || isCode(code)) out.watchCode = code;
  }
  return out;
}
// Un tema solo guarda la apariencia (las claves de APPEARANCE), partiendo de la apariencia por defecto.
const themeOptions = o => {
  const all = sanitizeOptions(o, { ...APPEARANCE });
  return Object.fromEntries(Object.keys(APPEARANCE).map(k => [k, all[k]]));
};

// Error causado por lo que eligió el usuario: su mensaje (clave de app/i18n.js) se le muestra traducido en el panel.
class UserError extends Error {
  constructor(key, vars) { super(key); this.key = key; this.vars = vars; }
}

// Las rutas llegan de fuera: así funciona igual por su cuenta, en la aplicación de escritorio o montado en otra aplicación.
// options: { desktop, version, pickFile(initialDir, text), obsStatus(), onConfig(config),
//   update: { status(), action(name) } (solo la versión instalada: buscar, descargar e instalar actualizaciones),
//   edition: 'avanzada' en la edición avanzada, extensions: [createX(ctx)] (lo que solo lleva esa edición, como los
//   splits de LiveSplit). Cada extensión recibe los momentos de la partida y atiende sus propias rutas de la API }.
function createTracker({ resDir, gameDir, steamUserdata, dataDir }, options = {}) {
  const CONFIG_FILE = path.join(dataDir, 'config.json');
  const RUNS_FILE = path.join(dataDir, 'cache', 'runs.json');
  // Fuera de cache/: no se puede volver a calcular, así que no debe borrarse al limpiar la caché.
  const PLAYTIME_FILE = path.join(dataDir, 'playtime.json');
  const PROFILES_FILE = path.join(dataDir, 'known-profiles.json');
  const APP_ASSETS = 'app';
  const choosePath = options.pickFile || pickFile;
  const achievementIcons = createAchievementIcons({ steamUserdata, cacheDir: path.join(dataDir, 'cache', 'achievements') });

  // El archivo tal cual: lo común y la configuración principal arriba, los demás perfiles en profiles y los temas en themes.
  const readStored = () => {
    const c = readJson(CONFIG_FILE, {});
    return c && typeof c === 'object' ? c : {};
  };
  const profilesOf = stored => (stored.profiles && typeof stored.profiles === 'object' ? stored.profiles : {});
  const profileId = (stored, id) => (id && id !== MAIN && Object.hasOwn(profilesOf(stored), id) ? id : MAIN);

  // La configuración que ve una vista: lo común más los ajustes de su perfil (el principal si no existe).
  function loadConfig(profile) {
    const c = readStored(), profiles = profilesOf(c), id = profileId(c, profile);
    const own = id === MAIN ? c : profiles[id];
    const config = {
      ...DEFAULTS, ...c, profile: id,
      show: { ...DEFAULTS.show, ...own.show }, goals: Array.isArray(own.goals) ? own.goals : [], watched: Array.isArray(own.watched) ? own.watched : [],
      asBars: Array.isArray(own.asBars) ? own.asBars : [],
      options: { ...DEFAULTS.options, ...own.options },
      themes: Array.isArray(c.themes) ? c.themes : [],
      profileList: [{ id: MAIN, name: '' }, ...Object.entries(profiles).map(([pid, p]) => ({ id: pid, name: p.name }))],
    };
    for (const k of GLOBAL_OPTIONS) config.options[k] = { ...DEFAULTS.options, ...c.options }[k];
    for (const k of ['windowProfile', 'obsProfile']) config[k] = profileId(c, config[k]);
    delete config.profiles;
    // La clave para compartir no sale de aquí: con ella cualquiera podría subir partidas con ese código.
    delete config.share;
    return config;
  }
  const languageOf = config => resolveLanguage(config.language);
  // Idiomas de una vista: el de sus textos y el de los nombres del juego ('en' con los nombres originales).
  function viewLanguages(config) {
    const o = config.options, view = o.viewLanguage && o.viewLanguage !== 'panel' ? resolveLanguage(o.viewLanguage) : languageOf(config);
    return { view, names: o.gameNames === 'original' ? 'en' : view };
  }
  const T = (key, vars) => t(languageOf(loadConfig()), key, vars);
  // Mensaje de un error en el idioma actual: los propios llevan una clave; los del sistema se muestran tal cual.
  const describeError = (e, lang) => {
    if (e instanceof UserError) return t(lang, e.key, e.vars);
    if (e instanceof SaveError) return t(lang, e.message);
    return String((e && e.message) || e);
  };

  // Solo se aceptan claves y valores conocidos: el archivo se usa después sin más comprobaciones.
  // Devuelve la configuración de la vista de ese perfil con los cambios; writeConfig() la reparte en el archivo.
  function sanitizeConfig(b, profile) {
    const out = loadConfig(profile), stored = readStored();
    if (Object.prototype.hasOwnProperty.call(LANGUAGES, b.language)) out.language = b.language;
    if (typeof b.obsServer === 'boolean') out.obsServer = b.obsServer;
    for (const k of ['windowProfile', 'obsProfile']) if (typeof b[k] === 'string' && profileId(stored, b[k]) === b[k]) out[k] = b[k];
    if (b.saveId === null || b.saveId === CUSTOM_SAVE || saves().some(s => s.id === b.saveId)) out.saveId = b.saveId;
    if (typeof b.saveFile === 'string' && b.saveFile !== out.saveFile) {
      readSaveFile(b.saveFile);
      out.saveFile = b.saveFile;
    }
    for (const k of Object.keys(DEFAULTS.show)) if (b.show && typeof b.show[k] === 'boolean') out.show[k] = b.show[k];
    const known = (list, ids) => (Array.isArray(list) ? list.filter(id => ids.includes(id)) : null);
    out.goals = known(b.goals, COUNTER_GOALS.map(g => g.id)) || out.goals;
    out.watched = known(b.watched, WATCHED_ACHIEVEMENTS.map(id => 's' + id)) || out.watched;
    out.asBars = known(b.asBars, [...PROGRESS_TOTALS, ...COUNTER_GOALS.map(g => g.id), ...WATCHED_ACHIEVEMENTS.map(id => 's' + id)]) || out.asBars || [];
    sanitizeOptions(b.options, out.options);
    return out;
  }

  // Lee y comprueba un archivo elegido a mano. Lanza un error con el motivo si no sirve.
  function readSaveFile(file) {
    if (!path.isAbsolute(file)) throw new UserError('err.fullPath');
    let stat;
    try { stat = fs.statSync(file); } catch { throw new UserError('err.fileNotFound', { file }); }
    if (!stat.isFile()) throw new UserError('err.notAFile', { file });
    if (stat.size > MAX_SAVE_BYTES) throw new UserError('err.tooBig');
    try {
      return summarize(parseSave(fs.readFileSync(file)), gameData().collection);
    } catch (e) { throw new UserError('err.invalidSave', { name: path.basename(file), reason: describeError(e, languageOf(loadConfig())) }); }
  }

  // ---------- Fuentes ----------
  let data = null;
  const gameData = () => (data = data || loadGameData(resDir));
  // Carpetas de partidas que han estado enlazadas (junction) en lugar de la de Documentos, como la de una instancia
  // aparte: se recuerdan para seguir viendo sus guardados de REPENTOGON cuando la carpeta vuelve a ser la normal.
  let knownProfiles = (readJson(PROFILES_FILE, []) || []).filter(d => typeof d === 'string');
  function rememberProfile() {
    let real;
    try { real = fs.realpathSync.native(gameDir); } catch { return; }
    const plain = process.platform === 'win32' ? path.resolve(gameDir).toLowerCase() : path.resolve(gameDir);
    if (fileKey(real) === plain || knownProfiles.some(d => fileKey(d) === fileKey(real))) return;
    knownProfiles = [...knownProfiles, real];
    try { writeFile(PROFILES_FILE, JSON.stringify(knownProfiles, null, 2)); } catch { /* se recuerda solo en esta sesión */ }
  }
  const saves = () => { rememberProfile(); return listSaves(steamUserdata, gameDir, knownProfiles.filter(d => fs.existsSync(d))); };
  // Objetos y personajes de los mods con que se jugó cada partida (run.mods), uno por lista de mods. La clave va en la
  // dirección de sus iconos, para que no se confundan los de partidas con otros mods.
  const modCatalogs = new Map();
  function modsOf(run) {
    if (!run || !Array.isArray(run.mods) || !run.mods.length) return null;
    const key = crypto.createHash('sha1').update(run.mods.join('|')).digest('hex').slice(0, 12);
    if (!modCatalogs.has(key)) {
      let catalog = null;
      try { catalog = { key, ...loadModCatalog(run.mods, gameData().modBase) }; } catch { /* mods ilegibles: solo nombres */ }
      modCatalogs.set(key, catalog);
    }
    return modCatalogs.get(key);
  }

  // ---------- Tiempo de juego por archivo ----------
  // El juego no lo guarda: se suma desde el contador de frames del log. Cada partida guarda su máximo, así que
  // releer el mismo log no cuenta dos veces, y continuar una partida suma también lo jugado sin el tracker abierto.
  // Una seed jugada dos veces como partida nueva en el mismo archivo cuenta solo la más larga.
  const saved = readJson(PLAYTIME_FILE, null);
  const times = saved && saved.version === PLAYTIME_VERSION && saved.files && typeof saved.files === 'object' ? saved : { version: PLAYTIME_VERSION, files: {} };
  let timesChanged = false;

  // La ranura viene en el log; la cuenta, de la sesión de Steam abierta o, si no, del guardado de esa ranura modificado más tarde.
  // Si el guardado elegido está en la carpeta de partidas del log (REPENTOGON, More Save Slots, un archivo elegido a mano)
  // y su ranura es la del log, la partida es suya.
  function saveIdForSlot(slot) {
    try {
      const sel = selectedSave(loadConfig());
      const dir = fileKey(gameDir) + path.sep;
      if (sel.id.startsWith('rgon:') || sel.id.startsWith(CUSTOM_SAVE + ':')) {
        if (fileKey(sel.file).startsWith(dir) && engineSlot(fileSlot(sel.file)) === +slot) return timeIdOf(sel.id, sel.file) || sel.id;
      }
    } catch { /* sin guardado elegido */ }
    const candidates = saves().filter(s => s.slot === +slot);
    const active = activeSteamAccount();
    const s = candidates.find(x => x.account === active) || candidates.sort((a, b) => b.mtime - a.mtime)[0];
    return s ? s.id : null;
  }
  function recordFrames(run) {
    if (!run.saveId) run.saveId = saveIdForSlot(run.slot);
    if (!run.saveId) return;
    const file = times.files[run.saveId] || (times.files[run.saveId] = { runs: {} });
    const entry = file.runs[run.seed] || (file.runs[run.seed] = { frames: 0 });
    if (run.frames <= entry.frames) return;
    entry.frames = run.frames;
    if (run.character !== null && run.character !== undefined) entry.character = run.character;
    timesChanged = true;
  }
  const secondsOf = saveId => {
    const file = saveId && times.files[saveId];
    return file ? Math.round(Object.values(file.runs).reduce((n, r) => n + r.frames, 0) / GAME_FPS) : 0;
  };
  // Un archivo elegido a mano cuenta como el guardado de Steam o local que sea, si es uno de ellos.
  const timeIdOf = (id, file) => {
    if (!id || !id.startsWith(CUSTOM_SAVE + ':')) return id;
    const key = fileKey(file);
    const same = saves().find(s => fileKey(s.file) === key);
    return same ? same.id : null;
  };

  // Las extensiones solo reciben lo que pasa a partir de ahora, no lo que se relee del log al abrir MultiTracker.
  const extensions = [];
  let logLive = false;
  // Partidas nuevas empezadas por ranura del log desde que se abrió el tracker, para avisar si el archivo no cambia.
  const startsBySlot = {};
  const onLogEvent = (type, d) => {
    if (!logLive) return;
    if (type === 'start' && d.mode !== 'Continue') startsBySlot[d.slot] = (startsBySlot[d.slot] || 0) + 1;
    for (const x of extensions) if (x.onLogEvent) x.onLogEvent(type, d);
  };
  const runLog = new RunLog(path.join(gameDir, 'log.txt'), readJson(RUNS_FILE, {}), id => gameData().actives.has(id) || !!(modsOf(runLog.run) || { actives: new Set() }).actives.has(id), id => gameData().quests.has(id), recordFrames, onLogEvent);
  // Id de Steam de 64 bits de la cuenta abierta: el nombre de quien juega en este PC en las partidas online.
  let localUser;
  runLog.localUser = () => {
    if (localUser === undefined) { const a = activeSteamAccount(); localUser = a ? String(BigInt(a) + 76561197960265728n) : null; }
    return localUser;
  };
  // missing: el juego aún no ha creado log.txt (por ejemplo, antes de abrirlo por primera vez). No es un fallo.
  const logStatus = { ok: false, missing: false, error: null };
  function pollLog() {
    try {
      if (runLog.poll()) writeFile(RUNS_FILE, JSON.stringify(runLog.snapshot()));
      if (timesChanged) { writeFile(PLAYTIME_FILE, JSON.stringify(times)); timesChanged = false; }
      logStatus.ok = true; logStatus.missing = false; logStatus.error = null;
    } catch (e) {
      logStatus.ok = false;
      logStatus.missing = e.code === 'ENOENT';
      logStatus.error = logStatus.missing ? null : String(e.message || e);
    }
  }
  // Se sigue el log aunque no haya ninguna vista abierta, para detectar cuándo el juego lo reinicia.
  setInterval(pollLog, LOG_POLL_MS).unref();
  pollLog();
  logLive = true;

  // Se conserva la última lectura válida: el juego puede estar escribiendo el archivo justo en ese momento.
  const saveCache = { id: null, mtime: 0, progress: null, error: null, startsAt: null };
  // Nunca se cambia de archivo por iniciativa propia: otro guardado mostraría un progreso que no es el elegido.
  function selectedSave({ saveId, saveFile }) {
    if (!saveId) throw new UserError('err.chooseSave');
    if (saveId !== CUSTOM_SAVE) {
      const s = saves().find(x => x.id === saveId);
      if (!s) throw new UserError('err.saveNotFound', { id: saveId });
      return s;
    }
    if (!saveFile) throw new UserError('err.chooseFile');
    try { return { id: `${CUSTOM_SAVE}:${saveFile}`, file: saveFile, mtime: fs.statSync(saveFile).mtimeMs }; } catch {
      throw new UserError('err.fileNotFound', { file: saveFile });
    }
  }

  function readProgress(config, lang) {
    let s;
    try { s = selectedSave(config); } catch (e) {
      if (!(e instanceof UserError)) throw e;
      return { id: null, file: null, progress: null, error: describeError(e, lang) };
    }
    const slot = engineSlot(fileSlot(s.file));
    if (saveCache.id !== s.id || saveCache.mtime !== s.mtime) {
      if (saveCache.id !== s.id) saveCache.progress = null;
      saveCache.id = s.id; saveCache.mtime = s.mtime;
      saveCache.startsAt = startsBySlot[slot] || 0;
      try {
        saveCache.progress = summarize(parseSave(fs.readFileSync(s.file)), gameData().collection);
        saveCache.error = null;
      } catch (e) { saveCache.error = e; }
    }
    const progress = saveCache.progress;
    return { id: s.id, file: s.file, mtime: s.mtime, progress, format: progress && progress.format, warnings: saveWarnings(s, progress, slot).map(w => ({ ...w, text: t(lang, w.key, w.vars) })), error: saveCache.error && describeError(saveCache.error, lang) };
  }

  // Avisos sobre el archivo elegido, como claves de app/i18n.js: versión distinta del catálogo, ranura distinta de la
  // del log (otro archivo que el que se está jugando) y archivo que no cambia aunque se empiecen partidas en su ranura.
  // El juego escribe el archivo al terminar una partida o al salir al menú, no mientras se juega.
  const STALE_STARTS = 3;
  function saveWarnings(s, progress, slot) {
    const out = progress && progress.format ? formatWarnings(progress.format, gameData().achievements.size) : [];
    const r = runLog.run;
    const inThisDir = s.file && fileKey(s.file).startsWith(fileKey(gameDir) + path.sep);
    if (r && slot && inThisDir && +r.slot !== slot) out.push({ key: 'save.warn.slot', vars: { log: r.slot, file: fileSlot(s.file) } });
    const starts = (startsBySlot[slot] || 0) - (saveCache.startsAt || 0);
    if (slot && inThisDir && starts >= STALE_STARTS) out.push({ key: 'save.warn.stale', vars: { runs: starts } });
    return out;
  }

  // ---------- Extensiones (edición avanzada) ----------
  const currentSave = () => { try { return selectedSave(loadConfig()); } catch { return null; } };
  const currentWarnings = () => { try { const c = loadConfig(); return readProgress(c, languageOf(c)).warnings || []; } catch { return []; } };
  for (const create of options.extensions || []) extensions.push(create({ dataDir, gameData, selectedSave: currentSave, currentRun: () => runLog.run, saveWarnings: currentWarnings }));

  // El nombre de un objeto glitcheado son bytes al azar: sin caracteres de control y, si no queda nada, un marcador.
  // El log se lee como latin1, pero el juego escribe esos bytes en UTF-8: se recodifican para verlos como en el log.
  const glitchedName = name => Buffer.from(name || '', 'latin1').toString('utf8').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim() || '???';

  // r: la partida del log o la de otra persona, tal como la sube su MultiTracker (shareRun()).
  function runView(lang, namesLang, r = runLog.run) {
    if (!r) return null;
    const { info, itemName, characterName, transformName, describe, modBase } = gameData();
    // Objetos de mods: solo con los mods de la partida a mano (la propia). De la de otra persona queda el nombre del log.
    const mods = modsOf(r);
    const modded = id => id >= modBase.item && (id < TRINKET_OFFSET || id >= TRINKET_OFFSET + modBase.trinket);
    const items = r.items.filter(i => !(info[i.id] && info[i.id].shown === false)).map(i => {
      const f = r.floors[i.floor];
      const m = modded(i.id) ? { entry: mods && mods.resolve(i.id, i.name) } : null;
      // Objeto con aspecto navideño: conserva el nombre del log y dice de cuál es el resprite.
      const christmas = isChristmasItem(i.id, i.name);
      const name = i.id < 0 ? glitchedName(i.name) : m ? i.name || (m.entry && m.entry.name) || `#${i.id}` : christmas ? i.name : itemName(i.id, namesLang, i.name);
      const icon = christmas ? `icon/christmas/${i.id}.png` : m && m.entry && m.entry.icon ? `icon/mod/${mods.key}/${m.entry.n}.png` : undefined;
      const effect = m ? (m.entry && m.entry.desc) || '' : describe(i.id, lang);
      const desc = christmas ? [t(lang, 'view.resprite', { name: itemName(i.id, namesLang) }), effect].filter(Boolean).join(' · ') : effect;
      return { id: i.id, name, icon, blind: i.blind, removed: i.removed, floor: i.floor, floorLabel: f ? floorLabel(f) : '', desc, owner: i.owner, soul: !!i.soul, granted: !!i.granted, player: i.player || 0 };
    });
    // Personaje de mod: por su número en los mods de la partida o, si no se tienen, por el nombre que dio el log.
    const charName = c => characterName(c) || (mods && mods.players.get(c) && mods.players.get(c).name) || '';
    // Partida online con más de un jugador: quién es cada uno. Las transformaciones son de cada personaje: solo cuentan
    // los objetos de quien juega en este PC.
    const players = r.players && r.players.length > 1
      ? r.players.map((p, index) => ({ index, local: !!p.local, name: p.name || '', character: charName(p.character) })) : null;
    const me = players ? Math.max(0, players.findIndex(p => p.local)) : null;
    const seen = {};
    for (const i of r.items) {
      if (me !== null && (i.player || 0) !== me) continue;
      const it = info[i.id];
      // Lo de Esau (Alma de Jacob y Esaú) y del Keeper de Strawman cuenta para ellos, no para el personaje.
      if (it && !i.soul && !i.helper) for (const k of Object.keys(TRANSFORMS)) if (it[k]) (seen[k] = seen[k] || new Set()).add(i.id);
    }
    const floor = r.floors[r.floors.length - 1];
    return {
      seed: r.seed, slot: r.slot, players, me, seconds: Math.round((r.frames || 0) / GAME_FPS),
      // El nombre que dio el log es seguro; el del catálogo, una deducción por el orden de los mods.
      character: characterName(r.character) || r.charName || charName(r.character),
      floor: floor ? floorLabel(floor) : '',
      items,
      transforms: Object.keys(seen).map(k => ({ id: k, name: transformName(k, namesLang), count: seen[k].size, goal: TRANSFORM_GOAL })),
    };
  }

  // ---------- Ver la partida de otra persona y compartir la propia ----------
  const remote = new Remote({ relayUrl: options.relayUrl || process.env.MULTITRACKER_RELAY || DEFAULT_RELAY });
  // Lo que se comparte de la partida: lo mismo que guarda el log, sin los ids de Steam de una partida online.
  const shareRun = r => r && {
    seed: r.seed, slot: r.slot, mode: r.mode, character: r.character, floors: r.floors, items: r.items,
    players: r.players && r.players.map(({ local, character, name }) => ({ local, character, name })),
    frames: r.frames, rewound: r.rewound, deadForm: r.deadForm, strawman: r.strawman, charName: r.charName,
  };
  const storedShare = () => { const s = readStored().share; return s && typeof s === 'object' ? s : {}; };
  const activeShare = () => { const s = storedShare(); return s.enabled && isCode(s.code || '') && s.key ? s : null; };
  function saveShare(share) {
    writeFile(CONFIG_FILE, JSON.stringify({ ...readStored(), share }, null, 2));
  }
  // start: empieza a compartir (con el código de antes, si lo hay); stop: deja de hacerlo; renew: código nuevo, y el
  // anterior deja de funcionar.
  async function shareAction(b) {
    const old = storedShare();
    if (b.action === 'stop') { saveShare({ ...old, enabled: false }); return shareInfo(); }
    if (b.action !== 'start' && b.action !== 'renew') throw new UserError('err.badAction');
    if (!remote.available) throw new UserError('err.shareUnavailable');
    let share = old;
    if (b.action === 'renew' || !isCode(old.code || '') || !old.key) {
      if (b.action === 'renew') remote.deleteShare(old);
      try { share = await remote.createShare(); } catch { throw new UserError('err.shareFailed'); }
    }
    saveShare({ code: share.code, key: share.key, enabled: true });
    publishTick();
    return shareInfo();
  }
  function shareInfo() {
    const s = storedShare();
    return { available: remote.available, enabled: !!activeShare(), code: isCode(s.code || '') ? s.code : '', ...remote.shareStatus() };
  }
  // Cada segundo se ofrece la partida; remote decide cuándo subirla. Los objetos, pisos y jugadores van enseguida.
  function publishTick() {
    const share = activeShare();
    if (!share) { remote.offer(null); return; }
    const config = loadConfig(), save = readProgress(config, languageOf(config)), r = runLog.run;
    const timeId = timeIdOf(save.id, save.file);
    const payload = { format: 1, run: shareRun(r), progress: save.progress, playtime: timeId ? secondsOf(timeId) : null };
    const fastKey = r ? JSON.stringify([r.seed, r.character, r.floors, r.items, r.players]) : '';
    remote.offer(share, payload, fastKey);
  }
  setInterval(() => { try { publishTick(); } catch { /* se reintenta en el siguiente */ } }, 1000).unref();

  // ---------- Vista de carrera ----------
  // Hasta RACE_SLOTS partidas de otras personas en una sola vista (app/race.html), cada una en su franja con el aspecto
  // de un perfil. Común a todo el programa: es una sola vista.
  function raceConfig(stored = readStored()) {
    const r = stored.race && typeof stored.race === 'object' ? stored.race : {};
    const slots = Array.from({ length: RACE_SLOTS }, (_, i) => {
      const s = (Array.isArray(r.slots) && r.slots[i]) || {};
      const code = normalizeCode(s.code);
      return { code: isCode(code) ? code : '', name: cleanName(s.name) };
    });
    return {
      slots, layout: RACE_LAYOUTS.includes(r.layout) ? r.layout : RACE_LAYOUTS[0],
      delay: Number.isFinite(r.delay) ? Math.min(LIMITS.watchDelay[1], Math.max(LIMITS.watchDelay[0], Math.round(r.delay))) : DEFAULTS.options.watchDelay,
      profile: profileId(stored, r.profile),
    };
  }
  function saveRace(b) {
    const stored = readStored();
    const race = raceConfig({ ...stored, race: b });
    writeFile(CONFIG_FILE, JSON.stringify({ ...stored, race }, null, 2));
    return race;
  }

  // race: franja de la vista de carrera (1 a RACE_SLOTS), con el aspecto del perfil de la carrera.
  function state(profile, race = 0) {
    let config = loadConfig(profile), runner = null;
    if (race) {
      const rc = raceConfig(), slot = rc.slots[race - 1] || { code: '', name: '' };
      config = loadConfig(rc.profile);
      config.options = { ...config.options, watchCode: slot.code, watchDelay: rc.delay };
      runner = slot.name || slot.code;
    }
    const lang = languageOf(config);
    const langs = viewLanguages(config);
    const watch = config.options.watchCode;
    if (watch || race) {
      // Esta vista muestra la partida de otra persona: su partida, su progreso y su tiempo, con el retraso elegido.
      // Una franja de carrera sin código no muestra nada (nunca la partida propia).
      const seen = watch ? remote.view(watch, config.options.watchDelay) : { status: 'empty', data: null, at: null };
      const d = seen.data || {};
      return {
        runner,
        lang, viewLang: langs.view, namesLang: langs.names, desktop: !!options.desktop, version: options.version || null, edition: options.edition || null,
        update: options.update ? options.update.status() : null, obs: options.obsStatus ? options.obsStatus() : null,
        config, run: d.run ? runView(langs.view, langs.names, d.run) : null, progress: d.progress || null,
        playtime: Number.isFinite(d.playtime) ? d.playtime : null, share: shareInfo(),
        sources: { log: logStatus, save: { id: null, file: null, mtime: null, error: null }, remote: { code: watch, status: seen.status, at: seen.at } },
      };
    }
    const save = readProgress(config, lang);
    return {
      // lang: el del panel; viewLang y namesLang: los de la vista de este perfil.
      lang, viewLang: langs.view, namesLang: langs.names, share: shareInfo(), desktop: !!options.desktop, version: options.version || null, edition: options.edition || null, update: options.update ? options.update.status() : null, obs: options.obsStatus ? options.obsStatus() : null,
      config, run: runView(langs.view, langs.names), progress: save.progress,
      // Segundos jugados en el archivo elegido desde que se registra; null si no es un guardado conocido.
      playtime: timeIdOf(save.id, save.file) ? secondsOf(timeIdOf(save.id, save.file)) : null,
      sources: { log: logStatus, save: { id: save.id, file: save.file, mtime: save.mtime, format: save.format, warnings: save.warnings, error: save.error } },
    };
  }

  function choices() {
    const lang = languageOf(loadConfig());
    const { collection, achievementName } = gameData();
    return {
      languages: LANGUAGES,
      saves: saves().map(s => {
        let p = null;
        try { p = summarize(parseSave(fs.readFileSync(s.file)), collection); } catch { /* se muestra sin datos */ }
        return { id: s.id, account: s.account, slot: s.slot, dir: s.dir, engineSlot: s.engineSlot, mtime: s.mtime, achievements: p && p.achievements, deadGod: !!(p && p.deadGod), playtime: secondsOf(s.id) };
      }),
      goals: COUNTER_GOALS.map(g => ({ id: g.id, name: t(lang, 'goal.' + g.id), goal: g.goal })),
      watched: WATCHED_ACHIEVEMENTS.map(id => ({ id: 's' + id, name: achievementName(id, lang) })),
      appearance: APPEARANCE,
      // Para el botón «Restablecer» de cada sección del panel.
      defaults: { show: DEFAULTS.show, goals: DEFAULTS.goals, watched: DEFAULTS.watched, options: DEFAULTS.options },
    };
  }

  // Nombres de contadores y logros vigilados en los idiomas de la vista de un perfil.
  function viewNames(profile) {
    const { view, names } = viewLanguages(loadConfig(profile));
    const { achievementName } = gameData();
    return {
      goals: COUNTER_GOALS.map(g => ({ id: g.id, name: t(view, 'goal.' + g.id) })),
      watched: WATCHED_ACHIEVEMENTS.map(id => ({ id: 's' + id, name: achievementName(id, names) })),
    };
  }

  // Reparte la configuración de una vista en el archivo: lo común arriba y los ajustes en su perfil.
  // Devuelve la configuración de esa vista ya guardada.
  function writeConfig(view) {
    const stored = readStored(), id = profileId(stored, view.profile);
    const full = { ...stored };
    for (const k of GLOBAL_KEYS) full[k] = view[k];
    const own = { show: view.show, goals: view.goals, watched: view.watched, asBars: view.asBars || [], options: { ...view.options } };
    if (id === MAIN) Object.assign(full, own);
    else {
      full.options = { ...DEFAULTS.options, ...stored.options };
      for (const k of GLOBAL_OPTIONS) { full.options[k] = own.options[k]; delete own.options[k]; }
      full.profiles = { ...profilesOf(stored), [id]: { ...profilesOf(stored)[id], ...own } };
    }
    return persist(full, id);
  }

  function persist(full, profile) {
    writeFile(CONFIG_FILE, JSON.stringify(full, null, 2));
    if (options.onConfig) options.onConfig(loadConfig());
    return loadConfig(profile);
  }

  // ---------- Perfiles ----------
  // create: copia los ajustes del perfil from; rename y delete. La configuración principal no se renombra ni se borra.
  function profileAction(b) {
    const stored = readStored(), profiles = { ...profilesOf(stored) };
    const name = cleanName(b.name);
    if (b.action === 'create') {
      if (!name) throw new UserError('err.profileName');
      if (Object.keys(profiles).length >= MAX_PROFILES) throw new UserError('err.tooManyProfiles', { max: MAX_PROFILES });
      const from = loadConfig(b.from), id = newId('p'), opts = { ...from.options };
      for (const k of GLOBAL_OPTIONS) delete opts[k];
      profiles[id] = { name, show: from.show, goals: from.goals, watched: from.watched, asBars: from.asBars, options: opts };
      return persist({ ...stored, profiles }, id);
    }
    if (!PROFILE_ID.test(b.id || '') || !Object.hasOwn(profiles, b.id)) throw new UserError('err.profileMissing');
    if (b.action === 'rename') {
      if (!name) throw new UserError('err.profileName');
      profiles[b.id] = { ...profiles[b.id], name };
      return persist({ ...stored, profiles }, b.id);
    }
    if (b.action === 'delete') {
      delete profiles[b.id];
      const full = { ...stored, profiles };
      for (const k of ['windowProfile', 'obsProfile']) if (full[k] === b.id) full[k] = MAIN;
      return persist(full, MAIN);
    }
    throw new UserError('err.badAction');
  }

  // ---------- Perfil recomendado ----------
  // La configuración que recomienda el autor (data/recommended-profile.json). Se añade una sola vez a la lista de
  // perfiles sin tocar nada de lo guardado; si se borra, no vuelve. En una instalación nueva es también la configuración
  // principal, la que abre el panel.
  function addRecommended() {
    const stored = readStored();
    if (stored.recommendedAdded) return;
    let preset;
    try { preset = JSON.parse(readAsset('data/recommended-profile.json').toString('utf8')); } catch { return; }
    const profiles = { ...profilesOf(stored) };
    const fresh = !stored.options && !stored.show && !Object.keys(profiles).length;
    const full = { ...stored, recommendedAdded: true };
    if (Object.keys(profiles).length < MAX_PROFILES) {
      const id = newId('p'), opts = sanitizeOptions(preset.options, {}), show = { ...DEFAULTS.show };
      for (const k of GLOBAL_OPTIONS) delete opts[k];
      for (const k of Object.keys(show)) if (preset.show && typeof preset.show[k] === 'boolean') show[k] = preset.show[k];
      profiles[id] = { name: t(languageOf(stored), 'profile.recommended'), show, goals: [], watched: [], options: opts };
      full.profiles = profiles;
      if (fresh) Object.assign(full, { show: { ...show }, options: { ...opts } });
    }
    writeFile(CONFIG_FILE, JSON.stringify(full, null, 2));
  }
  addRecommended();

  // ---------- Temas del usuario ----------
  // save: guarda la apariencia recibida con un nombre; rename y delete. Devuelve la lista de temas.
  function themeAction(b) {
    const stored = readStored(), themes = Array.isArray(stored.themes) ? [...stored.themes] : [];
    const name = cleanName(b.name);
    if (b.action === 'save') {
      if (!name) throw new UserError('err.themeName');
      if (themes.length >= MAX_THEMES) throw new UserError('err.tooManyThemes', { max: MAX_THEMES });
      themes.push({ id: newId('t'), name, options: themeOptions(b.options) });
    } else {
      const i = THEME_ID.test(b.id || '') ? themes.findIndex(x => x.id === b.id) : -1;
      if (i < 0) throw new UserError('err.themeMissing');
      if (b.action === 'rename') {
        if (!name) throw new UserError('err.themeName');
        themes[i] = { ...themes[i], name };
      } else if (b.action === 'delete') themes.splice(i, 1);
      else throw new UserError('err.badAction');
    }
    writeFile(CONFIG_FILE, JSON.stringify({ ...stored, themes }, null, 2));
    return { themes };
  }

  // ---------- Imagen de fondo ----------
  // Se guarda una copia en userdata/ como background.<extensión>: así no depende de dónde estuviera la original.
  const bgFile = ext => path.join(dataDir, 'background.' + ext);
  function setBackground(b, profile) {
    let buf = null, ext = '';
    if (!b.remove) {
      // Se comprueba antes de tocar nada: una imagen que no sirve no borra la que ya había.
      const m = /^data:[\w/+.-]*;base64,([A-Za-z0-9+/=]+)$/.exec(typeof b.data === 'string' ? b.data : '');
      buf = m ? Buffer.from(m[1], 'base64') : null;
      ext = (buf && buf.length <= BG_IMAGE_MAX_BYTES && Object.keys(BG_IMAGE_TYPES).find(k => BG_IMAGE_TYPES[k].test(buf))) || '';
      if (!ext) throw new UserError('err.bgImage');
    }
    for (const other of Object.keys(BG_IMAGE_TYPES)) if (other !== ext) fs.rmSync(bgFile(other), { force: true });
    if (ext) writeFile(bgFile(ext), buf);
    const cfg = loadConfig(profile);
    cfg.options.bgImage = ext ? `${ext}:${Date.now()}` : '';
    return writeConfig(cfg);
  }
  function background() {
    const ext = loadConfig().options.bgImage.split(':')[0];
    if (!BG_IMAGE_TYPES[ext]) return json(404, { error: 'No background' });
    try { return { status: 200, type: BG_IMAGE_TYPES[ext].mime, body: fs.readFileSync(bgFile(ext)) }; } catch { return json(404, { error: 'No background' }); }
  }

  // La ventana del tracker guarda aquí su tamaño cuando el usuario la estira. No avisa a onConfig: ya tiene ese tamaño.
  function setViewSize(width, height) {
    const stored = readStored(), now = { ...DEFAULTS.options, ...stored.options };
    const [w, h] = [[width, LIMITS.viewWidth], [height, LIMITS.viewHeight]].map(([v, [min, max]]) => Math.min(max, Math.max(min, Math.round(v))));
    if (now.viewWidth === w && now.viewHeight === h) return;
    writeFile(CONFIG_FILE, JSON.stringify({ ...stored, options: { ...stored.options, viewWidth: w, viewHeight: h } }, null, 2));
  }

  const json = (status, body) => ({ status, type: MIME['.json'], body: JSON.stringify(body) });
  const file = (buf, rel) => (buf ? { status: 200, type: MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream', body: buf } : json(404, { error: 'Not found' }));

  // cache: la vista puede reutilizar la imagen. Un icono que falta no se marca, por si aparece después.
  // Los objetos glitcheados no tienen icono propio: el juego los dibuja con trozos de otros y el log no dice cuáles.
  // Todos usan el «?» del juego; el overlay le da un color distinto por id.
  function itemIcon(id) {
    return id >= 0 ? gameData().icons.get(id) : path.join('gfx', 'items', 'collectibles', 'questionmark.png');
  }

  function icon(rel) {
    const f = rel && safeJoin(resDir, rel);
    if (!f) return json(404, { error: 'No icon' });
    try { return { ...file(fs.readFileSync(f), f), cache: true }; } catch { return json(404, { error: 'No icon' }); }
  }

  // Icono de un objeto de mod: está en la carpeta del mod, no en los recursos del juego. Solo se sirve lo que figura
  // en un catálogo ya cargado, y solo imágenes .png.
  function modIcon(key, n) {
    const entry = modCatalogs.get(key) && modCatalogs.get(key).list[n];
    const f = entry && entry.icon;
    if (!f || path.extname(f).toLowerCase() !== '.png') return json(404, { error: 'No icon' });
    try { return { ...file(fs.readFileSync(f), f), cache: true }; } catch { return json(404, { error: 'No icon' }); }
  }

  // Responde a una petición sin depender de cómo llega: servidor HTTP, Isaac Suite o la ventana de escritorio.
  // readJsonBody() devuelve el cuerpo ya interpretado. Devuelve { status, type, body }.
  // query: los parámetros de la dirección (URLSearchParams); profile elige el perfil de la vista.
  const POST_ACTIONS = {
    '/api/config': (body, profile) => writeConfig(sanitizeConfig(body, profile)),
    '/api/background': (body, profile) => setBackground(body, profile),
    '/api/profiles': body => profileAction(body),
    '/api/themes': body => themeAction(body),
    '/api/share': body => shareAction(body),
    '/api/race': body => saveRace(body),
  };
  async function respond({ method, pathname, contentType, readJsonBody, query = new URLSearchParams() }) {
    // Una franja de la vista de carrera usa el perfil elegido para la carrera.
    const race = Math.min(RACE_SLOTS, Math.max(0, Math.floor(+query.get('race') || 0)));
    const profile = race ? raceConfig().profile : query.get('profile');
    if (method === 'GET' && pathname === '/api/state') return json(200, state(profile, race));
    if (method === 'GET' && pathname === '/api/race') return json(200, raceConfig());
    if (method === 'GET' && pathname === '/api/choices') return json(200, choices());
    if (method === 'GET' && pathname === '/api/names') return json(200, viewNames(profile));
    if (method === 'GET' && pathname === '/api/fonts') return json(200, { fonts: await listFonts() });
    // Exigir JSON impide que una página web cualquiera lance estas acciones contra el servidor local.
    if (method === 'POST' && !String(contentType).startsWith('application/json')) return json(415, { error: 'Expected JSON' });
    for (const x of extensions) {
      const r = x.respond && await x.respond({ method, pathname, readJsonBody, lang: languageOf(loadConfig()) });
      if (r) return r;
    }
    if (method === 'POST' && Object.hasOwn(POST_ACTIONS, pathname)) {
      try {
        const body = await readJsonBody();
        return json(200, await POST_ACTIONS[pathname](body && typeof body === 'object' ? body : {}, profile));
      } catch (e) {
        if (e instanceof UserError) return json(400, { error: T(e.key, e.vars) });
        throw e;
      }
    }
    if (method === 'GET' && pathname === '/background') return background();
    if (method === 'POST' && pathname === '/api/update' && options.update) {
      const body = await readJsonBody();
      return json(200, options.update.action(body && ['check', 'download', 'install'].includes(body.action) ? body.action : null));
    }
    if (method === 'POST' && pathname === '/api/pick-save') {
      return json(200, { path: await choosePath(steamUserdata, { title: T('picker.title'), filter: T('picker.filter'), all: T('picker.all') }) });
    }
    let m;
    if (method === 'GET' && (m = /^\/icon\/item\/(-?\d+)\.png$/.exec(pathname))) return icon(itemIcon(+m[1]));
    if (method === 'GET' && (m = /^\/icon\/christmas\/(\d+)\.png$/.exec(pathname))) {
      const own = icon(christmasIcon(+m[1]));
      return own.status === 200 ? own : icon(itemIcon(+m[1]));
    }
    if (method === 'GET' && (m = /^\/icon\/mod\/([0-9a-f]{12})\/(\d+)\.png$/.exec(pathname))) return modIcon(m[1], +m[2]);
    if (method === 'GET' && (m = /^\/icon\/owner\/(\w+)\/(head|hair)\.png$/.exec(pathname)) && Object.hasOwn(OWNER_SPRITES, m[1]) && OWNER_SPRITES[m[1]][m[2]]) {
      return icon(path.join(COSTUMES, OWNER_SPRITES[m[1]][m[2]]));
    }
    if (method === 'GET' && (m = /^\/icon\/achievement\/(\d+)\.jpg$/.exec(pathname))) {
      const img = await achievementIcons.get(+m[1]);
      return img ? { status: 200, type: 'image/jpeg', body: img, cache: true } : json(404, { error: 'No icon' });
    }
    if (method === 'GET') {
      const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (!safeJoin(path.resolve('/', APP_ASSETS), rel)) return json(400, { error: 'Invalid path' });
      return file(readAsset(path.posix.join(APP_ASSETS, rel)), rel);
    }
    return json(405, { error: 'Method not allowed' });
  }

  // Adaptador para un servidor http de Node (server.js e Isaac Suite).
  async function handle(req, res, url, pathname) {
    const r = await respond({ method: req.method, pathname, contentType: req.headers['content-type'], readJsonBody: () => readBody(req), query: url.searchParams });
    send(res, r.status, r.body, r.type, r.cache);
  }

  return { respond, handle, config: loadConfig, setViewSize, language: () => languageOf(loadConfig()), T };
}

module.exports = { createTracker };
