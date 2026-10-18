var test = require('node:test');
var assert = require('node:assert');

var launcher = require('../app/js/launcher.js');
var TILES = require('../app/js/catalog.js').TILES;

function tile(id) {
  for (var i = 0; i < TILES.length; i++) if (TILES[i].id === id) return TILES[i];
  throw new Error('tile ' + id);
}

// opts: launchFails, setSourceFails, vsFails, source, deferLaunch
function fakeTizen(opts) {
  opts = opts || {};
  var f = { launched: [], sources: [], exits: 0, pendingLaunch: null };
  var vs = opts.source || {
    connected: [{ type: 'HDMI', number: 1 }, { type: 'HDMI', number: 4 }],
    disconnected: [{ type: 'HDMI', number: 2 }, { type: 'HDMI', number: 3 }]
  };
  f.source = vs;
  f.tizen = {
    application: {
      launch: function (id, ok, err) {
        f.launched.push(id);
        var run = function () {
          if (opts.launchFails) err({ name: 'NotFoundError', message: 'x' }); else ok();
        };
        if (opts.deferLaunch) f.pendingLaunch = run; else run();
      },
      getCurrentApplication: function () { return { exit: function () { f.exits++; } }; }
    },
    systeminfo: {
      getPropertyValue: function (prop, ok, err) {
        assert.strictEqual(prop, 'VIDEOSOURCE');
        if (opts.vsFails) err({ name: 'E', message: 'm' }); else ok(vs);
      }
    },
    tvwindow: {
      setSource: function (src, ok, err) {
        f.sources.push(src);
        if (opts.setSourceFails) err({ name: 'E', message: 'm' }); else ok();
      }
    }
  };
  return f;
}

function hooks() {
  var h = { errors: [], launched: [] };
  h.onError = function (m) { h.errors.push(m); };
  h.onLaunched = function (t) { h.launched.push(t.id); };
  return h;
}

test('app: llama launch con appId y onLaunched', function () {
  var f = fakeTizen(); var h = hooks();
  var l = launcher.create(f.tizen, h);
  assert.strictEqual(l.launchTile(tile('hbo')), true);
  assert.deepStrictEqual(f.launched, ['cj37Ni3qXM.HBONow']);
  assert.deepStrictEqual(h.launched, ['hbo']);
  assert.strictEqual(l.isBusy(), false);
});

test('app: error de launch -> onError y no busy', function () {
  var f = fakeTizen({ launchFails: true }); var h = hooks();
  var l = launcher.create(f.tizen, h);
  l.launchTile(tile('hbo'));
  assert.deepStrictEqual(h.errors, ['No se pudo abrir HBO Max']);
  assert.deepStrictEqual(h.launched, []);
  assert.strictEqual(l.isBusy(), false);
});

test('hdmi: usa objeto de disconnected, setSource y exit', function () {
  var f = fakeTizen({ source: {
    connected: [{ type: 'HDMI', number: 1 }],
    disconnected: [{ type: 'HDMI', number: 4 }]
  } });
  var h = hooks();
  var l = launcher.create(f.tizen, h);
  assert.strictEqual(l.launchTile(tile('ps5')), true);
  assert.strictEqual(f.sources.length, 1);
  assert.strictEqual(f.sources[0], f.source.disconnected[0]);
  assert.deepStrictEqual(h.launched, ['ps5']);
  assert.strictEqual(f.exits, 1);
  assert.deepStrictEqual(f.launched, []);
});

test('hdmi: fuente inexistente -> respaldo y onError', function () {
  var f = fakeTizen({ source: { connected: [], disconnected: [] } }); var h = hooks();
  var l = launcher.create(f.tizen, h);
  l.launchTile(tile('ps5'));
  assert.deepStrictEqual(f.launched, ['com.samsung.tv.coba.source']);
  assert.deepStrictEqual(h.errors, ['No se pudo cambiar a PlayStation 5']);
  assert.strictEqual(f.exits, 0);
  assert.strictEqual(l.isBusy(), false);
});

test('hdmi: setSource falla -> respaldo y onError', function () {
  var f = fakeTizen({ setSourceFails: true }); var h = hooks();
  var l = launcher.create(f.tizen, h);
  l.launchTile(tile('ps5'));
  assert.deepStrictEqual(f.launched, ['com.samsung.tv.coba.source']);
  assert.deepStrictEqual(h.errors, ['No se pudo cambiar a PlayStation 5']);
  assert.strictEqual(f.exits, 0);
  assert.strictEqual(l.isBusy(), false);
});

test('hdmi: VIDEOSOURCE falla -> respaldo y onError', function () {
  var f = fakeTizen({ vsFails: true }); var h = hooks();
  var l = launcher.create(f.tizen, h);
  l.launchTile(tile('ps5'));
  assert.deepStrictEqual(f.launched, ['com.samsung.tv.coba.source']);
  assert.deepStrictEqual(h.errors, ['No se pudo cambiar a PlayStation 5']);
});

test('dos launchTile seguidos: el segundo devuelve false', function () {
  var f = fakeTizen({ deferLaunch: true }); var h = hooks();
  var l = launcher.create(f.tizen, h);
  assert.strictEqual(l.launchTile(tile('hbo')), true);
  assert.strictEqual(l.isBusy(), true);
  assert.strictEqual(l.launchTile(tile('netflix')), false);
  assert.strictEqual(f.launched.length, 1);
  f.pendingLaunch();
  assert.strictEqual(l.isBusy(), false);
  assert.strictEqual(l.launchTile(tile('netflix')), true);
});

test('hooks opcionales', function () {
  var f = fakeTizen({ launchFails: true });
  var l = launcher.create(f.tizen);
  assert.strictEqual(l.launchTile(tile('hbo')), true);
  var f2 = fakeTizen();
  assert.strictEqual(launcher.create(f2.tizen, {}).launchTile(tile('ps5')), true);
});

test('connectedHdmi devuelve [1,4]', function () {
  var f = fakeTizen(); var got;
  launcher.connectedHdmi(f.tizen, function (n) { got = n; });
  assert.deepStrictEqual(got, [1, 4]);
});

test('connectedHdmi con error devuelve []', function () {
  var f = fakeTizen({ vsFails: true }); var got;
  launcher.connectedHdmi(f.tizen, function (n) { got = n; });
  assert.deepStrictEqual(got, []);
});

test('app: un onLaunched que lanza no dispara "No se pudo abrir"', function () {
  var f = fakeTizen(); var errors = [];
  var l = launcher.create(f.tizen, {
    onError: function (m) { errors.push(m); },
    onLaunched: function () { throw new Error('fallo del hook'); }
  });
  assert.strictEqual(l.launchTile(tile('hbo')), true);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(l.isBusy(), false);
});

test('hdmi: un onLaunched que lanza no impide exit ni dispara el fallback', function () {
  var f = fakeTizen(); var errors = [];
  var l = launcher.create(f.tizen, {
    onError: function (m) { errors.push(m); },
    onLaunched: function () { throw new Error('fallo del hook'); }
  });
  l.launchTile(tile('ps5'));
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(f.exits, 1);
  assert.deepStrictEqual(f.launched, []);
});

test('hdmi: un exit() que lanza no dispara el fallback', function () {
  var f = fakeTizen(); var h = hooks();
  f.tizen.application.getCurrentApplication = function () { return { exit: function () { throw new Error('exit'); } }; };
  var l = launcher.create(f.tizen, h);
  l.launchTile(tile('ps5'));
  assert.deepStrictEqual(h.errors, []);
  assert.deepStrictEqual(h.launched, ['ps5']);
  assert.deepStrictEqual(f.launched, []);
});
