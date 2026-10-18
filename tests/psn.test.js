var test = require('node:test');
var assert = require('node:assert');

var psn = require('../app/js/psn.js');

var DAY = 24 * 60 * 60 * 1000;
var NOW = 1760000000000;

function fakeStorage(initial) {
  var data = initial || {};
  return {
    data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); }
  };
}

// http falso: la TV ya no debe hacer peticiones a Sony (ver psn.js).
function noHttp() {
  var f = { calls: [] };
  f.request = function (opts) { f.calls.push(opts); throw new Error('petición inesperada: ' + opts.url); };
  return f;
}

function clock() { return NOW; }

function title(i, category, playedDay) {
  return {
    titleId: 'T' + i, name: 'Juego ' + i, localizedName: 'Juego ' + i,
    imageUrl: 'https://img/' + i + '.png', category: category,
    lastPlayedDateTime: '2026-10-' + (playedDay < 10 ? '0' : '') + playedDay + 'T10:00:00.000Z',
    concept: { media: { images: [{ type: 'GAMEHUB_COVER_ART', url: 'https://img/cover' + i + '.jpg' }] } }
  };
}

function game(i) {
  return { id: 'T' + i, title: 'Juego ' + i, image: 'https://img/' + i + '.png?w=480', background: 'https://img/cover' + i + '.jpg?w=1920' };
}

function config(extra) {
  var c = { games: [game(1), game(2)], generatedAt: NOW - DAY, authError: false, npssoExpiresAt: NOW + 60 * DAY };
  for (var k in extra) c[k] = extra[k];
  return c;
}

function run(p) {
  var out = null;
  p.recentGames(function (err, games) { out = { err: err, games: games }; });
  assert.ok(out, 'el callback debe llamarse');
  return out;
}

// --- mapGames (lo usa tools/psn-setup.js con la respuesta de gamelist/v2)

test('psn.mapGames: 8 juegos PS4/PS5 mapeados y ordenados por última partida', function () {
  var titles = [];
  for (var i = 1; i <= 10; i++) titles.push(title(i, i === 3 ? 'ps3_game' : (i % 2 ? 'ps5_native_game' : 'ps4_game'), i));
  var games = psn.mapGames(titles);
  assert.strictEqual(games.length, 8);
  assert.deepStrictEqual(games.map(function (g) { return g.id; }), ['T10', 'T9', 'T8', 'T7', 'T6', 'T5', 'T4', 'T2']);
  assert.deepStrictEqual(games[0], game(10));
});

test('psn.mapGames: sin arte apaisado usa el icono como fondo', function () {
  var t = title(1, 'ps5_native_game', 1);
  delete t.concept;
  assert.strictEqual(psn.mapGames([t])[0].background, 'https://img/1.png?w=1920');
});

// --- recentGames en la TV (datos empaquetados en config.local.js)

test('psn: datos empaquetados -> juegos, se guardan en caché y sin peticiones de red', function () {
  var http = noHttp();
  var storage = fakeStorage();
  var p = psn.create(http, storage, clock, config());
  var out = run(p);
  assert.strictEqual(out.err, null);
  assert.deepStrictEqual(out.games, [game(1), game(2)]);
  assert.strictEqual(http.calls.length, 0);
  assert.deepStrictEqual(JSON.parse(storage.data['panel.psn.cache']).games, [game(1), game(2)]);
  assert.deepStrictEqual(p.cached(), [game(1), game(2)]);
});

test('psn: como máximo 8 juegos', function () {
  var many = [];
  for (var i = 1; i <= 12; i++) many.push(game(i));
  var out = run(psn.create(noHttp(), fakeStorage(), clock, config({ games: many })));
  assert.strictEqual(out.games.length, 8);
});

