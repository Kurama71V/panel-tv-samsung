var test = require('node:test');
var assert = require('node:assert');
var youtube = require('../app/js/youtube.js');

var NOW = 1760000000000;
var DAY = 24 * 60 * 60 * 1000;

function fakeStorage(initial) {
  var data = initial || {};
  return {
    data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

// http falso: routes = [{ match: substring de la url, reply: function(opts) -> {status,text} | {err} }]
function fakeHttp(routes) {
  var f = { calls: [] };
  f.request = function (opts, cb) {
    f.calls.push(opts);
    for (var i = 0; i < routes.length; i++) {
      if (opts.url.indexOf(routes[i].match) !== -1) {
        var r = routes[i].reply(opts);
        if (r.err) cb(r.err); else cb(null, r);
        return;
      }
    }
    cb({ code: 'NETWORK' });
  };
  return f;
}

function json(status, obj) { return { status: status, text: JSON.stringify(obj) }; }
var CFG = { clientId: 'cid', clientSecret: 'sec' };
function clock() { return NOW; }

function tokens(exp, refresh) {
  return JSON.stringify({ access_token: 'AT', refresh_token: refresh === undefined ? 'RT' : refresh, expiresAt: exp });
}

function feed(channel, entries) {
  var s = '<feed><title>' + channel + '</title>';
  for (var i = 0; i < entries.length; i++) {
    s += '<entry><yt:videoId>' + entries[i][0] + '</yt:videoId><title>T' + entries[i][0] +
      '</title><published>' + entries[i][1] + '</published></entry>';
  }
  return s + '</feed>';
}

function subs(ids) {
  var items = [];
  for (var i = 0; i < ids.length; i++) items.push({ snippet: { resourceId: { channelId: ids[i] } } });
  return json(200, { items: items });
}

function countCalls(http, part) {
  var n = 0;
  for (var j = 0; j < http.calls.length; j++) if (http.calls[j].url.indexOf(part) !== -1) n++;
  return n;
}

test('status: sin tokens needs_login, con refresh_token ready', function () {
  var st = fakeStorage();
  var y = youtube.create(fakeHttp([]), st, clock, CFG);
  assert.strictEqual(y.status(), 'needs_login');
  st.setItem('panel.youtube.tokens', tokens(NOW + 1000));
  assert.strictEqual(y.status(), 'ready');
});

test('sin config de Google: needs_login y latestVideos falla con NO_CONFIG', function () {
  var y = youtube.create(fakeHttp([]), fakeStorage(), clock, null);
  assert.strictEqual(y.status(), 'needs_login');
  y.latestVideos(function (err, v) { assert.strictEqual(err.code, 'NO_CONFIG'); assert.strictEqual(v, null); });
});

test('startLogin pide el código y devuelve userCode y URL', function () {
  var http = fakeHttp([{ match: '/device/code', reply: function () {
    return json(200, { device_code: 'DC', user_code: 'ABCD-EFGH', verification_url: 'https://www.google.com/device', interval: 5, expires_in: 1800 });
  } }]);
  var y = youtube.create(http, fakeStorage(), clock, CFG);
  var got;
  y.startLogin(function (err, r) { got = [err, r]; });
  assert.strictEqual(got[0], null);
  assert.deepStrictEqual(got[1], { userCode: 'ABCD-EFGH', verificationUrl: 'https://www.google.com/device' });
  assert.strictEqual(http.calls[0].method, 'POST');
  assert.ok(http.calls[0].body.indexOf('client_id=cid') !== -1);
  assert.ok(http.calls[0].body.indexOf('scope=' + encodeURIComponent('https://www.googleapis.com/auth/youtube.readonly')) !== -1);
  assert.strictEqual(y.pollInterval(), 5000);
});

test('pollLogin: pendiente, slow_down sube el intervalo, éxito guarda tokens', function () {
  var step = 0;
  var http = fakeHttp([
    { match: '/device/code', reply: function () { return json(200, { device_code: 'DC', user_code: 'U', verification_url: 'u', interval: 5, expires_in: 1800 }); } },
    { match: '/token', reply: function (opts) {
      step++;
      assert.ok(opts.body.indexOf('device_code=DC') !== -1);
      assert.ok(opts.body.indexOf('client_secret=sec') !== -1);
      if (step === 1) return json(428, { error: 'authorization_pending' });
      if (step === 2) return json(403, { error: 'slow_down' });
      return json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
    } }
  ]);
  var st = fakeStorage();
  var y = youtube.create(http, st, clock, CFG);
  y.startLogin(function () {});
  var res = [];
  y.pollLogin(function (e, d) { res.push([e, d]); });
  assert.deepStrictEqual(res[0], [null, false]);
  y.pollLogin(function (e, d) { res.push([e, d]); });
  assert.deepStrictEqual(res[1], [null, false]);
  assert.strictEqual(y.pollInterval(), 10000);
  assert.strictEqual(y.status(), 'needs_login');
  y.pollLogin(function (e, d) { res.push([e, d]); });
  assert.deepStrictEqual(res[2], [null, true]);
  assert.strictEqual(y.status(), 'ready');
  var t = JSON.parse(st.data['panel.youtube.tokens']);
  assert.strictEqual(t.refresh_token, 'RT');
  assert.strictEqual(t.expiresAt, NOW + 3600 * 1000);
});

test('pollLogin: acceso denegado o sin login iniciado devuelve error', function () {
  var http = fakeHttp([
    { match: '/device/code', reply: function () { return json(200, { device_code: 'DC', user_code: 'U', verification_url: 'u', interval: 5, expires_in: 1800 }); } },
    { match: '/token', reply: function () { return json(400, { error: 'access_denied' }); } }
  ]);
  var y = youtube.create(http, fakeStorage(), clock, CFG);
  y.startLogin(function () {});
  var got;
  y.pollLogin(function (e, d) { got = [e, d]; });
  assert.strictEqual(got[0].code, 'DENIED');
  var y2 = youtube.create(fakeHttp([]), fakeStorage(), clock, CFG);
  y2.pollLogin(function (e) { got = e; });
  assert.strictEqual(got.code, 'NO_LOGIN');
});

test('latestVideos mezcla canales y ordena por fecha desc', function () {
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW + 3600000) });
  var http = fakeHttp([
    { match: '/subscriptions', reply: function (o) {
      assert.strictEqual(o.headers.Authorization, 'Bearer AT');
      return subs(['UC1', 'UC2']);
    } },
    { match: 'channel_id=UC1', reply: function () { return { status: 200, text: feed('Uno', [['a', '2026-10-10T00:00:00+00:00'], ['c', '2026-10-14T00:00:00+00:00']]) }; } },
    { match: 'channel_id=UC2', reply: function () { return { status: 200, text: feed('Dos', [['b', '2026-10-12T00:00:00+00:00'], ['d', '2026-10-01T00:00:00+00:00']]) }; } }
  ]);
  var y = youtube.create(http, st, clock, CFG);
  var got;
  y.latestVideos(function (e, v) { got = [e, v]; });
  assert.strictEqual(got[0], null);
  var ids = [];
  for (var i = 0; i < got[1].length; i++) ids.push(got[1][i].videoId);
  assert.deepStrictEqual(ids, ['c', 'b', 'a', 'd']);
  assert.strictEqual(got[1][0].channel, 'Uno');
  assert.strictEqual(got[1][0].image, 'https://i.ytimg.com/vi/c/mqdefault.jpg');
  assert.ok(st.data['panel.youtube.cache']);
});

