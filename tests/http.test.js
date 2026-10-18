var test = require('node:test');
var assert = require('node:assert');

var http = require('../app/js/http.js');

// XMLHttpRequest falso: registra la petición y deja que el test dispare el resultado.
function fakeXhrClass(log) {
  function X() {
    this.headers = {};
    this.readyState = 0;
    log.push(this);
  }
  X.prototype.open = function (method, url) { this.method = method; this.url = url; };
  X.prototype.setRequestHeader = function (k, v) { this.headers[k] = v; };
  X.prototype.send = function (body) { this.body = body; };
  return X;
}

test('http: envía método, url, cabeceras y cuerpo y devuelve status y texto', function () {
  var log = [];
  var request = http.create(fakeXhrClass(log));
  var got = null;
  request({ method: 'POST', url: 'https://x/y', headers: { 'A': '1' }, body: 'k=v' }, function (err, res) {
    got = { err: err, res: res };
  });
  var x = log[0];
  assert.strictEqual(x.method, 'POST');
  assert.strictEqual(x.url, 'https://x/y');
  assert.deepStrictEqual(x.headers, { 'A': '1' });
  assert.strictEqual(x.body, 'k=v');
  x.status = 200; x.responseText = '{"a":1}';
  x.onload();
  assert.deepStrictEqual(got, { err: null, res: { status: 200, text: '{"a":1}' } });
});

test('http: GET por defecto y body null', function () {
  var log = [];
  http.create(fakeXhrClass(log))({ url: 'https://x' }, function () {});
  assert.strictEqual(log[0].method, 'GET');
  assert.strictEqual(log[0].body, null);
});

test('http: error de red y timeout -> err NETWORK, una sola llamada', function () {
  var log = [];
  var request = http.create(fakeXhrClass(log));
  var calls = [];
  request({ url: 'https://x' }, function (err, res) { calls.push(err); });
  log[0].onerror();
  log[0].ontimeout();
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].code, 'NETWORK');

  var calls2 = [];
  request({ url: 'https://x' }, function (err) { calls2.push(err); });
  log[1].ontimeout();
  assert.strictEqual(calls2[0].code, 'NETWORK');
});

test('http: status 0 cuenta como error de red', function () {
  var log = [];
  var got;
  http.create(fakeXhrClass(log))({ url: 'https://x' }, function (err) { got = err; });
  log[0].status = 0; log[0].responseText = '';
  log[0].onload();
  assert.strictEqual(got.code, 'NETWORK');
});

test('http: si open lanza, devuelve error sin excepción', function () {
  function Bad() {}
  Bad.prototype.open = function () { throw new Error('no'); };
  var got;
  http.create(Bad)({ url: 'x' }, function (err) { got = err; });
  assert.strictEqual(got.code, 'NETWORK');
});

test('http: opts.timeout configura xhr.timeout (por defecto 15000)', function () {
  var log = [];
  var request = http.create(fakeXhrClass(log));
  request({ url: 'https://x', timeout: 3000 }, function () {});
  request({ url: 'https://x' }, function () {});
  assert.strictEqual(log[0].timeout, 3000);
  assert.strictEqual(log[1].timeout, 15000);
});