test('psn: sin datos nuevos (fallo en el PC) con caché -> entrega la caché', function () {
  var cached = [{ id: 'C1', title: 'Cacheado', image: 'x', background: 'y' }];
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW - DAY, games: cached }) });
  var out = run(psn.create(noHttp(), storage, clock, config({ games: [] })));
  assert.strictEqual(out.err.code, 'NO_DATA');
  assert.deepStrictEqual(out.games, cached);
});

test('psn: sin configuración -> NO_CONFIG con caché o null', function () {
  var out = run(psn.create(noHttp(), fakeStorage(), clock, null));
  assert.strictEqual(out.err.code, 'NO_CONFIG');
  assert.strictEqual(out.games, null);
});

test('psn: NPSSO rechazado en el PC (authError) -> AUTH_EXPIRED pero con los últimos juegos', function () {
  var out = run(psn.create(noHttp(), fakeStorage(), clock, config({ authError: true })));
  assert.strictEqual(out.err.code, 'AUTH_EXPIRED');
  assert.deepStrictEqual(out.games, [game(1), game(2)]);
});

test('psn: NPSSO que caduca en 3 días -> AUTH_EXPIRED (aviso preventivo) con juegos', function () {
  var out = run(psn.create(noHttp(), fakeStorage(), clock, config({ npssoExpiresAt: NOW + 3 * DAY })));
  assert.strictEqual(out.err.code, 'AUTH_EXPIRED');
  assert.strictEqual(out.games.length, 2);
});

test('psn: datos inválidos -> BAD_RESPONSE, no excepción', function () {
  var cached = [{ id: 'C1', title: 'Cacheado', image: 'x', background: null }];
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW, games: cached }) });
  var out = run(psn.create(noHttp(), storage, clock, config({ games: 'raro' })));
  assert.strictEqual(out.err.code, 'BAD_RESPONSE');
  assert.deepStrictEqual(out.games, cached);

  var out2 = run(psn.create(noHttp(), fakeStorage(), clock, config({ games: [null, { id: 5, title: {} }] })));
  assert.strictEqual(out2.err.code, 'BAD_RESPONSE');
  assert.strictEqual(out2.games, null);
});

test('psn: caché corrupta en storage no rompe nada', function () {
  var storage = fakeStorage({ 'panel.psn.cache': '{no json' });
  var p = psn.create(noHttp(), storage, clock, config());
  assert.strictEqual(p.cached(), null);
  assert.strictEqual(run(p).err, null);
});

// --- servicio del PC (serviceUrl): segunda entrega con datos más nuevos

var URL = 'http://192.168.1.133:8766/psn/games';

function svcHttp(reply) {
  var f = { calls: [] };
  f.request = function (opts, cb) { f.calls.push(opts); cb(reply.err || null, reply.res); };
  return f;
}

function svcRun(http, storage, cfg) {
  var calls = [];
  var p = psn.create(http, storage, clock, cfg);
  p.recentGames(function (err, games) { calls.push({ err: err, games: games }); });
  return { calls: calls, p: p };
}

function body(o) { return { status: 200, text: JSON.stringify(o) }; }

test('psn servicio: datos más nuevos -> cb dos veces, caché actualizada, GET con timeout 3000', function () {
  var fresh = { games: [game(5), game(6), game(7)], generatedAt: NOW, authError: false, npssoExpiresAt: NOW + 60 * DAY };
  var http = svcHttp({ res: body(fresh) });
  var storage = fakeStorage();
  var r = svcRun(http, storage, config({ serviceUrl: URL }));
  assert.strictEqual(http.calls.length, 1);
  assert.strictEqual(http.calls[0].url, URL);
  assert.strictEqual(http.calls[0].method, 'GET');
  assert.strictEqual(http.calls[0].timeout, 3000);
  assert.strictEqual(r.calls.length, 2);
  assert.deepStrictEqual(r.calls[0].games, [game(1), game(2)]);
  assert.strictEqual(r.calls[1].err, null);
  assert.deepStrictEqual(r.calls[1].games, [game(5), game(6), game(7)]);
  assert.deepStrictEqual(JSON.parse(storage.data['panel.psn.cache']).games, [game(5), game(6), game(7)]);
  assert.strictEqual(JSON.parse(storage.data['panel.psn.cache']).generatedAt, NOW);
});

