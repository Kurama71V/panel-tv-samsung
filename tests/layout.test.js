var test = require('node:test');
var assert = require('node:assert');

var layout = require('../app/js/layout.js');
var catalog = require('../app/js/catalog.js');

var TILES = catalog.TILES;
var CAT_IDS = TILES.map(function (t) { return t.id; });

function app(id, name, extra) {
  var a = { id: id, name: name || id, iconPath: '/opt/usr/apps/' + id + '/icon.png', show: true };
  if (extra) for (var k in extra) a[k] = extra[k];
  return a;
}

var SPOTIFY = app('rJeHak5zRg.Spotify', 'Spotify');
var DISNEY = app('MCmYXNxgcu.DisneyPlus', 'Disney+');
// Apps instaladas que coinciden con tiles del catálogo (no deben duplicarse).
var NETFLIX = app('org.tizen.netflix-app', 'Netflix');

function ids(entries) { return entries.map(function (e) { return e.id; }); }
function visibleIds(entries) {
  return entries.filter(function (e) { return e.visible; }).map(function (e) { return e.id; });
}

test('merge primera vez: 10 del catálogo visibles en orden y extras ocultas al final', function () {
  var out = layout.merge(TILES, [SPOTIFY, NETFLIX, DISNEY], null);
  assert.deepStrictEqual(ids(out), CAT_IDS.concat(['rJeHak5zRg.Spotify', 'MCmYXNxgcu.DisneyPlus']));
  assert.deepStrictEqual(visibleIds(out), CAT_IDS);
  assert.strictEqual(out[0].tile, TILES[0]); // las del catálogo conservan su tile oficial
});

test('merge: tile de app nueva usa nombre, icono file:// e info "Aplicación"', function () {
  var out = layout.merge(TILES, [SPOTIFY], null);
  var t = out[out.length - 1].tile;
  assert.strictEqual(t.id, 'rJeHak5zRg.Spotify');
  assert.strictEqual(t.kind, 'app');
  assert.strictEqual(t.appId, 'rJeHak5zRg.Spotify');
  assert.strictEqual(t.name, 'Spotify');
  assert.strictEqual(t.info, 'Aplicación');
  assert.strictEqual(t.icon, 'file:///opt/usr/apps/rJeHak5zRg.Spotify/icon.png');
  assert.strictEqual(t.extra, true);
});

test('merge: iconPath ya con esquema se respeta; sin iconPath no hay icono', function () {
  var out = layout.merge([], [app('aaaaaaaaaa.A', 'A', { iconPath: 'file:///x.png' }), app('bbbbbbbbbb.B', 'B', { iconPath: '' })], null);
  // Sin catálogo y primera vez: todo oculto salvo el mínimo de 1 visible.
  assert.strictEqual(out[0].tile.icon, 'file:///x.png');
  assert.strictEqual(out[1].tile.icon, null);
});

test('merge con saved: respeta orden y ocultos', function () {
  var saved = {
    order: ['netflix', 'rJeHak5zRg.Spotify', 'ps5', 'switch', 'youtube', 'tizentube', 'prime', 'hbo',
      'mitele', 'livetv', 'settings', 'MCmYXNxgcu.DisneyPlus'],
    hidden: ['switch', 'mitele', 'MCmYXNxgcu.DisneyPlus']
  };
  var out = layout.merge(TILES, [SPOTIFY, DISNEY], saved);
  assert.deepStrictEqual(ids(out), saved.order);
  assert.deepStrictEqual(visibleIds(out), ['netflix', 'rJeHak5zRg.Spotify', 'ps5', 'youtube', 'tizentube',
    'prime', 'hbo', 'livetv', 'settings']);
});

test('merge: app guardada ya desinstalada se descarta', function () {
  var saved = { order: ['rJeHak5zRg.Spotify', 'ps5'].concat(CAT_IDS.slice(1)), hidden: [] };
  var out = layout.merge(TILES, [], saved);
  assert.deepStrictEqual(ids(out), CAT_IDS);
});

