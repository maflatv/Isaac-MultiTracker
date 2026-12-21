// Splits automáticos de la edición avanzada con el cronómetro propio (lib/timer.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSplitter } = require('../lib/splitter.js');
const { createTimer } = require('../lib/timer.js');
const { buildSave } = require('./build-save.js');

// Un splitter con su carpeta de datos, un guardado propio y un reloj que se mueve a mano (clock.t, en ms).
// writeSave(set) cambia el guardado como lo haría el juego; tick() hace una vuelta del bucle.
// opts.file: ruta del guardado dentro de la carpeta; opts.id: su id; opts.save: opciones de buildSave. stored puede ser
// una función que recibe la ruta del guardado. sel es el guardado elegido y se puede cambiar durante la prueba.
async function setup(settings, stored, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-splitter-'));
  const saveFile = path.join(dir, opts.file || 'rep+persistentgamedata1.dat');
  fs.mkdirSync(path.dirname(saveFile), { recursive: true });
  if (typeof stored === 'function') stored = stored(saveFile);
  let version = 0;
  const writeSave = set => {
    fs.writeFileSync(saveFile, buildSave({ ...opts.save, set }));
    // La fecha cambia en cada escritura aunque sea en el mismo milisegundo.
    const t = new Date(Date.now() + ++version * 1000);
    fs.utimesSync(saveFile, t, t);
  };
  writeSave({});
  if (stored) fs.writeFileSync(path.join(dir, 'livesplit.json'), JSON.stringify(stored));
  const clock = { t: 1e6 };
  const timer = createTimer({ file: path.join(dir, 'timer.json'), now: () => clock.t });
  const run = { slot: 1, frames: 0, floors: [] };
  const gameData = () => ({ collection: [1], achievements: new Map(), achievementName: id => `#${id}` });
  // syncs: veces que el splitter pidió volver a registrar los atajos (lo que hace desktop/main.js).
  const hotkeySyncs = { n: 0 };
  const sel = { id: opts.id || '123/1', file: saveFile };
  const splitter = createSplitter({ dataDir: dir, timer, gameData, selectedSave: () => ({ ...sel }), currentRun: () => run, now: () => clock.t, onHotkeys: () => hotkeySyncs.n++ });
  const api = async body => JSON.parse((await splitter.respond({ method: 'POST', pathname: '/api/livesplit', readJsonBody: async () => body })).body);
  const get = async p => JSON.parse((await splitter.respond({ method: 'GET', pathname: p })).body);
  await api({ action: 'settings', settings: { enabled: true, ...settings } });
  const done = () => { splitter.stop(); fs.rmSync(dir, { recursive: true, force: true }); };
  // Como en el juego: tras la seed (start) se carga la primera sala (enter). info.loading: aún sin sala.
  const ev = (type, info) => {
    splitter.onLogEvent(type, info);
    if (type === 'start' && !info.loading) splitter.onLogEvent('enter', info);
  };
  const tick = () => splitter.tick();
  // Tiempos de los splits hechos (null = saltado).
  const times = () => timer.splits.map(s => s.time);
  return { timer, splitter, api, get, ev, tick, writeSave, run, dir, clock, times, done, hotkeySyncs, sel, saveFile };
}

const ROUTE = {
  name: 'Prueba', game: 'Isaac', category: 'DeadGod%',
  segments: [
    { name: '1. Pitch Black', conds: [{ t: 'challenge', id: 1 }], sure: true },
    { name: 'Isaac - Lamb', conds: [{ t: 'mark', row: 0, col: 5, min: 1 }], sure: true },
    { name: 'DEAD GOD', conds: [{ t: 'ach', id: 637 }], sure: true },
  ],
};

test('mi ruta: empieza con la primera partida y hace cada split al conseguirlo', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.phase, 'Running');
    t.clock.t += 60000;
    t.writeSave({ challenges: { 1: 1 } });
    t.tick();
    assert.strictEqual(t.timer.index(), 1);
    t.clock.t += 30000;
    t.writeSave({ challenges: { 1: 1 }, counters: { 97: 1 } });
    t.tick();
    assert.strictEqual(t.timer.index(), 2);
    t.writeSave({ challenges: { 1: 1 }, counters: { 97: 1 }, achievements: { 637: 1 } });
    t.tick();
    assert.strictEqual(t.timer.phase, 'Ended');
    assert.deepStrictEqual(t.times(), [60, 90, 90]);
    const view = await t.get('/api/timer');
    assert.strictEqual(view.pb, 90, 'el primer intento terminado es el PB');
    assert.deepStrictEqual(view.rows.map(r => r.name), ROUTE.segments.map(s => s.name));
  } finally { t.done(); }
});

