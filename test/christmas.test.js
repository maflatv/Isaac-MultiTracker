'use strict';
// Objetos con aspecto navideño (v1.9.7.21): se reconocen por el nombre que el juego escribe en el log.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTracker } = require('../tracker.js');
const { loadGameData, CHRISTMAS_ITEMS, christmasIcon } = require('../lib/gamedata.js');

const resDir = path.join(__dirname, '..', 'data', 'resources');

function trackerWith(t, items, config = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-xmas-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dataDir = path.join(dir, 'data'), gameDir = path.join(dir, 'game');
  fs.mkdirSync(dataDir); fs.mkdirSync(gameDir);
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify(config));
  fs.writeFileSync(path.join(gameDir, 'log.txt'), [
    '[INFO] - RNG Start Seed: B91Y 9THH (12345) [New, 0]',
    '[INFO] - [Frame: 0] Initialized player with Variant 0 and Subtype 0',
    ...items.flatMap(([id, name]) => ['[INFO] - item queue flush', `[INFO] - Adding collectible ${id} (${name}) to player 0 (Isaac) from pool treasure`]),
    '',
  ].join('\n'));
  return createTracker({ resDir, gameDir, steamUserdata: path.join(dir, 'steam'), dataDir });
}
const state = async tr => JSON.parse((await tr.respond({ method: 'GET', pathname: '/api/state' })).body);

test('navidad: nombre del juego, dibujo propio y de qué objeto es resprite', async t => {
  const game = loadGameData(resDir);
  const list = Object.entries(CHRISTMAS_ITEMS).map(([id, [name]]) => [+id, name]);
  const tr = trackerWith(t, list, { language: 'es' });
  const { run } = await state(tr);
  assert.deepStrictEqual(run.items.map(i => i.name), list.map(([, name]) => name));
  for (const i of run.items) {
    const originals = ['es', 'en'].map(l => `Resprite de ${game.itemName(i.id, l)}`);
    assert.ok(originals.some(o => i.desc.startsWith(o)), i.desc);
    const img = await tr.respond({ method: 'GET', pathname: '/' + i.icon });
    assert.strictEqual(img.status, 200);
    assert.deepStrictEqual(Buffer.from(img.body), fs.readFileSync(path.join(resDir, christmasIcon(i.id))));
  }
});

test('navidad: fuera del modo navideño el objeto sale como siempre', async t => {
  const tr = trackerWith(t, [[436, 'Milk!'], [1, 'The Sad Onion']]);
  const { run } = await state(tr);
  assert.ok(run.items.every(i => i.name !== 'Eggnog' && !i.icon && !/resprite/i.test(i.desc)));
  assert.strictEqual((await tr.respond({ method: 'GET', pathname: '/icon/christmas/1.png' })).status, 200);
});
