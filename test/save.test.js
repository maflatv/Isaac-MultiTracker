// Pruebas del lector de rep+persistentgamedataN.dat con guardados construidos a mano. Ejecutar: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { parseSave, summarize, SaveError } = require('../lib/save.js');

const { buildSave } = require('./build-save.js');

test('cuenta logros, objetos vistos, racha y Dead God', () => {
  const buf = buildSave({ set: { achievements: { 1: 1, 2: 1, 637: 1 }, counters: { 22: 3, 23: 7 }, collectibles: { 1: 1, 5: 1 } } });
  const s = summarize(parseSave(buf), [1, 2, 5]);
  assert.deepStrictEqual(s.achievements, { done: 3, total: 640 });
  assert.deepStrictEqual(s.items, { done: 2, total: 3 });
  assert.strictEqual(s.winStreak, 3);
  assert.strictEqual(s.bestStreak, 7);
  assert.strictEqual(s.deadGod, true);
  assert.strictEqual(s.complete, false);
});

test('las marcas cuentan como difíciles desde el nivel 2', () => {
  const s = summarize(parseSave(buildSave({ set: { counters: { 27: 1, 41: 2, 55: 3 } } })), []);
  assert.strictEqual(s.marksAny.done, 3);
  assert.strictEqual(s.marksHard.done, 2);
});

test('un archivo que no es un guardado de Isaac se rechaza', () => {
  assert.throws(() => parseSave(Buffer.from('no es un guardado')), e => e instanceof SaveError && e.message === 'err.notIsaacSave');
});

test('un guardado cortado (el juego lo está escribiendo) se rechaza sin romper nada', () => {
  const buf = buildSave();
  assert.throws(() => parseSave(buf.subarray(0, buf.length - 100)), e => e instanceof SaveError && e.message === 'err.incompleteSave');
  assert.throws(() => parseSave(buf.subarray(0, 0x20)), e => e instanceof SaveError);
});

// ---------- Versión del guardado y descubridor ----------
const fs = require('fs');
const os = require('os');
const path = require('path');
const { saveFormat, formatWarnings, listSaves, fileSlot, engineSlot, fileKey } = require('../lib/save.js');

test('formato del guardado: cabecera y número de logros frente al catálogo', () => {
  const rgon = saveFormat(parseSave(buildSave({ achievements: 641 })));
  assert.deepStrictEqual(rgon, { header: '09R', known: true, achievements: 640, counters: 500, collectibles: 733, challenges: 45 });
  assert.deepStrictEqual(formatWarnings(rgon, 641), [{ key: 'save.info.olderVersion', vars: { file: 640, catalog: 641 } }]);
  assert.deepStrictEqual(formatWarnings(saveFormat(parseSave(buildSave({ achievements: 642, header: '10R' }))), 641), []);
  const newer = formatWarnings(saveFormat(parseSave(buildSave({ achievements: 650, header: '11R' }))), 641);
  assert.deepStrictEqual(newer.map(w => w.key), ['save.warn.header', 'save.warn.newerVersion']);
});

test('un guardado con menos objetos (versión anterior) no cuenta los que no existen en él', () => {
  const s = summarize(parseSave(buildSave({ collectibles: 10, set: { collectibles: { 1: 1 } } })), [1, 5, 700]);
  assert.deepStrictEqual(s.items, { done: 1, total: 2 });
});

test('ranura del archivo y ranura que ve el juego (More Save Slots: 4-9 son 1-3)', () => {
  assert.strictEqual(fileSlot('C:/x/Repentogon/rgon_persistentgamedata5.dat'), 5);
  assert.strictEqual(fileSlot('C:/x/rep+persistentgamedata2.dat'), 2);
  assert.strictEqual(fileSlot('C:/x/otra.dat'), null);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(engineSlot), [1, 2, 3, 1, 2, 3, 1, 2, 3]);
  assert.strictEqual(engineSlot(null), null);
});

test('listSaves: guardados de REPENTOGON 1-9, carpetas recordadas y sin repetir el mismo archivo', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-saves-'));
  try {
    const docs = path.join(root, 'docs', 'Binding of Isaac Repentance+');
    const other = path.join(root, 'partidas_deadgod', 'Binding of Isaac Repentance+');
    for (const [dir, slots] of [[docs, [1]], [other, [2, 5, 9]]]) {
      fs.mkdirSync(path.join(dir, 'Repentogon'), { recursive: true });
      for (const n of slots) fs.writeFileSync(path.join(dir, 'Repentogon', `rgon_persistentgamedata${n}.dat`), buildSave());
    }
    fs.writeFileSync(path.join(docs, 'rep+persistentgamedata3.dat'), buildSave());
    const list = listSaves(path.join(root, 'sin-steam'), docs, [other, docs]);
    assert.deepStrictEqual(list.map(s => [s.account, s.slot, s.engineSlot, s.dir || null]), [
      ['local', 3, 3, null], ['rgon', 1, 1, 'docs'], ['rgon', 2, 2, 'partidas_deadgod'], ['rgon', 5, 2, 'partidas_deadgod'], ['rgon', 9, 3, 'partidas_deadgod'],
    ]);
    // El id de REPENTOGON depende de la carpeta real, no de la ruta por la que se llega.
    const again = listSaves(path.join(root, 'sin-steam'), other);
    assert.deepStrictEqual(again.filter(s => s.account === 'rgon').map(s => s.id), list.filter(s => s.dir === 'partidas_deadgod').map(s => s.id));
    assert.strictEqual(fileKey(path.join(other, '.', 'Repentogon', 'rgon_persistentgamedata5.dat')), fileKey(list[3].file));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
