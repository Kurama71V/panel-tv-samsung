var test = require('node:test');
var assert = require('node:assert');

var ui = require('../app/js/ui.js');

test('greeting por la mañana', function () {
  assert.strictEqual(ui.greeting(7), 'Buenos días');
  assert.strictEqual(ui.greeting(6), 'Buenos días');
  assert.strictEqual(ui.greeting(12), 'Buenos días');
});

test('greeting por la tarde', function () {
  assert.strictEqual(ui.greeting(15), 'Buenas tardes');
  assert.strictEqual(ui.greeting(13), 'Buenas tardes');
  assert.strictEqual(ui.greeting(20), 'Buenas tardes');
});

test('greeting por la noche', function () {
  assert.strictEqual(ui.greeting(23), 'Buenas noches');
  assert.strictEqual(ui.greeting(21), 'Buenas noches');
  assert.strictEqual(ui.greeting(0), 'Buenas noches');
  assert.strictEqual(ui.greeting(5), 'Buenas noches');
});

test('formatClock con ceros a la izquierda', function () {
  assert.strictEqual(ui.formatClock(new Date(2026, 0, 1, 9, 5)), '09:05');
  assert.strictEqual(ui.formatClock(new Date(2026, 0, 1, 23, 59)), '23:59');
  assert.strictEqual(ui.formatClock(new Date(2026, 0, 1, 0, 0)), '00:00');
});

test('visibleRows descarta filas sin items', function () {
  var rows = [
    { id: 'psn', title: 'PSN', items: [] },
    { id: 'youtube', title: 'YT', items: null },
    { id: 'x', title: 'X', items: [{ id: 'a', title: 'A' }] },
    null
  ];
  var out = ui.visibleRows(rows);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].id, 'x');
  assert.deepStrictEqual(ui.visibleRows(null), []);
});

// DOM minimo para renderRows sin navegador.
function fakeDoc() {
  function el(tag) {
    return {
      tagName: tag, children: [], className: '', textContent: '', style: {}, attrs: {},
      appendChild: function (c) { this.children.push(c); return c; },
      setAttribute: function (k, v) { this.attrs[k] = v; },
      removeChild: function (c) { this.children.splice(this.children.indexOf(c), 1); },
      get firstChild() { return this.children[0] || null; }
    };
  }
  return { createElement: el };
}

test('renderRows pinta solo filas con items y vacia el contenedor antes', function () {
  var doc = fakeDoc();
  var container = doc.createElement('div');
  container.ownerDocument = doc;
  container.appendChild(doc.createElement('old'));
  var res = ui.renderRows(container, [
    { id: 'psn', title: 'Jugado recientemente', items: [{ id: 'g1', title: 'Juego', image: 'a.jpg' }, { id: 'g2', title: 'Otro', image: '' }] },
    { id: 'youtube', title: 'Suscripciones', items: [] }
  ]);
  assert.strictEqual(container.children.length, 1);
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].id, 'psn');
  assert.strictEqual(res[0].elements.length, 2);
});

// rowOffset(focusIndex, itemWidth, gap, viewportWidth, itemCount) -> px a desplazar a la izquierda
test('rowOffset: primer item sin desplazamiento', function () {
  assert.strictEqual(ui.rowOffset(0, 300, 24, 1728, 10), 0);
});

test('rowOffset: item que cabe no desplaza', function () {
  assert.strictEqual(ui.rowOffset(4, 300, 24, 1728, 10), 0);
});

test('rowOffset: el 6º de 10 desplaza lo justo para verse entero', function () {
  // borde derecho del 6º = 6*324-24 = 1920 -> 1920-1728 = 192
  assert.strictEqual(ui.rowOffset(5, 300, 24, 1728, 10), 192);
});

test('rowOffset: el ultimo alinea su borde derecho con el viewport', function () {
  var total = 10 * 300 + 9 * 24;
  assert.strictEqual(ui.rowOffset(9, 300, 24, 1728, 10), total - 1728);
});

test('rowOffset: fila mas corta que el viewport nunca desplaza', function () {
  assert.strictEqual(ui.rowOffset(2, 300, 24, 1728, 3), 0);
});

test('greeting(hour, minute): noches desde las 20:30', function () {
  assert.strictEqual(ui.greeting(5, 59), 'Buenas noches');
  assert.strictEqual(ui.greeting(6, 0), 'Buenos días');
  assert.strictEqual(ui.greeting(12, 59), 'Buenos días');
  assert.strictEqual(ui.greeting(13, 0), 'Buenas tardes');
  assert.strictEqual(ui.greeting(20, 29), 'Buenas tardes');
  assert.strictEqual(ui.greeting(20, 30), 'Buenas noches');
  assert.strictEqual(ui.greeting(23, 0), 'Buenas noches');
});

test('recentStrip: maximo 5 por defecto y respeta el orden', function () {
  var games = [];
  for (var i = 0; i < 8; i++) games.push({ title: 'G' + i, image: 'http://x/' + i + '.png' });
  var out = ui.recentStrip(games);
  assert.strictEqual(out.length, 5);
  assert.strictEqual(out[0].title, 'G0');
  assert.strictEqual(out[4].image, 'http://x/4.png');
});

