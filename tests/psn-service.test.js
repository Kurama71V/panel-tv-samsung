var test = require('node:test');
var assert = require('node:assert');

var svc = require('../tools/psn-service.js');

function fakeRes() {
  var r = { headers: {}, status: null, body: null };
  r.writeHead = function (s, h) { r.status = s; for (var k in h) r.headers[k.toLowerCase()] = h[k]; };
  r.end = function (b) { r.body = b; };
  return r;
}

function call(cache, req) {
  var handler = svc.createHandler({ readCache: function () { return cache; }, now: function () { return 1; } });
  var res = fakeRes();
  handler(req, res);
  return res;
}

function get(url, ip) {
  return { method: 'GET', url: url, socket: { remoteAddress: ip || '192.168.1.128' } };
}

var CACHE = { games: [{ id: 'T1', title: 'A' }], generatedAt: 5, authError: false, npssoExpiresAt: 9 };

test('isLanAddress', function () {
  var yes = ['192.168.1.128', '::ffff:192.168.1.128', '127.0.0.1', '::1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '::ffff:10.0.0.5'];
  var no = ['8.8.8.8', '172.32.0.1', '172.15.0.1', '::ffff:8.8.8.8', '', undefined, 'abc'];
  yes.forEach(function (ip) { assert.strictEqual(svc.isLanAddress(ip), true, ip); });
  no.forEach(function (ip) { assert.strictEqual(svc.isLanAddress(ip), false, String(ip)); });
});

test('GET /psn/games con caché -> 200 solo con las 4 claves y cabeceras', function () {
  var res = call(CACHE, get('/psn/games'));
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(Object.keys(JSON.parse(res.body)).sort(), ['authError', 'games', 'generatedAt', 'npssoExpiresAt']);
  assert.strictEqual(res.headers['access-control-allow-origin'], '*');
  assert.strictEqual(res.headers['cache-control'], 'no-store');
});

test('un campo extra (refreshToken) de la caché no sale', function () {
  var res = call({ games: [], generatedAt: 1, refreshToken: 'SECRETO', accessToken: 'X' }, get('/psn/games'));
  assert.strictEqual(res.status, 200);
  assert.ok(res.body.indexOf('SECRETO') === -1 && res.body.indexOf('refreshToken') === -1);
});

test('sin caché -> 503 NO_CACHE', function () {
  var res = call(null, get('/psn/games'));
  assert.strictEqual(res.status, 503);
  assert.deepStrictEqual(JSON.parse(res.body), { error: 'NO_CACHE' });
});

test('IP no LAN -> 403', function () {
  assert.strictEqual(call(CACHE, get('/psn/games', '8.8.8.8')).status, 403);
});

test('POST u otra ruta -> 404', function () {
  assert.strictEqual(call(CACHE, { method: 'POST', url: '/psn/games', socket: { remoteAddress: '127.0.0.1' } }).status, 404);
  assert.strictEqual(call(CACHE, get('/otra')).status, 404);
});