test('un guardado leído a medio escribir (sin logros un momento) no borra la run de Dead God', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    const ach = {};
    for (let i = 1; i <= 20; i++) ach[i] = 1;
    t.writeSave({ achievements: ach });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    t.clock.t += 60000;
    t.tick();
    // El juego guarda al morir: una lectura sale vacía y la siguiente ya está bien.
    t.writeSave({});
    t.clock.t += 500;
    t.tick();
    assert.strictEqual(t.timer.phase, 'Running', 'una lectura vacía no reinicia');
    t.writeSave({ achievements: ach });
    t.clock.t += 500;
    t.tick();
    assert.strictEqual(t.timer.phase, 'Running');
    assert.ok(t.timer.time() >= 61, 'el tiempo sigue');
    // Un archivo vaciado de verdad sí reinicia, cuando la bajada dura.
    t.writeSave({});
    t.tick();
    t.clock.t += 16000;
    t.tick();
    assert.strictEqual(t.timer.phase, 'NotRunning', 'un archivo vaciado de verdad reinicia');
  } finally { t.done(); }
});

test('una partida de otra ranura no empieza la run del guardado elegido', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 2, seed: 'AAAA BBBB', run: { slot: 2 } });
    assert.strictEqual(t.timer.phase, 'NotRunning');
  } finally { t.done(); }
});

test('al retomar otro día: sigue con el tiempo guardado y salta lo ya conseguido', async () => {
  const t = await setup({ mode: 'route' }, { session: { saveId: '123/1', base: 3600, achCount: 0, finished: false } });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.writeSave({ challenges: { 1: 1 } });
    t.ev('start', { mode: 'Continue', slot: 1, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.time(), 3600);
    t.tick();
    assert.deepStrictEqual(t.times(), [null], 'lo de sesiones anteriores no se cierra con tiempo');
    // Lo conseguido a partir de ahora sí es un split.
    t.clock.t += 5000;
    t.writeSave({ challenges: { 1: 1 }, counters: { 97: 1 } });
    t.tick();
    assert.deepStrictEqual(t.times(), [null, 3605]);
  } finally { t.done(); }
});

test('un segmento conseguido antes de llegar a él (fuera de orden) se salta sin tiempo', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    // Primero se consigue el segundo segmento y después el primero.
    t.writeSave({ counters: { 97: 1 } });
    t.tick();
    assert.strictEqual(t.timer.index(), 0);
    t.clock.t += 10000;
    t.writeSave({ challenges: { 1: 1 }, counters: { 97: 1 } });
    t.tick();
    t.tick(); // el segmento ya conseguido se salta en la vuelta siguiente
    assert.deepStrictEqual(t.times(), [10, null]);
  } finally { t.done(); }
});

test('el tiempo de la run de Dead God se guarda para la próxima sesión', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    t.clock.t += 7384500;
    t.ev('shutdown', {});
    const stored = JSON.parse(fs.readFileSync(path.join(t.dir, 'livesplit.json'), 'utf8'));
    assert.strictEqual(stored.session.base, 7384.5);
  } finally { t.done(); }
});

test('pausa al cerrar el juego y sigue al volver a abrirlo', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    t.clock.t += 1000;
    t.ev('shutdown', {});
    assert.strictEqual(t.timer.phase, 'Paused');
    t.clock.t += 60000;
    t.ev('boot', {});
    assert.strictEqual(t.timer.phase, 'Paused', 'abrir el juego (menú) no reanuda');
    t.ev('start', { mode: 'Continue', slot: 1, seed: 'AAAA BBBB', run: t.run, loading: true });
    t.clock.t += 5000;
    assert.strictEqual(t.timer.phase, 'Paused', 'mientras carga la partida tampoco');
    t.ev('enter', { mode: 'Continue', slot: 1, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.phase, 'Running');
    assert.strictEqual(t.timer.time(), 1, 'el tiempo con el juego cerrado, en el menú o cargando no cuenta');
  } finally { t.done(); }
});

test('por partida: split al ganar o al empezar otra tras morir; continuar no cuenta', async () => {
  const t = await setup({ mode: 'runs', runCount: 5 });
  try {
    const run = { slot: 1 };
    t.ev('start', { mode: 'New', slot: 1, seed: 'S1', run });
    t.ev('win', { run, cutscene: 17 });
    assert.strictEqual(t.timer.index(), 1);
    t.ev('start', { mode: 'New', slot: 1, seed: 'S2', run });
    assert.strictEqual(t.timer.index(), 1, 'la anterior ya tuvo su split');
    t.ev('menu', { run });
    t.ev('start', { mode: 'Continue', slot: 1, seed: 'S2', run });
    assert.strictEqual(t.timer.index(), 1, 'continuar la misma partida no la cierra');
    t.ev('start', { mode: 'New', slot: 1, seed: 'S3', run });
    assert.strictEqual(t.timer.index(), 2, 'la partida S2 terminó sin final (muerte)');
  } finally { t.done(); }
});