test('merge: app nueva instalada aparece oculta al final', function () {
  var saved = { order: ['rJeHak5zRg.Spotify'].concat(CAT_IDS), hidden: ['ps5'] };
  var out = layout.merge(TILES, [DISNEY, SPOTIFY], saved);
  assert.deepStrictEqual(ids(out), ['rJeHak5zRg.Spotify'].concat(CAT_IDS, ['MCmYXNxgcu.DisneyPlus']));
  assert.strictEqual(out[out.length - 1].visible, false);
  assert.strictEqual(out[0].visible, true);
  assert.strictEqual(out[1].visible, false); // ps5 oculta
});

test('merge excluye PanelTV001.Panel, PnlDiag*, show:false y duplicados', function () {
  var installed = [
    app('PanelTV001.Panel', 'Panel TV'),
    app('PnlDiag002.Diag', 'Diag'),
    app('some.service', 'Servicio', { show: false }),
    app('no.show', 'Sin show', { show: undefined }),
    SPOTIFY, SPOTIFY, NETFLIX, null, { name: 'sin id', show: true }
  ];
  var out = layout.merge(TILES, installed, null);
  assert.deepStrictEqual(ids(out), CAT_IDS.concat(['rJeHak5zRg.Spotify']));
});

test('merge: saved corrupto se trata como primera vez', function () {
  var out = layout.merge(TILES, [SPOTIFY], { order: 'x', hidden: 5 });
  assert.deepStrictEqual(visibleIds(out), CAT_IDS);
  out = layout.merge(TILES, [SPOTIFY], 'basura');
  assert.deepStrictEqual(visibleIds(out), CAT_IDS);
});

test('merge: catálogo que falta en saved se añade al final visible', function () {
  var saved = { order: CAT_IDS.slice(1), hidden: [] };
  var out = layout.merge(TILES, [], saved);
  assert.deepStrictEqual(ids(out), CAT_IDS.slice(1).concat(['ps5']));
  assert.strictEqual(out[out.length - 1].visible, true);
});

test('merge: si todo queda oculto, el primero se hace visible', function () {
  var saved = { order: ['rJeHak5zRg.Spotify'].concat(CAT_IDS), hidden: CAT_IDS };
  var out = layout.merge(TILES, [], saved); // Spotify desinstalada
  assert.deepStrictEqual(visibleIds(out), ['ps5']);
});

test('toggle oculta y muestra; es puro', function () {
  var s = layout.merge(TILES, [SPOTIFY], null);
  var s2 = layout.toggle(s, 'netflix');
  assert.strictEqual(s2.filter(function (e) { return e.id === 'netflix'; })[0].visible, false);
  assert.strictEqual(s.filter(function (e) { return e.id === 'netflix'; })[0].visible, true);
  var s3 = layout.toggle(s2, 'rJeHak5zRg.Spotify');
  assert.strictEqual(s3[s3.length - 1].visible, true);
});

test('toggle impide ocultar el último visible', function () {
  var s = layout.merge(TILES, [], { order: CAT_IDS, hidden: CAT_IDS.slice(1) });
  assert.deepStrictEqual(visibleIds(s), ['ps5']);
  var s2 = layout.toggle(s, 'ps5');
  assert.deepStrictEqual(visibleIds(s2), ['ps5']);
});

test('toggle con id desconocido no cambia nada', function () {
  var s = layout.merge(TILES, [], null);
  assert.deepStrictEqual(layout.toggle(s, 'nope'), s);
});

test('move desplaza un elemento y no sale de los límites', function () {
  var s = layout.merge(TILES, [], null);
  var down = layout.move(s, 'ps5', 1);
  assert.deepStrictEqual(ids(down).slice(0, 3), ['switch', 'ps5', 'netflix']);
  assert.deepStrictEqual(ids(s).slice(0, 2), ['ps5', 'switch']); // puro
  assert.deepStrictEqual(ids(layout.move(s, 'ps5', -1)), CAT_IDS);
  assert.deepStrictEqual(ids(layout.move(s, 'settings', 1)), CAT_IDS);
  assert.deepStrictEqual(ids(layout.move(s, 'netflix', -5)).slice(0, 3), ['netflix', 'ps5', 'switch']);
  assert.deepStrictEqual(ids(layout.move(s, 'nope', 1)), CAT_IDS);
});