test('psn servicio: datos más viejos -> no se usan', function () {
  var old = { games: [game(9)], generatedAt: NOW - 5 * DAY, authError: false, npssoExpiresAt: NOW + 60 * DAY };
  var storage = fakeStorage();
  var r = svcRun(svcHttp({ res: body(old) }), storage, config({ serviceUrl: URL }));
  assert.strictEqual(r.calls.length, 1);
  assert.deepStrictEqual(JSON.parse(storage.data['panel.psn.cache']).games, [game(1), game(2)]);
});

test('psn servicio: la caché más reciente que lo empaquetado gana y no se pisa', function () {
  var cached = [game(8)];
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW, games: cached, generatedAt: NOW - 1000 }) });
  var r = svcRun(noHttp(), storage, config());
  assert.deepStrictEqual(r.calls[0].games, cached);
  assert.deepStrictEqual(JSON.parse(storage.data['panel.psn.cache']).games, cached);
});

test('psn servicio: fallos (red, 403, 503, JSON roto, forma rara) -> una sola llamada, sin excepción', function () {
  var replies = [
    { err: { code: 'NETWORK' } },
    { res: { status: 403, text: '' } },
    { res: { status: 503, text: '{"error":"NO_CACHE"}' } },
    { res: { status: 200, text: '{no json' } },
    { res: body({ games: 'x', generatedAt: NOW }) },
    { res: body({ games: [], generatedAt: NOW }) },
    { res: body(null) }
  ];
  for (var i = 0; i < replies.length; i++) {
    var r = svcRun(svcHttp(replies[i]), fakeStorage(), config({ serviceUrl: URL }));
    assert.strictEqual(r.calls.length, 1, 'caso ' + i);
  }
});

test('psn servicio: http que lanza -> sin excepción', function () {
  var http = { request: function () { throw new Error('boom'); } };
  assert.strictEqual(svcRun(http, fakeStorage(), config({ serviceUrl: URL })).calls.length, 1);
});

test('psn servicio: sin serviceUrl no hay petición', function () {
  var http = svcHttp({ res: body({}) });
  svcRun(http, fakeStorage(), config());
  assert.strictEqual(http.calls.length, 0);
});

test('psn servicio: authError nuevo del servicio -> AUTH_EXPIRED en la 2ª llamada', function () {
  var s = { games: [game(1), game(2)], generatedAt: NOW - DAY, authError: true, npssoExpiresAt: NOW + 60 * DAY };
  var r = svcRun(svcHttp({ res: body(s) }), fakeStorage(), config({ serviceUrl: URL }));
  assert.strictEqual(r.calls.length, 2);
  assert.strictEqual(r.calls[1].err.code, 'AUTH_EXPIRED');
});

// --- Task 6d: horas jugadas, % de trofeos y perfil

test('psn: playMinutes y trophyPercent válidos pasan; inválidos se descartan', function () {
  var g1 = game(1); g1.playMinutes = 13736; g1.trophyPercent = 63;
  var g2 = game(2); g2.playMinutes = -3; g2.trophyPercent = 140;
  var g3 = game(3); g3.playMinutes = '50'; g3.trophyPercent = 12.5;
  var g4 = game(4); g4.playMinutes = 0; g4.trophyPercent = 0; g4.extra = 'no';
  var out = run(psn.create(noHttp(), fakeStorage(), clock, config({ games: [g1, g2, g3, g4] })));
  assert.strictEqual(out.err, null);
  assert.deepStrictEqual(out.games[0], g1);
  assert.deepStrictEqual(out.games[1], game(2));
  assert.deepStrictEqual(out.games[2], game(3));
  var e4 = game(4); e4.playMinutes = 0; e4.trophyPercent = 0;
  assert.deepStrictEqual(out.games[3], e4);
});