test('por piso y por capítulo: un split por piso, el último al ganar; otra partida reinicia', async () => {
  const t = await setup({ mode: 'floors' });
  try {
    const run = { slot: 1, floors: [] };
    const floor = stage => { run.floors.push({ stage, type: 0 }); t.ev('floor', { run, floor: run.floors[run.floors.length - 1] }); };
    t.ev('start', { mode: 'New', slot: 3, seed: 'X', run });
    assert.strictEqual(t.timer.phase, 'Running');
    floor(1);
    assert.strictEqual(t.timer.index(), 0, 'el primer piso no es un split');
    floor(2); floor(3);
    assert.strictEqual(t.timer.index(), 2);
    await t.api({ action: 'settings', settings: { mode: 'chapters' } });
    t.ev('start', { mode: 'New', slot: 3, seed: 'Y', run: { slot: 3, floors: [] } });
    const run2 = { slot: 3, floors: [] };
    const floor2 = stage => { run2.floors.push({ stage, type: 0 }); t.ev('floor', { run: run2, floor: run2.floors[run2.floors.length - 1] }); };
    floor2(1); floor2(2);
    assert.strictEqual(t.timer.index(), 0, 'mismo capítulo');
    floor2(3);
    assert.strictEqual(t.timer.index(), 1);
    // Greed: cada piso es su propio capítulo, aunque sus números 1-2 serían «el mismo» en una partida normal.
    const run3 = { slot: 3, floors: [] };
    t.ev('start', { mode: 'New', slot: 3, seed: 'G', run: run3 });
    const floor3 = stage => { run3.floors.push({ stage, type: 0, greed: true }); t.ev('floor', { run: run3, floor: run3.floors[run3.floors.length - 1] }); };
    floor3(1); floor3(2); floor3(3);
    assert.strictEqual(t.timer.index(), 2, 'en Greed cada piso corta');
    t.ev('start', { mode: 'New', slot: 3, seed: 'Y2', run: { slot: 3, floors: [] } });
    t.ev('win', { run: run2, cutscene: 17 });
    assert.strictEqual(t.timer.phase, 'Ended');
    // Otra partida: reinicia y vuelve a empezar.
    t.ev('start', { mode: 'New', slot: 3, seed: 'Z', run: { slot: 3, floors: [] } });
    assert.strictEqual(t.timer.phase, 'Running');
    assert.strictEqual(t.timer.index(), 0);
  } finally { t.done(); }
});

test('botones del cronómetro: split, deshacer, pausa y reinicio', async () => {
  const t = await setup({ mode: 'route', enabled: false });
  try {
    await t.api({ action: 'route', route: ROUTE });
    await t.api({ action: 'timer', op: 'start' });
    t.clock.t += 2000;
    await t.api({ action: 'timer', op: 'split' });
    assert.deepStrictEqual(t.times(), [2]);
    await t.api({ action: 'timer', op: 'undo' });
    assert.strictEqual(t.timer.index(), 0);
    await t.api({ action: 'timer', op: 'pause' });
    assert.strictEqual(t.timer.phase, 'Paused');
    await t.api({ action: 'timer', op: 'resume' });
    const s = await t.api({ action: 'timer', op: 'reset' });
    assert.strictEqual(s.timer.phase, 'NotRunning');
  } finally { t.done(); }
});

test('atajos: apagados por defecto, en el teclado numérico, y se guardan con los ajustes', async () => {
  const t = await setup({ mode: 'route' });
  try {
    let s = await t.api({ action: 'settings', settings: {} });
    assert.strictEqual(s.settings.hotkeysOn, false);
    assert.deepStrictEqual(s.settings.hotkeys, { start: 'num0', split: 'num1', skip: 'num2', undo: 'num8', pause: 'num5', reset: 'num3', scrollUp: 'num7', scrollDown: 'num9' });
    assert.strictEqual(s.hotkeys.available, true);
    assert.strictEqual(t.splitter.hotkeys.bindings().active, false);
    const before = t.hotkeySyncs.n;
    s = await t.api({ action: 'settings', settings: { hotkeysOn: true, hotkeys: { split: 'Ctrl+Shift+F5', skip: '', undo: 'rm -rf', nope: 'A' } } });
    assert.strictEqual(t.hotkeySyncs.n, before + 1, 'avisa para volver a registrarlos');
    assert.strictEqual(s.settings.hotkeys.split, 'Ctrl+Shift+F5');
    assert.strictEqual(s.settings.hotkeys.skip, '', 'una tecla se puede quitar');
    assert.strictEqual(s.settings.hotkeys.undo, 'num8', 'una tecla que no vale no cambia nada');
    assert.ok(!('nope' in s.settings.hotkeys));
    await t.api({ action: 'settings', settings: { rows: 12 } });
    assert.strictEqual(t.hotkeySyncs.n, before + 1, 'otros ajustes no tocan los atajos');
    const stored = JSON.parse(fs.readFileSync(path.join(t.dir, 'livesplit.json'), 'utf8'));
    assert.strictEqual(stored.settings.hotkeysOn, true);
    assert.strictEqual(stored.settings.hotkeys.split, 'Ctrl+Shift+F5');
    const b = t.splitter.hotkeys.bindings();
    assert.strictEqual(b.active, true);
    assert.deepStrictEqual(b.list.map(x => x.action), ['start', 'split', 'undo', 'pause', 'reset', 'scrollUp', 'scrollDown'], 'sin las acciones sin tecla');
  } finally { t.done(); }
});