test('visibleTiles devuelve los tiles visibles en orden', function () {
  var s = layout.toggle(layout.merge(TILES, [SPOTIFY], null), 'rJeHak5zRg.Spotify');
  s = layout.toggle(s, 'switch');
  var tiles = layout.visibleTiles(s);
  assert.strictEqual(tiles.length, 10);
  assert.strictEqual(tiles[0], TILES[0]);
  assert.strictEqual(tiles[1], TILES[2]);
  assert.strictEqual(tiles[9].name, 'Spotify');
});

test('serialize ida y vuelta', function () {
  var s = layout.merge(TILES, [SPOTIFY, DISNEY], null);
  s = layout.toggle(s, 'MCmYXNxgcu.DisneyPlus');
  s = layout.toggle(s, 'hbo');
  s = layout.move(s, 'MCmYXNxgcu.DisneyPlus', -11);
  var saved = layout.serialize(s);
  assert.deepStrictEqual(saved.order[0], 'MCmYXNxgcu.DisneyPlus');
  assert.deepStrictEqual(saved.hidden, ['hbo', 'rJeHak5zRg.Spotify']);
  var back = layout.merge(TILES, [SPOTIFY, DISNEY], JSON.parse(JSON.stringify(saved)));
  assert.deepStrictEqual(back, s);
});

test('gridRows: 12 visibles -> 3 filas (5,5,2); 10 -> 2; 0 -> 0', function () {
  var twelve = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];
  var rows = layout.gridRows(twelve, 5);
  assert.deepStrictEqual(rows.map(function (r) { return r.length; }), [5, 5, 2]);
  assert.deepStrictEqual(rows[2], ['k', 'l']);
  assert.strictEqual(layout.gridRows(twelve.slice(0, 10), 5).length, 2);
  assert.deepStrictEqual(layout.gridRows([], 5), []);
});

