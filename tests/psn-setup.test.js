var test = require('node:test');
var assert = require('node:assert');

var setup = require('../tools/psn-setup.js');

test('parsePlayDuration: ISO-8601 -> minutos', function () {
  assert.strictEqual(setup.parsePlayDuration('PT228H56M33S'), 13736);
  assert.strictEqual(setup.parsePlayDuration('PT45M'), 45);
  assert.strictEqual(setup.parsePlayDuration('PT2H'), 120);
  assert.strictEqual(setup.parsePlayDuration('PT30S'), 0);
  assert.strictEqual(setup.parsePlayDuration('P1DT2H'), 1560);
});

test('parsePlayDuration: basura -> null', function () {
  ['', 'basura', 'PT', 'P', null, undefined, 5, {}, 'PTxH', '228H'].forEach(function (v) {
    assert.strictEqual(setup.parsePlayDuration(v), null, String(v));
  });
});

test('addPlayMinutes: empareja por titleId y omite duraciones inválidas', function () {
  var games = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  var titles = [{ titleId: 'A', playDuration: 'PT2H' }, { titleId: 'B', playDuration: 'raro' }];
  assert.deepStrictEqual(setup.addPlayMinutes(games, titles), [{ id: 'A', playMinutes: 120 }, { id: 'B' }, { id: 'C' }]);
  assert.deepStrictEqual(setup.addPlayMinutes(games, null), games);
});

test('addTrophyPercent: usa progress del trophyTitle de cada npTitleId', function () {
  var games = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  var resp = { titles: [
    { npTitleId: 'A', trophyTitles: [{ npCommunicationId: 'NPWR1', progress: 63 }] },
    { npTitleId: 'B', trophyTitles: [] },
    { npTitleId: 'C', trophyTitles: [{ progress: 'x' }] }
  ] };
  assert.deepStrictEqual(setup.addTrophyPercent(games, resp), [{ id: 'A', trophyPercent: 63 }, { id: 'B' }, { id: 'C' }]);
  assert.deepStrictEqual(setup.addTrophyPercent(games, null), games);
});

test('profileFrom: trophyLevel (string) y platinos', function () {
  assert.deepStrictEqual(setup.profileFrom({ accountId: '1', trophyLevel: '312', earnedTrophies: { platinum: 12, gold: 3 } }), { level: 312, platinum: 12 });
  assert.deepStrictEqual(setup.profileFrom({ trophyLevel: 'x', earnedTrophies: { platinum: 2 } }), { platinum: 2 });
  assert.strictEqual(setup.profileFrom({}), null);
  assert.strictEqual(setup.profileFrom(null), null);
});

test('addTrophyPercent: con varios sets de trofeos usa el progress máximo', function () {
  var games = [{ id: 'KH' }];
  var resp = { titles: [
    { npTitleId: 'KH', trophyTitles: [{ progress: 4 }, { progress: 'x' }, { progress: 87.6 }, { progress: 30 }] }
  ] };
  assert.deepStrictEqual(setup.addTrophyPercent(games, resp), [{ id: 'KH', trophyPercent: 88 }]);
});

test('trophyTitleIds: los 5 primeros juegos con imagen (los que pinta recentStrip)', function () {
  var games = [
    { id: 'A', image: 'a' }, { id: 'B', image: null }, { id: 'C', image: 'c' }, { id: 'D', image: '' },
    { id: 'E', image: 'e' }, { id: 'F', image: 'f' }, { id: 'G', image: 'g' }, { id: 'H', image: 'h' }
  ];
  assert.deepStrictEqual(setup.trophyTitleIds(games), ['A', 'C', 'E', 'F', 'G']);
  assert.deepStrictEqual(setup.trophyTitleIds([]), []);
});

test('refreshWithFallback: refresh token válido -> no renueva', async function () {
  var renewed = 0;
  var r = await setup.refreshWithFallback({ refreshToken: 'viejo' }, {
    exchange: async function (rt) { return { accessToken: 'at-' + rt }; },
    renew: async function () { renewed++; return { refreshToken: 'nuevo' }; }
  });
  assert.strictEqual(renewed, 0);
  assert.strictEqual(r.tokens.accessToken, 'at-viejo');
  assert.strictEqual(r.saved.refreshToken, 'viejo');
});

test('refreshWithFallback: refresh token revocado -> renueva con NPSSO una vez', async function () {
  var renewed = 0;
  var r = await setup.refreshWithFallback({ refreshToken: 'viejo' }, {
    exchange: async function (rt) { return rt === 'nuevo' ? { accessToken: 'at-nuevo' } : {}; },
    renew: async function () { renewed++; return { refreshToken: 'nuevo', fresh: true }; }
  });
  assert.strictEqual(renewed, 1);
  assert.strictEqual(r.tokens.accessToken, 'at-nuevo');
  assert.strictEqual(r.saved.refreshToken, 'nuevo');
});

test('refreshWithFallback: token recién sacado del NPSSO que falla -> no reintenta', async function () {
  var renewed = 0;
  var r = await setup.refreshWithFallback({ refreshToken: 'nuevo', fresh: true }, {
    exchange: async function () { return {}; },
    renew: async function () { renewed++; return { refreshToken: 'otro' }; }
  });
  assert.strictEqual(renewed, 0);
  assert.ok(!r.tokens.accessToken);
});

test('refreshWithFallback: error de red al canjear -> se propaga sin renovar', async function () {
  var renewed = 0;
  await assert.rejects(setup.refreshWithFallback({ refreshToken: 'viejo' }, {
    exchange: async function () { throw new Error('ECONNRESET'); },
    renew: async function () { renewed++; return { refreshToken: 'nuevo' }; }
  }), /ECONNRESET/);
  assert.strictEqual(renewed, 0);
});