test('atajos: misma tecla en dos acciones, solo se registra la primera; capturar una tecla los suelta', async () => {
  const t = await setup({ mode: 'route', hotkeysOn: true, hotkeys: { skip: 'num1' } });
  try {
    assert.deepStrictEqual(t.splitter.hotkeys.bindings().list.filter(x => x.key === 'num1').map(x => x.action), ['split']);
    let s = await t.api({ action: 'hotkeyCapture', on: true });
    assert.strictEqual(s.hotkeys.capturing, true);
    assert.strictEqual(t.splitter.hotkeys.bindings().active, false);
    assert.strictEqual(t.splitter.hotkeys.press('start'), false, 'mientras captura no hacen nada');
    s = await t.api({ action: 'hotkeyCapture', on: false });
    assert.strictEqual(t.splitter.hotkeys.bindings().active, true);
    t.splitter.hotkeys.setFailed(['pause', 'nada']);
    s = await t.api({ action: 'settings', settings: {} });
    assert.deepStrictEqual(s.hotkeys.failed, ['pause']);
  } finally { t.done(); }
});

test('atajos: las mismas órdenes que los botones; pausa sigue; Partir repetido en <300 ms se ignora; Reiniciar dos veces', async () => {
  const t = await setup({ mode: 'route', enabled: false });
  try {
    await t.api({ action: 'route', route: ROUTE });
    const press = a => t.splitter.hotkeys.press(a);
    assert.strictEqual(press('start'), false, 'apagados no hacen nada');
    assert.strictEqual(t.timer.phase, 'NotRunning');
    await t.api({ action: 'settings', settings: { hotkeysOn: true } });
    press('start');
    assert.strictEqual(t.timer.phase, 'Running');
    t.clock.t += 5000;
    assert.strictEqual(press('split'), true);
    t.clock.t += 200;
    assert.strictEqual(press('split'), false, 'rebote de la tecla');
    assert.deepStrictEqual(t.times(), [5]);
    t.clock.t += 200;
    assert.strictEqual(press('split'), false, 'tenerla pulsada tampoco: cuenta desde la última pulsación');
    t.clock.t += 400;
    assert.strictEqual(press('split'), true);
    assert.deepStrictEqual(t.times(), [5, 5.8]);
    press('undo');
    assert.deepStrictEqual(t.times(), [5]);
    press('skip');
    assert.deepStrictEqual(t.times(), [5, 5.8], 'saltar a mano guarda el tiempo dedicado al segmento');
    press('undo');
    press('pause');
    assert.strictEqual(t.timer.phase, 'Paused');
    t.clock.t += 3000;
    assert.strictEqual(press('skip'), true, 'también se salta en pausa');
    assert.deepStrictEqual(t.times(), [5, 5.8], 'en pausa el tiempo no corre');
    assert.strictEqual(t.timer.phase, 'Paused');
    const view = await t.get('/api/timer');
    assert.strictEqual(view.rows[1].skipped, true);
    assert.strictEqual(view.rows[1].gold, false, 'un salto no es gold');
    press('undo');
    press('pause');
    press('pause');
    assert.strictEqual(t.timer.phase, 'Paused');
    press('pause');
    assert.strictEqual(t.timer.phase, 'Running', 'la misma tecla sigue');
    // Reiniciar: la primera pulsación solo lo prepara; otra tecla en medio lo cancela; pasado el tiempo, también.
    assert.strictEqual(press('reset'), false);
    assert.strictEqual(t.timer.phase, 'Running');
    let s = await t.api({ action: 'settings', settings: {} });
    assert.strictEqual(s.actions[0].key, 'act.resetArmed');
    press('pause');
    press('pause');
    assert.strictEqual(press('reset'), false, 'otra tecla en medio cancela la primera pulsación');
    t.clock.t += 1500;
    assert.strictEqual(press('reset'), false, 'demasiado tarde: vuelve a prepararlo');
    t.clock.t += 300;
    assert.strictEqual(press('reset'), true);
    assert.strictEqual(t.timer.phase, 'NotRunning');
    assert.strictEqual(press('reset'), false, 'parado no hay nada que reiniciar');
    s = await t.api({ action: 'settings', settings: {} });
    assert.strictEqual(s.actions[0].key, 'act.resetManual');
  } finally { t.done(); }
});