test('latestVideos limita a 15 canales y 10 vídeos', function () {
  var ids = [];
  for (var i = 0; i < 20; i++) ids.push('UC' + i);
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW + 3600000) });
  var http = fakeHttp([
    { match: '/subscriptions', reply: function () { return subs(ids); } },
    { match: 'channel_id=', reply: function (o) {
      var n = Number(o.url.split('UC')[1]);
      var e = [];
      for (var k = 0; k < 3; k++) e.push(['v' + n + '_' + k, '2026-10-' + (10 + k) + 'T0' + (n % 10) + ':00:00+00:00']);
      return { status: 200, text: feed('C' + n, e) };
    } }
  ]);
  var y = youtube.create(http, st, clock, CFG);
  var got;
  y.latestVideos(function (e, v) { got = v; });
  assert.strictEqual(countCalls(http, 'feeds/videos'), 15);
  assert.strictEqual(got.length, 10);
});

test('lista de canales en caché 24 h: no se vuelve a pedir', function () {
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW + 3600000 * 100) });
  var http = fakeHttp([
    { match: '/subscriptions', reply: function () { return subs(['UC1']); } },
    { match: 'channel_id=UC1', reply: function () { return { status: 200, text: feed('Uno', [['a', '2026-10-10T00:00:00+00:00']]) }; } }
  ]);
  youtube.create(http, st, clock, CFG).latestVideos(function () {});
  youtube.create(http, st, function () { return NOW + DAY - 1000; }, CFG).latestVideos(function () {});
  assert.strictEqual(countCalls(http, '/subscriptions'), 1);
  youtube.create(http, st, function () { return NOW + DAY + 1000; }, CFG).latestVideos(function () {});
  assert.strictEqual(countCalls(http, '/subscriptions'), 2);
});

