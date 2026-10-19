var test = require('node:test');
var assert = require('node:assert');

var usage = require('../app/js/usage.js');

var MIN = 60 * 1000;
var HOUR = 60 * MIN;
var DAY = 24 * HOUR;

// Storage falso con la misma forma que localStorage (getItem/setItem).
function fakeStorage(initial) {
  var data = initial || {};
  return {
    data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); }
  };
}

function clock(t) {
  return function () { return t; };
}

test('usage: record guarda la última app y last la devuelve', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(1000));
  assert.strictEqual(u.last(), null);
  u.record('ps5');
  assert.deepStrictEqual(u.last(), { tileId: 'ps5', at: 1000 });
  assert.deepStrictEqual(JSON.parse(storage.data['panel.usage']), { tileId: 'ps5', at: 1000 });
});

test('usage: record sobrescribe con la última app usada', function () {
  var storage = fakeStorage();
  var t = 1000;
  var u = usage.create(storage, function () { return t; });
  u.record('ps5');
  t = 5000;
  u.record('netflix');
  assert.deepStrictEqual(u.last(), { tileId: 'netflix', at: 5000 });
});

test('usage: label en formato minutos', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(0));
  u.record('ps5');
  assert.strictEqual(u.label(30 * MIN), 'Última vez: PlayStation 5, hace 30 min');
  assert.strictEqual(u.label(59 * MIN + 59 * 1000), 'Última vez: PlayStation 5, hace 59 min');
});

test('usage: label mínimo 1 min para menos de un minuto', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(0));
  u.record('ps5');
  assert.strictEqual(u.label(10 * 1000), 'Última vez: PlayStation 5, hace 1 min');
});

test('usage: label en formato horas', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(0));
  u.record('ps5');
  assert.strictEqual(u.label(2 * HOUR), 'Última vez: PlayStation 5, hace 2 h');
  assert.strictEqual(u.label(23 * HOUR + 59 * MIN), 'Última vez: PlayStation 5, hace 23 h');
});

test('usage: label en formato días (singular con 1 día)', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(0));
  u.record('ps5');
  assert.strictEqual(u.label(DAY), 'Última vez: PlayStation 5, hace 1 día');
  assert.strictEqual(u.label(3 * DAY + 5 * HOUR), 'Última vez: PlayStation 5, hace 3 días');
});

test('usage: label usa el nombre real del tile y ninguna etiqueta si no existe', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(0));
  u.record('netflix');
  assert.strictEqual(u.label(2 * HOUR), 'Última vez: Netflix, hace 2 h');
  storage.setItem('panel.usage', JSON.stringify({ tileId: 'desconocido', at: 0 }));
  assert.strictEqual(u.label(2 * HOUR), null);
});

test('usage: label es null sin registro', function () {
  var u = usage.create(fakeStorage(), clock(0));
  assert.strictEqual(u.label(2 * HOUR), null);
});

test('usage: JSON corrupto se ignora sin lanzar', function () {
  var storage = fakeStorage({ 'panel.usage': '{no es json' });
  var u = usage.create(storage, clock(0));
  assert.strictEqual(u.last(), null);
  assert.strictEqual(u.label(2 * HOUR), null);
});

test('usage: valores con forma inválida se ignoran', function () {
  var cases = ['null', '42', '"ps5"', '{}', '{"tileId":5,"at":1}', '{"tileId":"ps5","at":"x"}'];
  cases.forEach(function (raw) {
    var u = usage.create(fakeStorage({ 'panel.usage': raw }), clock(0));
    assert.strictEqual(u.last(), null, raw);
  });
});

test('usage: storage que lanza al leer no rompe last', function () {
  var storage = { getItem: function () { throw new Error('denied'); }, setItem: function () {} };
  var u = usage.create(storage, clock(0));
  assert.strictEqual(u.last(), null);
});

test('usage: storage que lanza al escribir no rompe record', function () {
  var storage = fakeStorage();
  storage.setItem = function () { throw new Error('QuotaExceededError'); };
  var u = usage.create(storage, clock(0));
  assert.doesNotThrow(function () { u.record('ps5'); });
});

test('usage: label usa el resolvedor de nombres para ids nuevos', function () {
  var storage = fakeStorage();
  var names = { '3201606009684.Spotify': 'Spotify' };
  var u = usage.create(storage, clock(0), function (id) { return names[id] || null; });
  u.record('3201606009684.Spotify');
  assert.strictEqual(u.label(2 * HOUR), 'Última vez: Spotify, hace 2 h');
  u.record('ps5'); // sin nombre del resolvedor: cae al catálogo
  assert.strictEqual(u.label(2 * HOUR), 'Última vez: PlayStation 5, hace 2 h');
});

test('usage: id desconocido sin nombre (app desinstalada) -> sin etiqueta', function () {
  var storage = fakeStorage();
  var u = usage.create(storage, clock(0), function () { return null; });
  u.record('rJeHak5zRg.Spotify');
  assert.strictEqual(u.label(2 * HOUR), null);
  var u2 = usage.create(storage, clock(0));
  assert.strictEqual(u2.label(2 * HOUR), null);
});