test('pausa del juego: pausa y sigue con el juego; una pausa del botón no la quita; empezar partida sigue', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    await t.api({ action: 'timer', op: 'start' });
    t.clock.t += 5000;
    t.ev('gamepause', { paused: true });
    assert.strictEqual(t.timer.phase, 'Paused');
    t.clock.t += 60000;
    t.ev('gamepause', { paused: false });
    assert.strictEqual(t.timer.phase, 'Running');
    assert.strictEqual(t.timer.time(), 5);
    await t.api({ action: 'timer', op: 'pause' });
    t.ev('gamepause', { paused: true });
    t.ev('gamepause', { paused: false });
    assert.strictEqual(t.timer.phase, 'Paused', 'la pausa del botón se respeta');
    t.ev('gamepause', { paused: true });
    t.ev('start', { mode: 'Continue', slot: 1, seed: 'X', run: t.run });
    assert.strictEqual(t.timer.phase, 'Running');
    await t.api({ action: 'settings', settings: { pauseWithGame: false } });
    t.ev('gamepause', { paused: true });
    assert.strictEqual(t.timer.phase, 'Running', 'opción apagada');
  } finally { t.done(); }
});

test('volver al menú pausa; continuar o empezar otra sigue; reiniciar con R no pausa', async () => {
  for (const mode of ['route', 'floors']) {
    const t = await setup({ mode, autoReset: false });
    try {
      if (mode === 'route') await t.api({ action: 'route', route: ROUTE });
      t.ev('start', { mode: 'New', slot: 1, seed: 'S1', run: t.run });
      t.clock.t += 1000;
      t.ev('start', { mode: 'New', slot: 1, seed: 'S2', run: t.run });
      assert.strictEqual(t.timer.phase, 'Running', `${mode}: reiniciar con R no pausa`);
      t.clock.t += 1000;
      t.ev('gamepause', { paused: true });
      t.ev('menu', { run: t.run });
      assert.strictEqual(t.timer.phase, 'Paused', `${mode}: en el menú está en pausa`);
      t.clock.t += 60000;
      t.ev('start', { mode: 'Continue', slot: 1, seed: 'S2', run: t.run });
      assert.strictEqual(t.timer.phase, 'Running', `${mode}: continuar sigue`);
      assert.strictEqual(t.timer.time(), 2, `${mode}: el menú no cuenta`);
      t.ev('menu', { run: t.run });
      t.clock.t += 60000;
      t.ev('start', { mode: 'New', slot: 1, seed: 'S3', run: t.run });
      assert.strictEqual(t.timer.phase, 'Running', `${mode}: una partida nueva sigue`);
      assert.strictEqual(t.timer.time(), 2);
    } finally { t.done(); }
  }
});

test('una run terminada con los botones no suma su tiempo al intento siguiente', async () => {
  const t = await setup({ mode: 'route', enabled: false });
  try {
    await t.api({ action: 'route', route: ROUTE });
    await t.api({ action: 'timer', op: 'start' });
    for (let i = 0; i < 3; i++) { t.clock.t += 10000; await t.api({ action: 'timer', op: 'split' }); }
    assert.strictEqual(t.timer.phase, 'Ended');
    await t.api({ action: 'timer', op: 'reset' });
    await t.api({ action: 'timer', op: 'start' });
    assert.strictEqual(t.timer.time(), 0);
  } finally { t.done(); }
});

test('importar un .lss deduce las condiciones, trae los tiempos y pasa al modo de ruta', async () => {
  const t = await setup({ mode: 'blocks' });
  try {
    const { writeLss } = require('../lib/splits.js');
    const text = writeLss({ game: 'G', category: 'C', segments: ['2. High Brow', 'Raro', 'DEAD GOD'], times: [{ pb: 10, gold: 10 }, { pb: 25, gold: 12 }, { pb: 40, gold: 15 }] });
    const s = await t.api({ action: 'importLss', fileName: 'Mi ruta.lss', text });
    assert.strictEqual(s.settings.mode, 'route');
    assert.deepStrictEqual(s.segments.map(x => [x.name, x.sure, x.conds.length]), [['2. High Brow', true, 1], ['Raro', false, 0], ['DEAD GOD', true, 1]]);
    assert.strictEqual(s.route.name, 'Mi ruta');
    const view = await t.get('/api/timer');
    assert.strictEqual(view.pb, 40);
    assert.strictEqual(view.sumOfBest, 37);
    const exported = await t.api({ action: 'exportLss' });
    assert.strictEqual(exported.fileName, 'Mi ruta.lss');
    assert.match(exported.text, /<Name>Raro<\/Name>/);
    assert.match(exported.text, /<RealTime>00:00:40/);
  } finally { t.done(); }
});

