var test = require('node:test');
var assert = require('node:assert');

test('namespace exporta exportModule', function () {
  var ns = require('../app/js/namespace.js');
  assert.strictEqual(typeof ns.exportModule, 'function');
});

test('exportModule devuelve el objeto por module.exports', function () {
  var ns = require('../app/js/namespace.js');
  var fake = { exports: {} };
  var obj = { a: 1 };
  ns.exportModule('X', obj, fake);
  assert.strictEqual(fake.exports, obj);
  assert.strictEqual(ns.X, obj);
});
