var test = require('node:test');
var assert = require('node:assert');

var weather = require('../app/js/weather.js');
var ui = require('../app/js/ui.js');

var NOW = 1760000000000;
var HOUR = 60 * 60 * 1000;

function fakeStorage(initial) {
  var data = initial || {};
  return {
    data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); }
  };
}

function fakeHttp(result) {
  var f = { calls: [] };
  f.request = function (opts, cb) { f.calls.push(opts); cb(result.err || null, result.res); };
  return f;
}

var OK_BODY = JSON.stringify({ current: { temperature_2m: 17.1, weather_code: 61, is_day: 1 } });
var CFG = { latitude: 39.98567, longitude: -0.04935, timezone: 'Europe/Madrid' };

test('weatherIcon: grupos WMO, día y noche', function () {
  assert.strictEqual(ui.weatherIcon(0, 1), '☀️');
  assert.strictEqual(ui.weatherIcon(0, 0), '🌙');
  assert.strictEqual(ui.weatherIcon(1, 1), '🌤️');
  assert.strictEqual(ui.weatherIcon(2, 1), '🌤️');
  assert.strictEqual(ui.weatherIcon(2, 0), '☁️');
  assert.strictEqual(ui.weatherIcon(3, 1), '☁️');
  assert.strictEqual(ui.weatherIcon(45, 1), '🌫️');
  assert.strictEqual(ui.weatherIcon(48, 0), '🌫️');
  assert.strictEqual(ui.weatherIcon(51, 1), '🌦️');
  assert.strictEqual(ui.weatherIcon(57, 1), '🌦️');
  assert.strictEqual(ui.weatherIcon(61, 1), '🌧️');
  assert.strictEqual(ui.weatherIcon(67, 0), '🌧️');
  assert.strictEqual(ui.weatherIcon(80, 1), '🌧️');
  assert.strictEqual(ui.weatherIcon(82, 1), '🌧️');
  assert.strictEqual(ui.weatherIcon(71, 1), '🌨️');
  assert.strictEqual(ui.weatherIcon(77, 1), '🌨️');
  assert.strictEqual(ui.weatherIcon(85, 1), '🌨️');
  assert.strictEqual(ui.weatherIcon(86, 0), '🌨️');
  assert.strictEqual(ui.weatherIcon(95, 1), '⛈️');
  assert.strictEqual(ui.weatherIcon(99, 0), '⛈️');
  assert.strictEqual(ui.weatherIcon(123, 1), '');
  assert.strictEqual(ui.weatherIcon(undefined, 1), '');
});

test('formatWeather: redondeo, -0 y null', function () {
  assert.strictEqual(ui.formatWeather({ temp: 17.1, code: 61, isDay: 1 }), '🌧️ 17°');
  assert.strictEqual(ui.formatWeather({ temp: 17.6, code: 0, isDay: 1 }), '☀️ 18°');
  assert.strictEqual(ui.formatWeather({ temp: -0.4, code: 0, isDay: 0 }), '🌙 0°');
  assert.strictEqual(ui.formatWeather({ temp: -2.6, code: 71, isDay: 1 }), '🌨️ -3°');
  assert.strictEqual(ui.formatWeather({ temp: 12, code: 123, isDay: 1 }), '12°');
  assert.strictEqual(ui.formatWeather(null), '');
  assert.strictEqual(ui.formatWeather({ temp: 'x', code: 0, isDay: 1 }), '');
});

test('isNight: límites 20:30 y 06:00', function () {
  assert.strictEqual(ui.isNight(20, 29), false);
  assert.strictEqual(ui.isNight(20, 30), true);
  assert.strictEqual(ui.isNight(23, 59), true);
  assert.strictEqual(ui.isNight(0, 0), true);
  assert.strictEqual(ui.isNight(5, 59), true);
  assert.strictEqual(ui.isNight(6, 0), false);
  assert.strictEqual(ui.isNight(12, 0), false);
});