function runP(p) {
  var out = null;
  p.recentGames(function (err, games, profile) { out = { err: err, games: games, profile: profile }; });
  return out;
}

test('psn: profile válido se entrega como 3er argumento y se guarda en caché', function () {
  var storage = fakeStorage();
  var out = runP(psn.create(noHttp(), storage, clock, config({ profile: { level: 312, platinum: 12, token: 'X' } })));
  assert.deepStrictEqual(out.profile, { level: 312, platinum: 12 });
  assert.deepStrictEqual(JSON.parse(storage.data['panel.psn.cache']).profile, { level: 312, platinum: 12 });
});

test('psn: profile inválido o ausente -> null; campos sueltos inválidos se descartan', function () {
  assert.strictEqual(runP(psn.create(noHttp(), fakeStorage(), clock, config())).profile, null);
  assert.strictEqual(runP(psn.create(noHttp(), fakeStorage(), clock, config({ profile: 'x' }))).profile, null);
  assert.strictEqual(runP(psn.create(noHttp(), fakeStorage(), clock, config({ profile: { level: -1, platinum: 'a' } }))).profile, null);
  assert.deepStrictEqual(runP(psn.create(noHttp(), fakeStorage(), clock, config({ profile: { level: 3.5, platinum: 2 } }))).profile, { platinum: 2 });
});

test('psn: la caché más reciente aporta su profile', function () {
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW, games: [game(8)], generatedAt: NOW - 1000, profile: { level: 9, platinum: 1 } }) });
  var out = runP(psn.create(noHttp(), storage, clock, config()));
  assert.deepStrictEqual(out.profile, { level: 9, platinum: 1 });
});

test('psn servicio: profile y campos por juego del servicio llegan en la 2ª llamada', function () {
  var g = game(5); g.playMinutes = 120; g.trophyPercent = 7;
  var fresh = { games: [g], generatedAt: NOW, authError: false, npssoExpiresAt: NOW + 60 * DAY, profile: { level: 400, platinum: 20 } };
  var calls = [];
  var p = psn.create(svcHttp({ res: body(fresh) }), fakeStorage(), clock, config({ serviceUrl: URL }));
  p.recentGames(function (err, games, profile) { calls.push({ games: games, profile: profile }); });
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[1].games, [g]);
  assert.deepStrictEqual(calls[1].profile, { level: 400, platinum: 20 });
});

test('psn: guardar datos sin profile no borra el profile de la caché (empaquetado)', function () {
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW, games: [game(8)], generatedAt: NOW - 5 * DAY, profile: { level: 9, platinum: 1 } }) });
  var out = runP(psn.create(noHttp(), storage, clock, config()));
  assert.deepStrictEqual(out.profile, { level: 9, platinum: 1 });
  var saved = JSON.parse(storage.data['panel.psn.cache']);
  assert.deepStrictEqual(saved.games, [game(1), game(2)]);
  assert.deepStrictEqual(saved.profile, { level: 9, platinum: 1 });
});

test('psn servicio: respuesta sin profile no borra el profile de la caché', function () {
  var fresh = { games: [game(5)], generatedAt: NOW, authError: false, npssoExpiresAt: NOW + 60 * DAY };
  var storage = fakeStorage();
  var calls = [];
  var p = psn.create(svcHttp({ res: body(fresh) }), storage, clock, config({ serviceUrl: URL, profile: { level: 312, platinum: 12 } }));
  p.recentGames(function (err, games, profile) { calls.push({ games: games, profile: profile }); });
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[1].profile, { level: 312, platinum: 12 });
  var saved = JSON.parse(storage.data['panel.psn.cache']);
  assert.deepStrictEqual(saved.games, [game(5)]);
  assert.deepStrictEqual(saved.profile, { level: 312, platinum: 12 });
});