test('token caducado: usa refresh y guarda el nuevo access token', function () {
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW - 1000) });
  var http = fakeHttp([
    { match: '/token', reply: function (o) {
      assert.ok(o.body.indexOf('grant_type=refresh_token') !== -1);
      assert.ok(o.body.indexOf('refresh_token=RT') !== -1);
      return json(200, { access_token: 'AT2', expires_in: 3600 });
    } },
    { match: '/subscriptions', reply: function (o) {
      assert.strictEqual(o.headers.Authorization, 'Bearer AT2');
      return subs(['UC1']);
    } },
    { match: 'channel_id=UC1', reply: function () { return { status: 200, text: feed('Uno', [['a', '2026-10-10T00:00:00+00:00']]) }; } }
  ]);
  var y = youtube.create(http, st, clock, CFG);
  var got;
  y.latestVideos(function (e, v) { got = [e, v]; });
  assert.strictEqual(got[0], null);
  assert.strictEqual(got[1].length, 1);
  var t = JSON.parse(st.data['panel.youtube.tokens']);
  assert.strictEqual(t.access_token, 'AT2');
  assert.strictEqual(t.refresh_token, 'RT');
});

test('refresh rechazado: status() pasa a needs_login', function () {
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW - 1000) });
  var http = fakeHttp([{ match: '/token', reply: function () { return json(400, { error: 'invalid_grant' }); } }]);
  var y = youtube.create(http, st, clock, CFG);
  var got;
  y.latestVideos(function (e, v) { got = [e, v]; });
  assert.strictEqual(got[0].code, 'AUTH_EXPIRED');
  assert.strictEqual(y.status(), 'needs_login');
});

test('refresh sin red: se conservan los tokens y se devuelve la caché', function () {
  var cache = { at: NOW - 1000, videos: [{ videoId: 'x', title: 'X', channel: 'C', image: 'i', publishedAt: '2026-10-01T00:00:00+00:00' }] };
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW - 1000), 'panel.youtube.cache': JSON.stringify(cache) });
  var y = youtube.create(fakeHttp([]), st, clock, CFG);
  var got;
  y.latestVideos(function (e, v) { got = [e, v]; });
  assert.strictEqual(got[0].code, 'NETWORK');
  assert.strictEqual(got[1].length, 1);
  assert.strictEqual(y.status(), 'ready');
});

test('red caída: devuelve error y la caché de vídeos', function () {
  var cache = { at: NOW - 1000, videos: [{ videoId: 'x', title: 'X', channel: 'C', image: 'i', publishedAt: '2026-10-01T00:00:00+00:00' }] };
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW + 3600000), 'panel.youtube.cache': JSON.stringify(cache) });
  var y = youtube.create(fakeHttp([]), st, clock, CFG);
  assert.strictEqual(y.cached().length, 1);
  var got;
  y.latestVideos(function (e, v) { got = [e, v]; });
  assert.strictEqual(got[0].code, 'NETWORK');
  assert.strictEqual(got[1][0].videoId, 'x');
});

test('un canal que falla no rompe el resto', function () {
  var st = fakeStorage({ 'panel.youtube.tokens': tokens(NOW + 3600000) });
  var http = fakeHttp([
    { match: '/subscriptions', reply: function () { return subs(['UC1', 'UC2']); } },
    { match: 'channel_id=UC1', reply: function () { return { status: 404, text: '' }; } },
    { match: 'channel_id=UC2', reply: function () { return { status: 200, text: feed('Dos', [['b', '2026-10-12T00:00:00+00:00']]) }; } }
  ]);
  var y = youtube.create(http, st, clock, CFG);
  var got;
  y.latestVideos(function (e, v) { got = [e, v]; });
  assert.strictEqual(got[0], null);
  assert.strictEqual(got[1].length, 1);
});