test('weather.create: red OK entrega datos y guarda caché', function () {
  var st = fakeStorage();
  var http = fakeHttp({ res: { status: 200, text: OK_BODY } });
  var calls = [];
  weather.create(http, st, function () { return NOW; }, CFG).current(function (err, w) { calls.push([err, w]); });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0][0], null);
  assert.deepStrictEqual(calls[0][1], { temp: 17.1, code: 61, isDay: 1 });
  var saved = JSON.parse(st.data['panel.weather']);
  assert.deepStrictEqual(saved, { temp: 17.1, code: 61, isDay: 1, at: NOW, latitude: 39.98567, longitude: -0.04935 });
});

test('weather.create: la URL lleva lat/lon/timezone exactos', function () {
  var http = fakeHttp({ res: { status: 200, text: OK_BODY } });
  weather.create(http, fakeStorage(), function () { return NOW; }, CFG).current(function () {});
  var url = http.calls[0].url;
  assert.strictEqual(http.calls[0].method, 'GET');
  assert.strictEqual(url, 'https://api.open-meteo.com/v1/forecast?latitude=39.98567&longitude=-0.04935' +
    '&current=temperature_2m,weather_code,is_day&timezone=Europe%2FMadrid');
});

test('weather.create: sin config usa Castellón por defecto', function () {
  var http = fakeHttp({ res: { status: 200, text: OK_BODY } });
  weather.create(http, fakeStorage(), function () { return NOW; }).current(function () {});
  assert.ok(http.calls[0].url.indexOf('latitude=39.98567&longitude=-0.04935') !== -1);
});

test('weather.create: caché < 3 h se entrega primero y luego la red', function () {
  var st = fakeStorage({ 'panel.weather': JSON.stringify({ temp: 10, code: 3, isDay: 1, at: NOW - 2 * HOUR }) });
  var http = fakeHttp({ res: { status: 200, text: OK_BODY } });
  var calls = [];
  weather.create(http, st, function () { return NOW; }, CFG).current(function (err, w) { calls.push([err, w]); });
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[0][1], { temp: 10, code: 3, isDay: 1 });
  assert.strictEqual(calls[0][0], null);
  assert.deepStrictEqual(calls[1][1], { temp: 17.1, code: 61, isDay: 1 });
});

test('weather.create: caché de más de 3 h se ignora', function () {
  var st = fakeStorage({ 'panel.weather': JSON.stringify({ temp: 10, code: 3, isDay: 1, at: NOW - 4 * HOUR }) });
  var http = fakeHttp({ err: { code: 'NETWORK' } });
  var calls = [];
  weather.create(http, st, function () { return NOW; }, CFG).current(function (err, w) { calls.push([err, w]); });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0][0].code, 'NETWORK');
  assert.strictEqual(calls[0][1], null);
});

test('weather.create: red falla con caché válida -> solo la caché, sin error', function () {
  var st = fakeStorage({ 'panel.weather': JSON.stringify({ temp: 10, code: 3, isDay: 1, at: NOW - HOUR }) });
  var http = fakeHttp({ err: { code: 'NETWORK' } });
  var calls = [];
  weather.create(http, st, function () { return NOW; }, CFG).current(function (err, w) { calls.push([err, w]); });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0][0], null);
  assert.strictEqual(calls[1][0].code, 'NETWORK');
  assert.deepStrictEqual(calls[1][1], { temp: 10, code: 3, isDay: 1 });
});

test('weather.create: JSON roto o status != 200 -> error sin excepción', function () {
  [{ status: 200, text: '{no es json' }, { status: 500, text: OK_BODY },
   { status: 200, text: '{"current":{"temperature_2m":"x"}}' }].forEach(function (res) {
    var calls = [];
    var st = fakeStorage();
    weather.create(fakeHttp({ res: res }), st, function () { return NOW; }, CFG)
      .current(function (err, w) { calls.push([err, w]); });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0][0].code, 'BAD_RESPONSE');
    assert.strictEqual(calls[0][1], null);
    assert.strictEqual(st.data['panel.weather'], undefined);
  });
});

// --- Tarea 12: selector de ciudad
var GEO = JSON.stringify({ results: [
  { name: 'Valencia', latitude: 39.46975, longitude: -0.37739, timezone: 'Europe/Madrid', admin1: 'Comunidad Valenciana', country: 'España' },
  { name: 'Sin coords', admin1: 'X', country: 'Y' }
] });

