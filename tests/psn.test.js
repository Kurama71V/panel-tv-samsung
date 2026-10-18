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

// http falso: responde en orden con `responses` ({status, text} o {err}). Registra peticiones.
function fakeHttp(responses) {
  var f = { calls: [] };
  f.request = function (opts, cb) {
    f.calls.push(opts);
    var r = responses.shift();
    if (!r) throw new Error('petición inesperada: ' + opts.url);
    if (r.err) cb(r.err); else cb(null, r);
  };
  return f;
}

function config(expiresInDays) {
  return { refreshToken: 'RT-config', refreshTokenExpiresAt: NOW + expiresInDays * DAY };
}

function tokenOk(extra) {
  var body = { access_token: 'AT-1', expires_in: 3599, token_type: 'bearer', refresh_token: 'RT-new', refresh_token_expires_in: 864000 };
  for (var k in extra) body[k] = extra[k];
  return { status: 200, text: JSON.stringify(body) };
}

function title(i, category, playedDay) {
  return {
    titleId: 'T' + i, name: 'Juego ' + i, localizedName: 'Juego ' + i,
    imageUrl: 'https://img/' + i + '.png', category: category,
    lastPlayedDateTime: '2026-10-' + (playedDay < 10 ? '0' : '') + playedDay + 'T10:00:00.000Z',
    concept: { media: { images: [{ type: 'GAMEHUB_COVER_ART', url: 'https://img/cover' + i + '.jpg' }] } }
  };
}

function listOk(titles) {
  return { status: 200, text: JSON.stringify({ titles: titles, totalItemCount: titles.length }) };
}

function run(p) {
  var out = null;
  p.recentGames(function (err, games) { out = { err: err, games: games }; });
  assert.ok(out, 'el callback debe llamarse');
  return out;
}

test('psn: refresh OK + lista -> 8 juegos PS4/PS5 mapeados y ordenados', function () {
  var titles = [];
  for (var i = 1; i <= 10; i++) titles.push(title(i, i === 3 ? 'ps3_game' : (i % 2 ? 'ps5_native_game' : 'ps4_game'), i));
  var http = fakeHttp([tokenOk(), listOk(titles)]);
  var storage = fakeStorage();
  var p = psn.create(http, storage, function () { return NOW; }, config(9));
  var out = run(p);
  assert.strictEqual(out.err, null);
  assert.strictEqual(out.games.length, 8);
  // Orden de última partida: el día 10 primero; el 3 (PS3) no aparece.
  var ids = out.games.map(function (g) { return g.id; });
  assert.deepStrictEqual(ids, ['T10', 'T9', 'T8', 'T7', 'T6', 'T5', 'T4', 'T2']);
  assert.strictEqual(out.games[0].title, 'Juego 10');
  assert.strictEqual(out.games[0].image, 'https://img/10.png?w=480');
  assert.strictEqual(out.games[0].background, 'https://img/cover10.jpg?w=1920');

  // Petición de refresco: endpoint y credenciales de psn-api.
  var tok = http.calls[0];
  assert.strictEqual(tok.method, 'POST');
  assert.strictEqual(tok.url, 'https://ca.account.sony.com/api/authz/v3/oauth/token');
  assert.strictEqual(tok.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.ok(/^Basic /.test(tok.headers.Authorization));
  assert.ok(tok.body.indexOf('grant_type=refresh_token') !== -1);
  assert.ok(tok.body.indexOf('refresh_token=RT-config') !== -1);
  // Petición de juegos con el access token nuevo.
  var list = http.calls[1];
  assert.strictEqual(list.method, 'GET');
  assert.ok(list.url.indexOf('https://m.np.playstation.com/api/gamelist/v2/users/me/titles?') === 0);
  assert.strictEqual(list.headers.Authorization, 'Bearer AT-1');

  // Guarda el refresh token nuevo y la caché.
  var auth = JSON.parse(storage.data['panel.psn.auth']);
  assert.strictEqual(auth.refreshToken, 'RT-new');
  assert.strictEqual(auth.refreshTokenExpiresAt, NOW + 864000 * 1000);
  var cache = JSON.parse(storage.data['panel.psn.cache']);
  assert.strictEqual(cache.games.length, 8);
  assert.deepStrictEqual(p.cached(), out.games);
});

test('psn: reutiliza el access token guardado mientras no caduque', function () {
  var storage = fakeStorage();
  var t = NOW;
  var clock = function () { return t; };
  var http = fakeHttp([tokenOk(), listOk([title(1, 'ps5_native_game', 1)]), listOk([title(2, 'ps5_native_game', 2)])]);
  run(psn.create(http, storage, clock, config(9)));
  t = NOW + 10 * 60 * 1000;
  var out = run(psn.create(http, storage, clock, config(9)));
  assert.strictEqual(http.calls.length, 3);
  assert.strictEqual(http.calls[2].headers.Authorization, 'Bearer AT-1');
  assert.strictEqual(out.games[0].id, 'T2');
});

test('psn: red caída con caché -> entrega la caché', function () {
  var cached = [{ id: 'C1', title: 'Cacheado', image: 'x', background: 'y' }];
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW - DAY, games: cached }) });
  var http = fakeHttp([{ err: { code: 'NETWORK' } }]);
  var out = run(psn.create(http, storage, function () { return NOW; }, config(9)));
  assert.ok(out.err);
  assert.strictEqual(out.err.code, 'NETWORK');
  assert.deepStrictEqual(out.games, cached);
});

