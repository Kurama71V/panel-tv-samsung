(function (Panel, mod) {
  // Memoria de uso: recuerda la última app/acceso usado y lo formatea para el panel.
  var KEY = 'panel.usage';
  var MIN = 60 * 1000;
  var HOUR = 60 * MIN;
  var DAY = 24 * HOUR;

  var catalog = typeof module !== 'undefined' ? require('./catalog.js') : Panel.catalog;
  var TILES = (catalog && catalog.TILES) || [];

  function tileName(id) {
    for (var i = 0; i < TILES.length; i++) {
      if (TILES[i].id === id) return TILES[i].name;
    }
    return null;
  }

  function ago(ms) {
    if (ms < HOUR) return 'hace ' + Math.max(1, Math.floor(ms / MIN)) + ' min';
    if (ms < DAY) return 'hace ' + Math.floor(ms / HOUR) + ' h';
    var days = Math.floor(ms / DAY);
    return 'hace ' + days + (days === 1 ? ' día' : ' días');
  }

  // `nameOf(id)` opcional: nombre de elementos fuera del catálogo (apps instaladas).
  function create(storage, now, nameOf) {
    function last() {
      try {
        var raw = storage.getItem(KEY);
        if (!raw) return null;
        var v = JSON.parse(raw);
        if (!v || typeof v.tileId !== 'string' || typeof v.at !== 'number') return null;
        return { tileId: v.tileId, at: v.at };
      } catch (e) {
        return null;
      }
    }

    function record(tileId) {
      try {
        storage.setItem(KEY, JSON.stringify({ tileId: tileId, at: now() }));
      } catch (e) {
        // Sin almacenamiento (cuota o modo privado): se ignora.
      }
    }

    function label(nowMs) {
      var rec = last();
      if (!rec) return null;
      var diff = Math.max(0, nowMs - rec.at);
      var name = (nameOf && nameOf(rec.tileId)) || tileName(rec.tileId);
      if (!name) return null; // app desinstalada o desconocida: sin etiqueta
      return 'Última vez: ' + name + ', ' + ago(diff);
    }

    return { record: record, last: last, label: label };
  }

  Panel.exportModule('usage', { create: create }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