// ---------- Migración desde y hacia LiveSplit ----------
const SAMPLE_LSS = fs.readFileSync(path.join(__dirname, 'fixtures', 'livesplit-completo.lss'), 'utf8');

test('importar: primero la vista previa (qué trae y qué reemplaza); sin confirmar no cambia nada', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    const p = await t.api({ action: 'previewLss', fileName: 'Completo.lss', text: SAMPLE_LSS });
    assert.strictEqual(p.method, 'GameTime');
    assert.strictEqual(p.attemptCount, 7);
    assert.strictEqual(p.history, 2);
    assert.strictEqual(p.pb, 10200);
    assert.deepStrictEqual(p.comparisons, ['Mi carrera & amigos']);
    assert.strictEqual(p.icons, 1);
    assert.strictEqual(p.autoSplitter, true);
    assert.strictEqual(p.otherMethod, true);
    assert.strictEqual(p.current.name, 'Prueba');
    // Las subdivisiones de LiveSplit ("-" y "{Grupo}") no impiden entender el nombre.
    assert.deepStrictEqual(p.segments.map(s => s.sure), [true, true]);
    const st = await t.get('/api/livesplit');
    assert.strictEqual(st.route.name, 'Prueba');
    assert.strictEqual(st.canUndoImport, false);
    const bad = await t.api({ action: 'importLss', token: 'otro' });
    assert.strictEqual(bad.error, 'err.preview');
  } finally { t.done(); }
});

test('importar y exportar: intentos, historial, otro método, iconos, comparaciones y ajustes vuelven tal cual', async () => {
  const L = require('../lib/lss.js');
  const t = await setup({ mode: 'route' });
  try {
    const p = await t.api({ action: 'previewLss', fileName: 'Completo.lss', text: SAMPLE_LSS });
    const s = await t.api({ action: 'importLss', token: p.token });
    assert.strictEqual(s.route.name, 'Completo');
    assert.strictEqual(s.canUndoImport, true);
    const view = await t.get('/api/timer');
    assert.strictEqual(view.pb, 10200);
    assert.strictEqual(view.attempts, 7);
    const exported = await t.api({ action: 'exportLss' });
    const back = L.parseLss(exported.text), orig = L.parseLss(SAMPLE_LSS);
    // Todo igual que el original, más el bloque con las condiciones.
    assert.ok(back.block && back.block.segments.length === 2);
    back.block = null;
    assert.deepStrictEqual(back, orig);
  } finally { t.done(); }
});

test('cada intento queda en el historial (con su id) y se exporta; el PB nuevo deja sin PB el otro método', async () => {
  const L = require('../lib/lss.js');
  const t = await setup({ mode: 'route' });
  try {
    const p = await t.api({ action: 'previewLss', fileName: 'Completo.lss', text: SAMPLE_LSS });
    await t.api({ action: 'importLss', token: p.token });
    await t.api({ action: 'timer', op: 'start' });
    assert.strictEqual((await t.get('/api/livesplit')).canUndoImport, false);
    t.clock.t += 3000 * 1000; await t.api({ action: 'timer', op: 'split' });
    t.clock.t += 4000 * 1000; await t.api({ action: 'timer', op: 'split' });
    await t.api({ action: 'timer', op: 'reset' });
    const run = L.parseLss((await t.api({ action: 'exportLss' })).text);
    assert.strictEqual(run.attemptCount, 8);
    const last = run.attempts[run.attempts.length - 1];
    assert.strictEqual(last.id, 3);
    assert.deepStrictEqual([last.r, last.g], [null, 7000]);
    assert.deepStrictEqual(run.segments.map(s => s.history[s.history.length - 1]), [{ id: 3, r: null, g: 3000 }, { id: 3, r: null, g: 4000 }]);
    // PB nuevo en Game Time: el Real Time del PB anterior ya no le corresponde.
    assert.deepStrictEqual(run.segments.map(s => s.pb), [{ r: null, g: 3000 }, { r: null, g: 7000 }]);
    // Los golds de Real Time siguen (son de intentos que pasaron).
    assert.strictEqual(run.segments[0].best.r, 3480);
    assert.strictEqual(run.segments[0].best.g, 3000);
  } finally { t.done(); }
});