test('psn: red caída sin caché -> error y sin juegos', function () {
  var http = fakeHttp([{ err: { code: 'NETWORK' } }]);
  var out = run(psn.create(http, fakeStorage(), function () { return NOW; }, config(9)));
  assert.strictEqual(out.err.code, 'NETWORK');
  assert.strictEqual(out.games, null);
});

test('psn: refresh 400 -> AUTH_EXPIRED', function () {
  var http = fakeHttp([{ status: 400, text: '{"error":"invalid_grant"}' }]);
  var out = run(psn.create(http, fakeStorage(), function () { return NOW; }, config(9)));
  assert.strictEqual(out.err.code, 'AUTH_EXPIRED');
});

test('psn: refresh 401 -> AUTH_EXPIRED', function () {
  var http = fakeHttp([{ status: 401, text: '' }]);
  var out = run(psn.create(http, fakeStorage(), function () { return NOW; }, config(9)));
  assert.strictEqual(out.err.code, 'AUTH_EXPIRED');
});

test('psn: refresh token que caduca en 3 días -> AUTH_EXPIRED sin llamada de red', function () {
  var http = fakeHttp([]);
  var out = run(psn.create(http, fakeStorage(), function () { return NOW; }, config(3)));
  assert.strictEqual(out.err.code, 'AUTH_EXPIRED');
  assert.strictEqual(http.calls.length, 0);
});

test('psn: sin configuración -> NO_CONFIG sin red', function () {
  var http = fakeHttp([]);
  var out = run(psn.create(http, fakeStorage(), function () { return NOW; }, null));
  assert.strictEqual(out.err.code, 'NO_CONFIG');
  assert.strictEqual(http.calls.length, 0);
});

test('psn: respuesta JSON inválida -> error, no excepción', function () {
  var http = fakeHttp([{ status: 200, text: '<html>no es json' }]);
  var out = run(psn.create(http, fakeStorage(), function () { return NOW; }, config(9)));
  assert.strictEqual(out.err.code, 'BAD_RESPONSE');

  var http2 = fakeHttp([tokenOk(), { status: 200, text: '{"titles": 5' }]);
  var out2 = run(psn.create(http2, fakeStorage(), function () { return NOW; }, config(9)));
  assert.strictEqual(out2.err.code, 'BAD_RESPONSE');

  var http3 = fakeHttp([tokenOk(), { status: 200, text: '{"titles": "raro"}' }]);
  var out3 = run(psn.create(http3, fakeStorage(), function () { return NOW; }, config(9)));
  assert.strictEqual(out3.err.code, 'BAD_RESPONSE');
});

test('psn: access token guardado rechazado (401) -> refresca una vez y reintenta', function () {
  var storage = fakeStorage({ 'panel.psn.auth': JSON.stringify({
    refreshToken: 'RT-config', refreshTokenExpiresAt: NOW + 9 * DAY,
    accessToken: 'AT-old', accessTokenExpiresAt: NOW + 30 * 60 * 1000 }) });
  var http = fakeHttp([{ status: 401, text: '' }, tokenOk(), listOk([title(1, 'ps4_game', 1)])]);
  var out = run(psn.create(http, storage, function () { return NOW; }, config(9)));
  assert.strictEqual(out.err, null);
  assert.strictEqual(out.games.length, 1);
  assert.strictEqual(http.calls[0].headers.Authorization, 'Bearer AT-old');
  assert.strictEqual(http.calls[2].headers.Authorization, 'Bearer AT-1');
});

test('psn: un refresh token de config más nuevo sustituye al guardado', function () {
  var storage = fakeStorage({ 'panel.psn.auth': JSON.stringify({
    refreshToken: 'RT-old', refreshTokenExpiresAt: NOW + 8 * DAY,
    accessToken: 'AT-old', accessTokenExpiresAt: NOW + 30 * 60 * 1000 }) });
  var http = fakeHttp([tokenOk(), listOk([])]);
  run(psn.create(http, storage, function () { return NOW; }, config(10)));
  assert.ok(http.calls[0].body.indexOf('refresh_token=RT-config') !== -1);
});

test('psn: un error HTTP de la lista (500) -> error con caché', function () {
  var cached = [{ id: 'C1', title: 'Cacheado', image: 'x' }];
  var storage = fakeStorage({ 'panel.psn.cache': JSON.stringify({ at: NOW, games: cached }) });
  var http = fakeHttp([tokenOk(), { status: 500, text: 'x' }]);
  var out = run(psn.create(http, storage, function () { return NOW; }, config(9)));
  assert.strictEqual(out.err.code, 'HTTP');
  assert.deepStrictEqual(out.games, cached);
});
