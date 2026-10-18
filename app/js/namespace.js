var Panel = Panel || {};

// Registra un modulo en el namespace y, bajo Node (tests), lo expone via module.exports.
// `mod` es opcional: permite pasar el `module` del llamador (Node); por defecto el global si existe.
Panel.exportModule = function (name, obj, mod) {
  Panel[name] = obj;
  var target = mod || (typeof module !== 'undefined' ? module : null);
  if (target) {
    target.exports = obj;
  }
  return obj;
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Panel;
}