test('reimportar un .lss exportado desde aquí recupera las condiciones del bloque', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: { ...ROUTE, segments: [{ name: 'Raro', conds: [{ t: 'challenge', id: 9 }], sure: true }] } });
    const text = (await t.api({ action: 'exportLss' })).text;
    const p = await t.api({ action: 'previewLss', fileName: 'Prueba.lss', text });
    assert.strictEqual(p.fromBlock, true);
    const s = await t.api({ action: 'importLss', token: p.token });
    assert.deepStrictEqual(s.segments[0].conds, [{ t: 'challenge', id: 9 }]);
  } finally { t.done(); }
});

test('importar hace copia de seguridad y se puede deshacer', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    await t.api({ action: 'timer', op: 'start' });
    t.clock.t += 5000; await t.api({ action: 'timer', op: 'split' });
    await t.api({ action: 'timer', op: 'pause' });
    const p = await t.api({ action: 'previewLss', fileName: 'Completo.lss', text: SAMPLE_LSS });
    assert.strictEqual(p.running, true);
    await t.api({ action: 'importLss', token: p.token });
    assert.strictEqual(fs.readdirSync(path.join(t.dir, 'backups')).length, 1);
    const s = await t.api({ action: 'undoImport' });
    assert.strictEqual(s.route.name, 'Prueba');
    assert.strictEqual(s.canUndoImport, false);
    // El intento en pausa vuelve como estaba.
    assert.strictEqual(t.timer.phase, 'Paused');
    assert.strictEqual(t.timer.splits.length, 1);
    assert.strictEqual((await t.get('/api/timer')).pb, null);
  } finally { t.done(); }
});

test('tiempos a mano: un split hecho, uno saltado y el reloj; fuera de orden o mal escrito no vale', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    t.clock.t += 100000;
    await t.api({ action: 'timer', op: 'skip' });
    assert.deepStrictEqual(t.times(), [100]);
    t.clock.t += 50000;
    // El salto se corrige a mano con texto H:MM:SS.d.
    let s = await t.api({ action: 'editTime', index: 0, time: '0:01:20.5' });
    assert.deepStrictEqual(t.times(), [80.5]);
    assert.strictEqual(s.timer.splits[0].skipped, false, 'con tiempo puesto a mano ya no cuenta como saltado');
    const view = await t.get('/api/timer');
    assert.strictEqual(view.rows[0].segment, 80.5);
    // Más allá del reloj o mal escrito: error y no cambia.
    const bad = await t.splitter.respond({ method: 'POST', pathname: '/api/livesplit', readJsonBody: async () => ({ action: 'editTime', index: 0, time: '9:00:00' }) });
    assert.strictEqual(JSON.parse(bad.body).error, 'err.editRange');
    const bad2 = await t.splitter.respond({ method: 'POST', pathname: '/api/livesplit', readJsonBody: async () => ({ action: 'editTime', index: 0, time: 'ocho' }) });
    assert.strictEqual(JSON.parse(bad2.body).error, 'err.editTime');
    assert.deepStrictEqual(t.times(), [80.5]);
    // El reloj: no puede quedar antes del último split.
    s = await t.api({ action: 'editTime', index: 1, time: '2:00' });
    assert.ok(Math.abs(t.timer.time() - 120) < 0.01, 'el reloj sigue desde el tiempo puesto');
    const bad3 = await t.splitter.respond({ method: 'POST', pathname: '/api/livesplit', readJsonBody: async () => ({ action: 'editTime', index: 1, time: '1:00' }) });
    assert.strictEqual(JSON.parse(bad3.body).error, 'err.editRange');
    // Vacío deja el split sin tiempo.
    await t.api({ action: 'editTime', index: 0, time: null });
    assert.deepStrictEqual(t.times(), [null]);
  } finally { t.done(); }
});

test('desplazar la vista: se mueve, no pasa de los extremos y vuelve al partir', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    const n = (await t.get('/api/timer')).rows.length;
    await t.api({ action: 'timerScroll', delta: 1 });
    assert.strictEqual((await t.get('/api/timer')).scroll, 1);
    await t.api({ action: 'timerScroll', delta: 99 });
    assert.strictEqual((await t.get('/api/timer')).scroll, n - 1, 'no pasa del último split');
    await t.api({ action: 'timerScroll', delta: -99 });
    assert.strictEqual((await t.get('/api/timer')).scroll, 0, 'en el primero no hay nada antes');
    await t.api({ action: 'timerScroll', delta: 2 });
    await t.api({ action: 'timerScroll', to: 0 });
    assert.strictEqual((await t.get('/api/timer')).scroll, 0);
    await t.api({ action: 'timerScroll', delta: 2 });
    t.clock.t += 60000;
    t.writeSave({ challenges: { 1: 1 } });
    t.tick();
    assert.strictEqual((await t.get('/api/timer')).scroll, 0, 'al partir vuelve al split actual');
  } finally { t.done(); }
});

