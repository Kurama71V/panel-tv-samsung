var test = require('node:test');
var assert = require('node:assert');

var catalog = require('../app/js/catalog.js');
var TILES = catalog.TILES;

var EXPECTED_IDS = ['ps5', 'switch', 'netflix', 'youtube', 'tizentube', 'prime', 'hbo', 'mitele', 'livetv', 'settings'];

test('catalog tiene 10 accesos en orden', function () {
  assert.strictEqual(TILES.length, 10);
  for (var i = 0; i < EXPECTED_IDS.length; i++) {
    assert.strictEqual(TILES[i].id, EXPECTED_IDS[i]);
  }
});

test('ids unicos', function () {
  var seen = {};
  for (var i = 0; i < TILES.length; i++) {
    assert.strictEqual(seen[TILES[i].id], undefined, 'id duplicado: ' + TILES[i].id);
    seen[TILES[i].id] = true;
  }
});

function byId(id) {
  for (var i = 0; i < TILES.length; i++) {
    if (TILES[i].id === id) return TILES[i];
  }
  return null;
}

test('ps5 es HDMI 4 y switch es HDMI 1', function () {
  assert.strictEqual(byId('ps5').hdmi, 4);
  assert.strictEqual(byId('ps5').kind, 'hdmi');
  assert.strictEqual(byId('switch').hdmi, 1);
  assert.strictEqual(byId('switch').kind, 'hdmi');
});

test('todo kind app tiene appId', function () {
  for (var i = 0; i < TILES.length; i++) {
    if (TILES[i].kind === 'app') {
      assert.ok(TILES[i].appId, 'falta appId en ' + TILES[i].id);
    }
  }
});

test('appIds exactos', function () {
  assert.strictEqual(byId('netflix').appId, 'org.tizen.netflix-app');
  assert.strictEqual(byId('youtube').appId, '9Ur5IzDKqV.TizenYouTube');
  assert.strictEqual(byId('tizentube').appId, 'xvvl3S1TT1.TizenTubeStandalone');
  assert.strictEqual(byId('prime').appId, 'evKhCgZelL.AmazonIgnitionLauncher2');
  assert.strictEqual(byId('hbo').appId, 'cj37Ni3qXM.HBONow');
  assert.strictEqual(byId('mitele').appId, 'BTqpJutesE.Mitele');
  assert.strictEqual(byId('settings').appId, 'org.tizen.menu');
  assert.strictEqual(byId('livetv').appId, 'com.samsung.tv.coba.livetv');
});

test('textos y rutas de imagen', function () {
  assert.strictEqual(byId('ps5').info, 'HDMI 4 · Modo juego');
  assert.strictEqual(byId('switch').info, 'HDMI 1');
  assert.strictEqual(byId('tizentube').info, 'YouTube sin anuncios');
  assert.strictEqual(byId('ps5').name, 'PlayStation 5');
  assert.strictEqual(byId('livetv').name, 'TV');
  assert.strictEqual(byId('settings').name, 'Ajustes');
  for (var i = 0; i < TILES.length; i++) {
    assert.strictEqual(TILES[i].logo, 'img/logos/' + TILES[i].id + '.png');
    assert.strictEqual(TILES[i].background, 'img/bg/' + TILES[i].id + '.jpg');
    assert.ok(TILES[i].accent, 'falta accent en ' + TILES[i].id);
    assert.ok(TILES[i].name, 'falta name en ' + TILES[i].id);
  }
});

test('todos los accesos tienen linea info (R8)', function () {
  for (var i = 0; i < TILES.length; i++) {
    assert.ok(TILES[i].info, 'falta info en ' + TILES[i].id);
  }
});

test('BRANDS: SkyShowtime con logo, fondo, accent e info; no esta en los 10 tiles', function () {
  var b = catalog.BRANDS['skysh0WTIM.SkyShowtime'];
  assert.ok(b);
  assert.strictEqual(b.logo, 'img/logos/skyshowtime.png');
  assert.strictEqual(b.background, 'img/bg/skyshowtime.jpg');
  assert.ok(/^#[0-9a-f]{6}$/i.test(b.accent));
  assert.strictEqual(b.info, 'Series y películas');
  for (var i = 0; i < TILES.length; i++) assert.notStrictEqual(TILES[i].appId, 'skysh0WTIM.SkyShowtime');
});