test('initials y colorFor para apps sin icono', function () {
  assert.strictEqual(layout.initials('Disney+'), 'D');
  assert.strictEqual(layout.initials('Apple TV'), 'AT');
  assert.strictEqual(layout.initials('  rakuten tv  plus '), 'RT');
  assert.strictEqual(layout.initials(''), '?');
  assert.strictEqual(layout.colorFor('Spotify'), layout.colorFor('Spotify'));
  assert.ok(/^#[0-9a-f]{6}$/.test(layout.colorFor('Spotify')));
});

test('merge: filtro de apps reales de la TV (servicios y sistema fuera)', function () {
  var installed = [
    app('5b8c3eb16b.BeamCTVDev', 'HBO Max'),
    app('5b8c3eb16b.backgroundService', 'Max Worker', { categories: ['http://tizen.org/category/service'] }),
    app('rJeHak5zRg.SpotifyService', 'SpotifyRecomendationsService'),
    app('xvvl3S1bvH.StandaloneService', 'TizenBrewService'),
    app('skysh0WTIM.service', 'service'),
    app('xvvl3S1bvH.TizenBrewStandalone', 'TizenBrewNextGeneration'),
    app('org.tizen.hdmicec', 'HdmiCec'),
    app('com.samsung.tv.cobalt-app-5494', 'App'),
    app('w2VwCK465D.OTApp', 'Samsung TV Plus Privacy Settings'),
    app('qtMHjALHus.TVDeviceManager', 'TVDeviceManager'),
    app('com.samsung.tv.store', 'Apps'),
    app('com.samsung.tv.gallery', 'Gallery'),
    app('org.tizen.browser', 'Internet'),
    app('com.samsung.tv.iot-dashboard', 'SmartThings')
  ];
  var out = layout.merge(TILES, installed, null);
  assert.deepStrictEqual(ids(out).slice(CAT_IDS.length), ['5b8c3eb16b.BeamCTVDev', 'xvvl3S1bvH.TizenBrewStandalone',
    'com.samsung.tv.store', 'com.samsung.tv.gallery', 'org.tizen.browser', 'com.samsung.tv.iot-dashboard']);
});

test('serialize con saved previo conserva ids desconocidos (getAppsInfo falló) con su oculto', function () {
  var prev = {
    order: ['rJeHak5zRg.Spotify', 'ps5', 'MCmYXNxgcu.DisneyPlus'].concat(CAT_IDS.slice(1)),
    hidden: ['MCmYXNxgcu.DisneyPlus', 'switch']
  };
  var s = layout.merge(TILES, [], prev); // sin apps instaladas conocidas
  s = layout.move(s, 'netflix', -10);
  var saved = layout.serialize(s, prev);
  assert.deepStrictEqual(saved.order, ['netflix', 'ps5', 'switch'].concat(CAT_IDS.slice(3),
    ['rJeHak5zRg.Spotify', 'MCmYXNxgcu.DisneyPlus']));
  assert.deepStrictEqual(saved.hidden, ['switch', 'MCmYXNxgcu.DisneyPlus']);
  // Cuando las apps vuelven, Spotify sigue visible y Disney+ oculta.
  var back = layout.merge(TILES, [SPOTIFY, DISNEY], saved);
  assert.deepStrictEqual(visibleIds(back).slice(-1), ['rJeHak5zRg.Spotify']);
  assert.strictEqual(back[back.length - 1].visible, false);
});

test('serialize: ids conocidos siguen el orden del editor y saved previo inválido se ignora', function () {
  var s = layout.move(layout.merge(TILES, [SPOTIFY], null), 'rJeHak5zRg.Spotify', -10);
  var prev = { order: ['ps5', 'rJeHak5zRg.Spotify'], hidden: ['ps5'] };
  assert.deepStrictEqual(layout.serialize(s, prev), layout.serialize(s));
  assert.deepStrictEqual(layout.serialize(s, 'basura'), layout.serialize(s));
  assert.strictEqual(layout.serialize(s).order[0], 'rJeHak5zRg.Spotify');
});

var SKY = app('skysh0WTIM.SkyShowtime', 'SkyShowtime');

test('merge: app extra con branding (SkyShowtime) usa logo, fondo, accent e info de marca', function () {
  var b = catalog.BRANDS['skysh0WTIM.SkyShowtime'];
  assert.ok(b, 'BRANDS tiene SkyShowtime');
  var out = layout.merge(TILES, [SKY], null);
  var e = out[out.length - 1];
  assert.strictEqual(e.id, 'skysh0WTIM.SkyShowtime');
  assert.strictEqual(e.visible, false); // sigue oculta por defecto
  assert.strictEqual(e.tile.logo, 'img/logos/skyshowtime.png');
  assert.strictEqual(e.tile.background, 'img/bg/skyshowtime.jpg');
  assert.strictEqual(e.tile.accent, b.accent);
  assert.strictEqual(e.tile.info, 'Series y películas');
  assert.strictEqual(e.tile.appId, 'skysh0WTIM.SkyShowtime');
  assert.strictEqual(e.tile.extra, true);
  assert.strictEqual(e.tile.brand, true);
  assert.strictEqual(out.length, TILES.length + 1);
});

test('merge: app extra sin branding mantiene el comportamiento actual', function () {
  var out = layout.merge(TILES, [SPOTIFY], null);
  var t = out[out.length - 1].tile;
  assert.strictEqual(t.logo, null);
  assert.strictEqual(t.background, null);
  assert.strictEqual(t.accent, null);
  assert.strictEqual(t.info, 'Aplicación');
  assert.ok(!t.brand);
});
