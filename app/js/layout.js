(function (Panel, mod) {
  // Disposición del panel (pura): qué elementos se ven y en qué orden.
  // Elementos = tiles del catálogo + apps instaladas adicionales.
  // state = [{ id, tile, visible }] en el orden final; saved = { order: [ids], hidden: [ids] }.
  var SELF_ID = 'PanelTV001.Panel';
  var COLORS = ['#3b5998', '#8e44ad', '#16a085', '#c0392b', '#d35400', '#2c3e50', '#7f8c8d', '#27ae60'];

  function isArray(a) { return Object.prototype.toString.call(a) === '[object Array]'; }

  function validSaved(saved) {
    return saved && typeof saved === 'object' && isArray(saved.order) && isArray(saved.hidden);
  }

  // En esta TV `show` es true para ~175 de 300 apps (casi todas de sistema), así que además:
  // - id con paquete de tienda (10 caracteres, p. ej. rJeHak5zRg.Spotify) o de BUILTIN;
  // - fuera los servicios (categoría o nombre/id con service/worker) y BLOCKED.
  var STORE_ID = /^[A-Za-z0-9]{10}\.[A-Za-z0-9_-]+$/;
  var SERVICE = /service|worker/i;
  var SERVICE_CATEGORY = 'http://tizen.org/category/service';
  var BUILTIN = ['com.samsung.tv.store', 'com.samsung.tv.gallery', 'org.tizen.browser', 'com.samsung.tv.iot-dashboard'];
  var BLOCKED = ['w2VwCK465D.OTApp', 'qtMHjALHus.TVDeviceManager'];

  function isCandidate(app) {
    if (!app || typeof app.id !== 'string' || !app.id || app.show !== true) return false;
    var id = app.id;
    if (id === SELF_ID || id.indexOf('PnlDiag') === 0 || BLOCKED.indexOf(id) !== -1) return false;
    if (BUILTIN.indexOf(id) !== -1) return true;
    if (!STORE_ID.test(id) || SERVICE.test(id) || SERVICE.test(String(app.name || ''))) return false;
    var cats = app.categories || [];
    for (var i = 0; i < cats.length; i++) if (cats[i] === SERVICE_CATEGORY) return false;
    return true;
  }

  function iconUrl(path) {
    if (typeof path !== 'string' || !path) return null;
    if (/^[a-z]+:/i.test(path)) return path;
    return 'file://' + path;
  }

  var BRANDS = (typeof module !== 'undefined' ? require('./catalog.js') : Panel.catalog || {}).BRANDS || {};

  function appTile(app) {
    var b = Object.prototype.hasOwnProperty.call(BRANDS, app.id) ? BRANDS[app.id] : null;
    if (b) {
      return {
        id: app.id, name: b.name || app.name || app.id, kind: 'app', appId: app.id, info: b.info || 'Aplicación',
        logo: b.logo || null, icon: iconUrl(app.iconPath), background: b.background || null,
        accent: b.accent || null, extra: true, brand: true
      };
    }
    return {
      id: app.id, name: app.name || app.id, kind: 'app', appId: app.id, info: 'Aplicación',
      logo: null, icon: iconUrl(app.iconPath), background: null, accent: null, extra: true
    };
  }

  function merge(catalogTiles, installedApps, saved) {
    var pool = {};
    var natural = []; // ids en el orden por defecto (catálogo y luego extras)
    var catalogAppIds = {};
    var i, id;
    for (i = 0; i < catalogTiles.length; i++) {
      pool[catalogTiles[i].id] = { tile: catalogTiles[i], catalog: true };
      natural.push(catalogTiles[i].id);
      if (catalogTiles[i].appId) catalogAppIds[catalogTiles[i].appId] = true;
    }
    var apps = installedApps || [];
    for (i = 0; i < apps.length; i++) {
      var a = apps[i];
      if (!isCandidate(a) || catalogAppIds[a.id] || pool[a.id]) continue;
      pool[a.id] = { tile: appTile(a), catalog: false };
      natural.push(a.id);
    }

    var hasSaved = validSaved(saved);
    var hidden = {};
    if (hasSaved) for (i = 0; i < saved.hidden.length; i++) hidden[saved.hidden[i]] = true;
    var used = {};
    var out = [];
    if (hasSaved) {
      for (i = 0; i < saved.order.length; i++) {
        id = saved.order[i];
        if (typeof id !== 'string' || !pool[id] || used[id]) continue; // desinstalada o repetida
        used[id] = true;
        out.push({ id: id, tile: pool[id].tile, visible: !hidden[id] });
      }
    }
    for (i = 0; i < natural.length; i++) {
      id = natural[i];
      if (used[id]) continue;
      used[id] = true;
      // Nuevas al final: las del catálogo visibles (salvo ocultas), las apps instaladas ocultas.
      out.push({ id: id, tile: pool[id].tile, visible: pool[id].catalog && !hidden[id] });
    }
    if (out.length && countVisible(out) === 0) out[0].visible = true;
    return out;
  }

  function countVisible(state) {
    var n = 0;
    for (var i = 0; i < state.length; i++) if (state[i].visible) n++;
    return n;
  }

  function indexOf(state, id) {
    for (var i = 0; i < state.length; i++) if (state[i].id === id) return i;
    return -1;
  }

  function copy(state) {
    var out = [];
    for (var i = 0; i < state.length; i++) {
      out.push({ id: state[i].id, tile: state[i].tile, visible: state[i].visible });
    }
    return out;
  }

  // Alterna Mostrar/Ocultar; no deja ocultar el último visible.
  function toggle(state, id) {
    var idx = indexOf(state, id);
    var out = copy(state);
    if (idx === -1) return out;
    if (out[idx].visible && countVisible(out) <= 1) return out;
    out[idx].visible = !out[idx].visible;
    return out;
  }

  // Desplaza `id` delta posiciones, limitado a los extremos de la lista.
  function move(state, id, delta) {
    var idx = indexOf(state, id);
    var out = copy(state);
    if (idx === -1) return out;
    var to = Math.max(0, Math.min(out.length - 1, idx + delta));
    var item = out.splice(idx, 1)[0];
    out.splice(to, 0, item);
    return out;
  }

  function visibleTiles(state) {
    var out = [];
    for (var i = 0; i < state.length; i++) if (state[i].visible) out.push(state[i].tile);
    return out;
  }

  // `previousSaved` (opcional): los ids guardados que `state` no conoce (p. ej. apps cuyo
  // getAppsInfo falló en este arranque) se conservan al final, en su orden y con su oculto.
  function serialize(state, previousSaved) {
    var order = [];
    var hidden = [];
    var known = {};
    var i;
    for (i = 0; i < state.length; i++) {
      known[state[i].id] = true;
      order.push(state[i].id);
      if (!state[i].visible) hidden.push(state[i].id);
    }
    if (validSaved(previousSaved)) {
      for (i = 0; i < previousSaved.order.length; i++) {
        var id = previousSaved.order[i];
        if (typeof id !== 'string' || known[id]) continue;
        known[id] = true;
        order.push(id);
        if (previousSaved.hidden.indexOf(id) !== -1) hidden.push(id);
      }
    }
    return { order: order, hidden: hidden };
  }

  // Filas de la cuadrícula: `cols` elementos por fila.
  function gridRows(ids, cols) {
    var rows = [];
    for (var i = 0; i < ids.length; i += cols) rows.push(ids.slice(i, i + cols));
    return rows;
  }

  // Iniciales (1-2 letras) para una app sin icono.
  function initials(name) {
    var words = String(name || '').replace(/^\s+|\s+$/g, '').split(/\s+/);
    var out = '';
    for (var i = 0; i < words.length && out.length < 2; i++) {
      var m = words[i].match(/[A-Za-z0-9À-ɏ]/);
      if (m) out += m[0].toUpperCase();
    }
    return out || '?';
  }

  // Color estable por nombre para el fondo de las iniciales.
  function colorFor(name) {
    var s = String(name || '');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000003;
    return COLORS[h % COLORS.length];
  }

  Panel.exportModule('layout', {
    merge: merge,
    toggle: toggle,
    move: move,
    visibleTiles: visibleTiles,
    serialize: serialize,
    gridRows: gridRows,
    initials: initials,
    colorFor: colorFor
  }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
