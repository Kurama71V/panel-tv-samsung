var test = require('node:test');
var assert = require('node:assert');

var focus = require('../app/js/focus.js');

var GRID = [['a', 'b', 'c', 'd', 'e'], ['f', 'g', 'h', 'i', 'j']];

function st(row, col, rows) {
  return { row: row, col: col, rows: rows || GRID };
}

function pos(s) {
  return [s.row, s.col];
}

test('right en el borde no envuelve', function () {
  var s = focus.move(st(0, 4), 'right');
  assert.deepStrictEqual(pos(s), [0, 4]);
});

test('left en el borde no envuelve', function () {
  var s = focus.move(st(0, 0), 'left');
  assert.deepStrictEqual(pos(s), [0, 0]);
});

test('right y left mueven una columna', function () {
  assert.deepStrictEqual(pos(focus.move(st(1, 1), 'right')), [1, 2]);
  assert.deepStrictEqual(pos(focus.move(st(1, 1), 'left')), [1, 0]);
});

test('down desde (0,2) va a (1,2)', function () {
  assert.deepStrictEqual(pos(focus.move(st(0, 2), 'down')), [1, 2]);
});

test('up desde (0,x) se queda igual', function () {
  assert.deepStrictEqual(pos(focus.move(st(0, 3), 'up')), [0, 3]);
});

test('up desde (1,x) va a (0,x)', function () {
  assert.deepStrictEqual(pos(focus.move(st(1, 3), 'up')), [0, 3]);
});

test('down desde fila final sin filas siguientes se queda igual', function () {
  assert.deepStrictEqual(pos(focus.move(st(1, 2), 'down')), [1, 2]);
});

test('down desde (1,4) a fila de 2 clampa col a (2,1)', function () {
  var rows = [['a', 'b', 'c', 'd', 'e'], ['f', 'g', 'h', 'i', 'j'], ['k', 'l']];
  assert.deepStrictEqual(pos(focus.move(st(1, 4, rows), 'down')), [2, 1]);
});

test('up desde fila corta a fila larga conserva columna', function () {
  var rows = [['a', 'b', 'c', 'd', 'e'], ['f', 'g'], ['h', 'i', 'j']];
  assert.deepStrictEqual(pos(focus.move(st(2, 2, rows), 'up')), [1, 1]);
});

test('fila vacia intermedia se salta', function () {
  var rows = [['a', 'b', 'c'], [], ['d', 'e', 'f']];
  assert.deepStrictEqual(pos(focus.move(st(0, 1, rows), 'down')), [2, 1]);
  assert.deepStrictEqual(pos(focus.move(st(2, 1, rows), 'up')), [0, 1]);
});

test('fila vacia sin destino no mueve', function () {
  var rows = [['a', 'b'], []];
  assert.deepStrictEqual(pos(focus.move(st(0, 1, rows), 'down')), [0, 1]);
});

test('move es puro: no muta el estado de entrada', function () {
  var input = st(0, 2);
  var out = focus.move(input, 'down');
  assert.deepStrictEqual(pos(input), [0, 2]);
  assert.deepStrictEqual(pos(out), [1, 2]);
  assert.notStrictEqual(input, out);
});

test('conserva rows en el resultado', function () {
  var out = focus.move(st(0, 0), 'right');
  assert.strictEqual(out.rows, GRID);
});
