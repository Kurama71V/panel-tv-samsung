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