test('parseGeocoding: lista con etiqueta y descarta sin coordenadas', function () {
  var r = weather.parseGeocoding(GEO);
  assert.strictEqual(r.length, 1);
  assert.deepStrictEqual(r[0], { name: 'Valencia', label: 'Valencia — Comunidad Valenciana, España',
    latitude: 39.46975, longitude: -0.37739, timezone: 'Europe/Madrid' });
});

test('parseGeocoding: JSON roto o sin results -> []', function () {
  assert.deepStrictEqual(weather.parseGeocoding('{no'), []);
  assert.deepStrictEqual(weather.parseGeocoding('{}'), []);
  assert.deepStrictEqual(weather.parseGeocoding(null), []);
});

test('parseGeocoding: sin admin1/country y sin timezone', function () {
  var r = weather.parseGeocoding(JSON.stringify({ results: [{ name: 'Foo', latitude: 1, longitude: 2 }] }));
  assert.strictEqual(r[0].label, 'Foo');
  assert.strictEqual(r[0].timezone, 'Europe/Madrid');
});

test('locationFor: guardada > config > por defecto; corrupta se ignora', function () {
  var saved = { name: 'Valencia', latitude: 39.4, longitude: -0.3, timezone: 'Europe/Madrid' };
  var st = fakeStorage({ 'panel.weather.location': JSON.stringify(saved) });
  assert.deepStrictEqual(weather.locationFor({ latitude: 1, longitude: 2, timezone: 'UTC' }, st), saved);
  var cfg = weather.locationFor({ name: 'Cfg', latitude: 1, longitude: 2, timezone: 'UTC' }, fakeStorage());
  assert.deepStrictEqual(cfg, { name: 'Cfg', latitude: 1, longitude: 2, timezone: 'UTC' });
  var def = weather.locationFor(undefined, fakeStorage());
  assert.strictEqual(def.latitude, 39.98567);
  assert.strictEqual(def.name, 'Castellón de la Plana');
  var bad = fakeStorage({ 'panel.weather.location': '{"latitude":"x"' });
  assert.strictEqual(weather.locationFor(CFG, bad).latitude, 39.98567);
  var bad2 = fakeStorage({ 'panel.weather.location': JSON.stringify({ name: 'A', latitude: 'x', longitude: 1 }) });
  assert.strictEqual(weather.locationFor({ latitude: 5, longitude: 6 }, bad2).latitude, 5);
});

test('create: usa la ubicación guardada en la URL del forecast', function () {
  var st = fakeStorage({ 'panel.weather.location': JSON.stringify({ name: 'Bilbao', latitude: 43.26, longitude: -2.93, timezone: 'Europe/Madrid' }) });
  var http = fakeHttp({ res: { status: 200, text: OK_BODY } });
  weather.create(http, st, function () { return NOW; }, CFG).current(function () {});
  assert.ok(http.calls[0].url.indexOf('latitude=43.26&longitude=-2.93') !== -1);
});

test('geocodingUrl codifica el texto', function () {
  assert.strictEqual(weather.geocodingUrl('a b'), 'https://geocoding-api.open-meteo.com/v1/search?name=a%20b&count=6&language=es');
});

test('locationFor: config sin name pero con coordenadas por defecto -> Castellón de la Plana', function () {
  assert.strictEqual(weather.locationFor(CFG, fakeStorage()).name, 'Castellón de la Plana');
  assert.strictEqual(weather.locationFor({ latitude: 1, longitude: 2 }, fakeStorage()).name, '');
});

test('caché: se ignora si las coordenadas guardadas son de otra ciudad; se guardan al escribir', function () {
  var st = fakeStorage({ 'panel.weather': JSON.stringify({ temp: 10, code: 3, isDay: 1, at: NOW - HOUR, latitude: 40.4, longitude: -3.7 }) });
  var http = fakeHttp({ res: { status: 200, text: OK_BODY } });
  var got = [];
  weather.create(http, st, function () { return NOW; }, CFG).current(function (e, w) { got.push(w.temp); });
  assert.deepStrictEqual(got, [17.1]); // sin la caché de Madrid
  var saved = JSON.parse(st.data['panel.weather']);
  assert.strictEqual(saved.latitude, 39.98567);
  assert.strictEqual(saved.longitude, -0.04935);
});