// ---------- Comprobación con el guardado ----------
const RGON5 = { file: path.join('Repentogon', 'rgon_persistentgamedata5.dat'), id: 'rgon:abcd1234/5' };

test('el mismo archivo elegido por otra vía (ruta a mano → REPENTOGON) sigue la misma run', async () => {
  const t = await setup({ mode: 'route' }, file => ({ session: { saveId: 'custom:' + file, base: 3600, achCount: 0, finished: false } }), RGON5);
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'Continue', slot: 2, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.time(), 3600);
    const stored = JSON.parse(fs.readFileSync(path.join(t.dir, 'livesplit.json'), 'utf8'));
    assert.strictEqual(stored.session.saveId, RGON5.id);
  } finally { t.done(); }
});

test('otro archivo sí empieza una run nueva', async () => {
  const t = await setup({ mode: 'route' }, { session: { saveId: 'custom:' + path.join(os.tmpdir(), 'otro', 'rgon_persistentgamedata5.dat'), base: 3600, achCount: 0, finished: false } }, RGON5);
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 2, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.time(), 0);
  } finally { t.done(); }
});

test('More Save Slots: el archivo 5 es la ranura 2 del log', async () => {
  const t = await setup({ mode: 'route' }, null, RGON5);
  try {
    await t.api({ action: 'route', route: ROUTE });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.phase, 'NotRunning', 'otra ranura no arranca');
    t.ev('start', { mode: 'New', slot: 2, seed: 'AAAA BBBB', run: t.run });
    assert.strictEqual(t.timer.phase, 'Running');
  } finally { t.done(); }
});

test('al reabrir, los logros de la sesión se comprueban con el archivo', async () => {
  const t = await setup({ mode: 'route' }, { session: { saveId: '123/1', base: 3600, achCount: 3, finished: false } });
  try {
    await t.api({ action: 'route', route: ROUTE });
    const ach = {};
    for (let i = 1; i <= 20; i++) ach[i] = 1;
    t.writeSave({ achievements: ach });
    t.ev('start', { mode: 'Continue', slot: 1, seed: 'AAAA BBBB', run: t.run });
    t.tick();
    const stored = JSON.parse(fs.readFileSync(path.join(t.dir, 'livesplit.json'), 'utf8'));
    assert.strictEqual(stored.session.achCount, 20);
    assert.strictEqual(stored.session.base, 3600, 'comprobar no reinicia el tiempo');
    const st = await t.get('/api/livesplit');
    assert.ok(st.actions.some(a => a.key === 'act.verified' && a.vars.before === 3 && a.vars.now === 20));
  } finally { t.done(); }
});

test('un split que no existe en la versión del guardado se salta solo y se avisa', async () => {
  const route = { ...ROUTE, segments: [{ name: 'Solo en 1.9.7.17', conds: [{ t: 'ach', id: 641 }], sure: true }, ...ROUTE.segments] };
  const t = await setup({ mode: 'route' }, null, { save: { achievements: 641 } });
  try {
    await t.api({ action: 'route', route });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    t.tick();
    assert.deepStrictEqual(t.times(), [null]);
    const st = await t.get('/api/livesplit');
    assert.strictEqual(st.segments[0].unavailable, true);
    assert.deepStrictEqual(st.verify.unavailable, { count: 1, names: ['Solo en 1.9.7.17'] });
    assert.strictEqual(st.verify.format.achievements, 640);
    assert.ok(st.actions.some(a => a.key === 'act.unavailable'));
  } finally { t.done(); }
});

test('reordenar segmentos no jugados cambia la ruta y la vista de OBS a la vez, y los splits siguen al segmento', async () => {
  const t = await setup({ mode: 'route' });
  try {
    await t.api({ action: 'route', route: ROUTE });
    const names = ROUTE.segments.map(s => s.name);
    // Sin intento se puede mover todo.
    const r = await t.api({ action: 'reorder', order: [1, 0, 2] });
    assert.deepStrictEqual(r.segments.map(s => s.name), [names[1], names[0], names[2]]);
    assert.deepStrictEqual((await t.get('/api/timer')).rows.map(x => x.name), [names[1], names[0], names[2]]);
    await t.api({ action: 'reorder', order: [1, 0, 2] });
    t.ev('start', { mode: 'New', slot: 1, seed: 'AAAA BBBB', run: t.run });
    // En marcha: el primero es el actual, solo se mueven los posteriores.
    assert.strictEqual((await t.api({ action: 'reorder', order: [1, 0, 2] })).error, 'err.reorderPlayed');
    const r2 = await t.api({ action: 'reorder', order: [0, 2, 1] });
    assert.deepStrictEqual(r2.segments.map(s => s.name), [names[0], names[2], names[1]]);
  } finally { t.done(); }
});