test('recentStrip: descarta entradas sin image o con image no string', function () {
  var out = ui.recentStrip([
    { title: 'A', image: '' }, { title: 'B' }, { title: 'C', image: 5 },
    null, { title: 'D', image: 'http://x/d.png' }
  ]);
  assert.deepStrictEqual(out, [{ title: 'D', image: 'http://x/d.png', stats: '' }]);
});

test('recentStrip: entrada no-array devuelve []', function () {
  assert.deepStrictEqual(ui.recentStrip(null), []);
  assert.deepStrictEqual(ui.recentStrip({}), []);
  assert.deepStrictEqual(ui.recentStrip(undefined), []);
});

test('recentStrip: max personalizado', function () {
  var games = [];
  for (var i = 0; i < 8; i++) games.push({ title: 'G' + i, image: 'u' + i });
  assert.strictEqual(ui.recentStrip(games, 3).length, 3);
});

// --- Task 6d: horas jugadas, trofeos y perfil

test('formatPlayStats: horas (hacia abajo) y % de trofeos', function () {
  assert.strictEqual(ui.formatPlayStats({ playMinutes: 2936, trophyPercent: 63 }), '48 h · 63 %');
  assert.strictEqual(ui.formatPlayStats({ playMinutes: 30 }), '<1 h');
  assert.strictEqual(ui.formatPlayStats({ playMinutes: 0, trophyPercent: 0 }), '<1 h · 0 %');
  assert.strictEqual(ui.formatPlayStats({ playMinutes: 60 }), '1 h');
  assert.strictEqual(ui.formatPlayStats({ trophyPercent: 100 }), '100 %');
  assert.strictEqual(ui.formatPlayStats({}), '');
});

test('formatPlayStats: valores no numéricos o negativos se ignoran', function () {
  assert.strictEqual(ui.formatPlayStats({ playMinutes: '120', trophyPercent: 'x' }), '');
  assert.strictEqual(ui.formatPlayStats({ playMinutes: -5, trophyPercent: 50 }), '50 %');
  assert.strictEqual(ui.formatPlayStats({ playMinutes: NaN, trophyPercent: -1 }), '');
  assert.strictEqual(ui.formatPlayStats(null), '');
  assert.strictEqual(ui.formatPlayStats(undefined), '');
});

test('formatProfile: nivel y platinos', function () {
  assert.strictEqual(ui.formatProfile({ level: 312, platinum: 12 }), 'Nivel 312 · 🏆 12 platinos');
  assert.strictEqual(ui.formatProfile({ level: 5, platinum: 1 }), 'Nivel 5 · 🏆 1 platino');
  assert.strictEqual(ui.formatProfile({ platinum: 3 }), '🏆 3 platinos');
  assert.strictEqual(ui.formatProfile({ level: 7 }), 'Nivel 7');
  assert.strictEqual(ui.formatProfile(null), '');
  assert.strictEqual(ui.formatProfile({}), '');
  assert.strictEqual(ui.formatProfile({ level: 'x', platinum: -2 }), '');
});

test('recentStrip: incluye el texto de horas/trofeos de cada juego', function () {
  var out = ui.recentStrip([{ title: 'A', image: 'u', playMinutes: 2936, trophyPercent: 63 }, { title: 'B', image: 'v' }]);
  assert.strictEqual(out[0].stats, '48 h · 63 %');
  assert.strictEqual(out[1].stats, '');
});

test('setClass: añade o quita una clase sin pisar las demás', function () {
  assert.strictEqual(ui.setClass('', 'has-rows', true), 'has-rows');
  assert.strictEqual(ui.setClass('hero-recent-on', 'has-rows', true), 'hero-recent-on has-rows');
  assert.strictEqual(ui.setClass('has-rows hero-recent-on', 'has-rows', true), 'has-rows hero-recent-on');
  assert.strictEqual(ui.setClass('has-rows hero-recent-on', 'has-rows', false), 'hero-recent-on');
  assert.strictEqual(ui.setClass('a hero-recent-on b', 'hero-recent-on', false), 'a b');
  assert.strictEqual(ui.setClass('has-rows-x', 'has-rows', false), 'has-rows-x');
  assert.strictEqual(ui.setClass('has-rows-x', 'has-rows', true), 'has-rows-x has-rows');
  assert.strictEqual(ui.setClass(undefined, 'x', false), '');
});

test('keepInView: no se mueve mientras el elemento se vea', function () {
  // 10 elementos de 100 con hueco 20 en una ventana de 220 (caben 2).
  assert.strictEqual(ui.keepInView(0, 0, 100, 20, 220, 10), 0);
  assert.strictEqual(ui.keepInView(0, 1, 100, 20, 220, 10), 0);
});

test('keepInView: baja lo justo para ver el elemento y sube al volver', function () {
  assert.strictEqual(ui.keepInView(0, 2, 100, 20, 220, 10), 120);
  assert.strictEqual(ui.keepInView(120, 1, 100, 20, 220, 10), 120); // 1 sigue visible
  assert.strictEqual(ui.keepInView(240, 1, 100, 20, 220, 10), 120);
  assert.strictEqual(ui.keepInView(120, 0, 100, 20, 220, 10), 0);
});

test('keepInView: nunca pasa del final ni de 0', function () {
  assert.strictEqual(ui.keepInView(9999, 9, 100, 20, 220, 10), 960);
  assert.strictEqual(ui.keepInView(-50, 0, 100, 20, 220, 3), 0);
  assert.strictEqual(ui.keepInView(50, 1, 100, 20, 500, 3), 0); // todo cabe
});
