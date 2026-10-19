// Arranque del panel en el navegador (no se usa en tests).
(function (Panel) {
  var KEY_LEFT = 37, KEY_UP = 38, KEY_RIGHT = 39, KEY_DOWN = 40, KEY_OK = 13, KEY_BACK = 10009;
  var COLS = 5;
  var HDMI_POLL_MS = 10000;
  var TOAST_MS = 3000;
  // Deben coincidir con .card (width, margin-right) y el ancho util de #main en panel.css.
  var CARD_W = 240, CARD_GAP = 24, ROW_VIEW_W = 1728;

  var CATALOG = Panel.catalog.TILES;
  var ui = Panel.ui;
  var layout = Panel.layout;
  var LAYOUT_KEY = 'panel.layout'; // { order, hidden } elegido en Editar panel
  var APPS_KEY = 'panel.apps';     // últimas apps instaladas vistas (arranque sin esperar a getAppsInfo)
  var MAX_GRID_ROWS = 2;           // filas de la cuadrícula visibles a la vez; el resto con scroll
  var ED_ITEM_H = 84, ED_GAP = 10; // deben coincidir con .ed-item en panel.css

  function $(id) { return document.getElementById(id); }

  // --- Acceso a tizen envuelto: en un navegador de escritorio solo se registra en consola.
  function desktopTizen() {
    function log(msg) { if (window.console) console.log('[sin tizen] ' + msg); }
    var base = String(window.location.href).replace(/[^/]*([?#].*)?$/, '');
    // Apps de ejemplo para probar Editar panel en el escritorio.
    var demoApps = [
      { id: 'org.tizen.netflix-app', name: 'Netflix', iconPath: '', show: true },
      { id: 'PanelTV001.Panel', name: 'Panel TV', iconPath: '', show: true },
      { id: 'PnlDiag002.Diag', name: 'Diag', iconPath: '', show: true },
      { id: 'demo.service', name: 'Servicio', iconPath: '', show: false },
      { id: 'demoSpotif.Spotify', name: 'Spotify', iconPath: base + 'icon.png', show: true },
      { id: 'demoDisney.DisneyPlus', name: 'Disney+', iconPath: '/no/existe.png', show: true },
      { id: 'demoAppleT.AppleTV', name: 'Apple TV', iconPath: '', show: true },
      { id: 'demoTwitch.Twitch', name: 'Twitch', iconPath: '/no/existe.png', show: true }
    ];
    return {
      application: {
        launch: function (id, ok) { log('launch ' + id); if (ok) ok(); },
        getAppsInfo: function (ok) { setTimeout(function () { ok(demoApps); }, 0); },
        getCurrentApplication: function () { return { exit: function () { log('exit'); } }; }
      },
      systeminfo: {
        getPropertyValue: function (name, ok, err) { log('getPropertyValue ' + name); if (err) err(); }
      },
      tvwindow: { setSource: function (s, ok, err) { if (err) err(); } }
    };
  }
  var tz = window.tizen ? window.tizen : desktopTizen();

  function safeStorage() {
    try {
      if (window.localStorage) return window.localStorage;
    } catch (e) { /* sin almacenamiento */ }
    return { getItem: function () { return null; }, setItem: function () {} };
  }

  var storage = safeStorage();
  function readJson(key) {
    try {
      var raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function writeJson(key, value) {
    try { storage.setItem(key, JSON.stringify(value)); } catch (e) { /* sin almacenamiento */ }
  }

  // --- Disposición: catálogo + apps instaladas, filtradas y ordenadas por el usuario.
  // Se pinta ya con lo guardado; getAppsInfo llega después y solo rehace si cambia algo.
  var installed = readJson(APPS_KEY);
  if (Object.prototype.toString.call(installed) !== '[object Array]') installed = [];
  var entries = layout.merge(CATALOG, installed, readJson(LAYOUT_KEY));
  var TILES = layout.visibleTiles(entries);

  function entryName(id) {
    for (var i = 0; i < entries.length; i++) if (entries[i].id === id) return entries[i].tile.name;
    return null;
  }

  var usage = Panel.usage.create(storage, function () { return Date.now(); }, entryName);

  // --- Aviso temporal
  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'show';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = ''; }, TOAST_MS);
  }

  var launcher = Panel.launcher.create(tz, {
    onError: toast,
    onLaunched: function (tile) {
      usage.record(tile.id);
      refreshHeader();
    }
  });

  // --- Cabecera
  function refreshHeader() {
    var now = new Date();
    $('greeting').textContent = ui.greeting(now.getHours(), now.getMinutes());
    $('clock-time').textContent = ui.formatClock(now);
    setBodyClass('night', ui.isNight(now.getHours(), now.getMinutes()));
    $('last-used').textContent = usage.label(now.getTime()) || '';
  }
  // Tiempo junto al reloj: "21:40 · 🌧️ 17°"; sin datos, solo el reloj.
  function showWeather(w) {
    var text = ui.formatWeather(w);
    var el = $('weather');
    el.textContent = text ? ' · ' + text : '';
    el.className = text ? 'has' : '';
  }

  var WEATHER_REFRESH_MS = 30 * 60 * 1000;
  var WEATHER_LOC_KEY = 'panel.weather.location';
  var weatherTimer = null;
  var weatherRun = 0; // invalida respuestas de una ciudad anterior
  function loadWeather() {
    var cfg = Panel.config || {};
    var client;
    var run = ++weatherRun;
    if (weatherTimer) { clearInterval(weatherTimer); weatherTimer = null; }
    try {
      client = Panel.weather.create(Panel.http, storage, function () { return Date.now(); }, cfg.weather);
    } catch (e) { debug('weather create error ' + e.message); return; }
    function once() {
      client.current(function (err, w) {
        perf('weather ' + (w ? w.temp + '/' + w.code : 'none') + (err ? ' err=' + err.code : ''));
        if (run !== weatherRun) return;
        try {
          if (w) showWeather(w); // los fallos son silenciosos: se queda lo último (o solo el reloj)
        } catch (e) { debug('weather show error ' + e.message); }
      });
    }
    once();
    weatherTimer = setInterval(once, WEATHER_REFRESH_MS);
  }

  function scheduleClock() {
    var now = new Date();
    var wait = 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50;
    setTimeout(function () { refreshHeader(); scheduleClock(); }, wait);
  }

  // --- Fondo con dos capas y precarga
  var layers = [$('bg-a'), $('bg-b')];
  var activeLayer = 0;
  var bgWanted = null;
  var bgShown = null;
  var bgTimer = null;
  // `fallback`: fondo alternativo si `url` no carga (p. ej. carátula remota sin red).
  function setBackground(url, fallback) {
    bgWanted = url;
    if (bgTimer) clearTimeout(bgTimer);
    if (!url) { // sin fondo propio (apps instaladas): fondo oscuro neutro
      layers[0].className = 'bg-layer';
      layers[1].className = 'bg-layer';
      bgShown = null;
      return;
    }
    // Pequena espera para no decodificar cada fondo al recorrer rapido la cuadricula.
    bgTimer = setTimeout(function () {
      if (url === bgShown) return;
      var img = new Image();
      img.onload = function () {
        if (bgWanted !== url) return;
        var next = 1 - activeLayer;
        layers[next].style.backgroundImage = 'url("' + url + '")';
        layers[next].className = 'bg-layer show';
        layers[activeLayer].className = 'bg-layer';
        activeLayer = next;
        bgShown = url;
      };
      img.onerror = function () {
        if (bgWanted === url && fallback && fallback !== url) setBackground(fallback);
      };
      img.src = url;
    }, bgShown === null ? 0 : 120);
  }

  // --- Cuadricula
  var tileEls = [];

  // Iniciales sobre un color (app sin icono o con icono que no carga).
  function initialsEl(name) {
    var d = document.createElement('div');
    d.className = 'ini';
    d.textContent = layout.initials(name);
    d.style.backgroundColor = layout.colorFor(name);
    return d;
  }
  function iconFallback(name) {
    return function () {
      this.onerror = null;
      if (this.parentNode) this.parentNode.replaceChild(initialsEl(name), this);
    };
  }
  // Logo oficial (catálogo) o icono de Samsung (apps instaladas) dentro de `box`.
  function appendLogo(box, t) {
    var src = (t.extra && !t.brand) ? t.icon : t.logo;
    if (!src) { box.appendChild(initialsEl(t.name)); return; }
    var img = document.createElement('img');
    if (t.extra && !t.brand) img.onerror = iconFallback(t.name);
    img.src = src;
    img.setAttribute('alt', '');
    box.appendChild(img);
  }
  // Apps extra con marca (catalog.BRANDS) usan t-<nombre de paquete en minusculas>, p. ej. t-skyshowtime.
  function tileClass(t) {
    if (t.brand) return 't-brand t-' + String(t.appId).replace(/^.*[.]/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return t.extra ? 't-app' : 't-' + t.id;
  }

  function buildGrid() {
    var grid = $('grid');
    while (grid.firstChild) grid.removeChild(grid.firstChild);
    tileEls = [];
    for (var i = 0; i < TILES.length; i++) {
      var t = TILES[i];
      var el = document.createElement('div');
      el.className = 't ' + tileClass(t);
      var logo = document.createElement('div');
      logo.className = 'logo';
      appendLogo(logo, t);
      el.appendChild(logo);
      var name = document.createElement('div');
      name.className = 'name';
      name.textContent = t.name;
      el.appendChild(name);
      var dot = document.createElement('div');
      dot.className = 'dot';
      el.appendChild(dot);
      grid.appendChild(el);
      tileEls.push(el);
    }
  }

  // --- Estado de foco. rows[0..gridRows.length-1] = cuadricula (5 por fila);
  // rows siguientes = filas personalizadas.
  function gridRowsFor(tiles) {
    var ids = [];
    for (var i = 0; i < tiles.length; i++) ids.push(tiles[i].id);
    return layout.gridRows(ids, COLS);
  }
  var gridRows = gridRowsFor(TILES);
  var state = { row: 0, col: 0, rows: gridRows.slice() };
  var personal = []; // [{ id, items, elements }]
  var focusedEl = null;
  var gridOff = 0; // scroll vertical de la cuadricula (px)

  function isGrid(row) { return row < gridRows.length; }
  function tileAt(row, col) { return TILES[row * COLS + col]; }
  function focusedTile() { return isGrid(state.row) ? tileAt(state.row, state.col) : null; }

  // Con más de MAX_GRID_ROWS filas, la cuadricula se recorta y hace scroll con el foco.
  function scrollGrid() {
    var view = $('grid-view');
    var first = tileEls[0];
    if (!first || gridRows.length <= MAX_GRID_ROWS) {
      gridOff = 0;
      view.style.height = '';
      view.className = '';
      $('grid').style.transform = '';
      return;
    }
    view.className = 'scroll';
    var tileH = first.offsetHeight;
    var gap = tileEls[COLS].offsetTop - first.offsetTop - tileH;
    var viewH = MAX_GRID_ROWS * tileH + (MAX_GRID_ROWS - 1) * gap;
    view.style.height = viewH + 'px';
    var row = isGrid(state.row) ? state.row : gridRows.length - 1;
    gridOff = ui.keepInView(gridOff, row, tileH, gap, viewH, gridRows.length);
    $('grid').style.transform = 'translateY(' + (-gridOff) + 'px)';
  }

  function applyFocus() {
    var el;
    if (isGrid(state.row)) {
      var tile = tileAt(state.row, state.col);
      el = tileEls[state.row * COLS + state.col];
      $('hero-name').textContent = tile.name;
      $('hero-info').textContent = tile.info;
      setBackground(tileBackground(tile), tile.background);
      renderHeroRecent(tile);
    } else {
      renderHeroRecent(null);
      var p = personal[state.row - gridRows.length];
      var item = p.items[state.col];
      el = p.elements[state.col];
      $('hero-name').textContent = item.title || '';
      $('hero-info').textContent = p.title;
      var off = ui.rowOffset(state.col, CARD_W, CARD_GAP, ROW_VIEW_W, p.items.length);
      p.list.style.transform = 'translateX(' + (-off) + 'px)';
    }
    scrollGrid();
    if (focusedEl && focusedEl !== el) focusedEl.className = focusedEl.className.replace(/ foc\b/, '');
    if (el && el.className.indexOf(' foc') === -1) el.className += ' foc';
    focusedEl = el;
  }

  function select() {
    if (isGrid(state.row)) {
      launcher.launchTile(tileAt(state.row, state.col));
    } else {
      var item = personal[state.row - gridRows.length].items[state.col];
      if (item && item.onSelect) {
        try { item.onSelect(); } catch (e) { toast('No se pudo abrir ' + (item.title || '')); }
      }
    }
  }

  // Fondo de una tile: la de PS5 usa la carátula del juego de PSN más reciente si la hay.
  var ps5Background = null;
  function tileBackground(tile) {
    if (tile.id === 'ps5' && ps5Background) return ps5Background;
    return tile.background;
  }
  function tileById(id) {
    for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i];
    return null;
  }

  // Filas personalizadas por id, pintadas siempre en este orden (YouTube).
  var ROW_ORDER = ['youtube'];
  var rowRegistry = {};
  // row = { title, items } o null para quitarla. Cada tarea solo toca su propia fila.
  function setRow(id, row) {
    rowRegistry[id] = row || null;
    var data = [];
    for (var i = 0; i < ROW_ORDER.length; i++) {
      var r = rowRegistry[ROW_ORDER[i]];
      if (r) data.push({ id: ROW_ORDER[i], title: r.title, items: r.items });
    }
    setRows(data);
  }

  // Añade o quita una clase de <body> sin pisar las demás.
  function setBodyClass(name, on) {
    var next = ui.setClass(document.body.className, name, on);
    if (next !== document.body.className) document.body.className = next;
  }

  // Aviso persistente (texto vacío/null lo oculta).
  function setBanner(text) {
    var el = $('banner');
    el.textContent = text || '';
    el.className = text ? 'show' : '';
  }

  // Punto de entrada para las filas personalizadas (Tareas 6-7). Preferir setRow(id, row).
  function setRows(rowsData) {
    personal = ui.renderRows($('rows'), rowsData);
    // Modo compacto: con filas personalizadas todo se reduce para caber en 1080 px.
    setBodyClass('has-rows', personal.length > 0);
    syncRows();
  }

  // Recalcula state.rows (cuadricula + filas personalizadas) y repinta el foco.
  function syncRows() {
    var rows = gridRows.slice();
    for (var i = 0; i < personal.length; i++) {
      var ids = [];
      for (var j = 0; j < personal[i].items.length; j++) ids.push(personal[i].items[j].id);
      rows.push(ids);
    }
    state = { row: state.row, col: state.col, rows: rows };
    if (state.row >= rows.length) { state.row = 0; state.col = 0; }
    if (state.col >= rows[state.row].length) state.col = rows[state.row].length - 1;
    focusedEl = null;
    applyFocus();
  }

  // --- Punto verde en consolas conectadas
  function refreshHdmi() {
    Panel.launcher.connectedHdmi(tz, function (nums) {
      for (var i = 0; i < TILES.length; i++) {
        if (TILES[i].kind !== 'hdmi' || !tileEls[i]) continue;
        var el = tileEls[i];
        var on = nums.indexOf(TILES[i].hdmi) !== -1;
        var has = / on\b/.test(el.className);
        if (on && !has) el.className += ' on';
        if (!on && has) el.className = el.className.replace(/ on\b/, '');
      }
    });
  }

  // --- Botones de color del mando (hay que registrarlos; códigos vía getKey)
  var KEY_YELLOW = null, KEY_RED = null; // null: sin registrar (no coincide con ninguna tecla)
  function registerColorKeys() {
    var dev = window.tizen && window.tizen.tvinputdevice;
    if (!dev) { KEY_YELLOW = 89; KEY_RED = 82; return; } // escritorio: teclas Y y R
    try {
      dev.registerKey('ColorF2Yellow');
      KEY_YELLOW = dev.getKey('ColorF2Yellow').code;
    } catch (e) { debug('registerKey yellow ' + e.message); }
    try {
      dev.registerKey('ColorF0Red');
      KEY_RED = dev.getKey('ColorF0Red').code;
    } catch (e) { debug('registerKey red ' + e.message); }
  }

  // --- Disposición aplicada a la cuadricula
  function tileIndex(id) {
    for (var i = 0; i < TILES.length; i++) if (TILES[i].id === id) return i;
    return -1;
  }
  function focusIndex(idx) {
    state.row = Math.floor(idx / COLS);
    state.col = idx % COLS;
  }

  // Rehace la cuadricula con `next` conservando el foco (en otra fila o en el mismo tile).
  function applyLayout(next) {
    var prevTile = focusedTile();
    var personalRow = isGrid(state.row) ? -1 : state.row - gridRows.length;
    entries = next;
    TILES = layout.visibleTiles(entries);
    gridRows = gridRowsFor(TILES);
    buildGrid();
    gridOff = 0;
    if (personalRow >= 0) {
      state.row = gridRows.length + personalRow;
    } else {
      var idx = prevTile ? tileIndex(prevTile.id) : -1;
      focusIndex(idx === -1 ? 0 : idx);
    }
    syncRows();
    refreshHdmi();
    refreshHeader();
  }

  // Firma de lo que pinta la cuadricula (para no rehacerla si nada cambia).
  function gridSignature(tiles) {
    var parts = [];
    for (var i = 0; i < tiles.length; i++) parts.push(tiles[i].id + '|' + tiles[i].name + '|' + (tiles[i].icon || ''));
    return parts.join('\n');
  }

  // Apps instaladas (después de pintar). Si falla, se queda lo ya pintado.
  function loadApps() {
    try {
      tz.application.getAppsInfo(function (list) {
        try {
          var apps = [];
          var names = [];
          for (var i = 0; i < (list || []).length; i++) {
            var a = list[i];
            if (!a || a.show !== true) continue;
            apps.push({ id: a.id, name: a.name, iconPath: a.iconPath, show: true, categories: a.categories || [] });
          }
          installed = apps;
          writeJson(APPS_KEY, apps);
          var next = layout.merge(CATALOG, installed, readJson(LAYOUT_KEY));
          for (var j = 0; j < next.length; j++) if (next[j].tile.extra) names.push(next[j].tile.name + ' (' + next[j].id + ')');
          perf('apps total=' + (list || []).length + ' extra=' + names.length + ': ' + names.join(', '));
          if (editor) return; // al cerrar el editor se aplica con `installed` ya actualizado
          if (gridSignature(layout.visibleTiles(next)) !== gridSignature(TILES)) applyLayout(next);
          else entries = next;
        } catch (e) { debug('apps error ' + e.message); }
      }, function (err) { debug('getAppsInfo error ' + (err && err.name)); });
    } catch (e) { debug('getAppsInfo throw ' + e.message); }
  }

  // --- Editar panel (overlay): lista de todos los elementos con Mostrar/Ocultar y orden.
  var editor = null; // { entries, index, grabbed, off, els: { id: el } }; index -1 = fila de ciudad

  function editorItem(entry) {
    var t = entry.tile;
    var el = document.createElement('div');
    el.className = 'ed-item';
    var icon = document.createElement('div');
    icon.className = 'ed-icon ' + tileClass(t);
    appendLogo(icon, t);
    el.appendChild(icon);
    var name = document.createElement('div');
    name.className = 'ed-name';
    name.textContent = t.name;
    el.appendChild(name);
    var sw = document.createElement('div');
    sw.className = 'ed-sw';
    var label = document.createElement('span');
    label.className = 'ed-sw-label';
    sw.appendChild(label);
    var track = document.createElement('span');
    track.className = 'ed-track';
    track.appendChild(document.createElement('i'));
    sw.appendChild(track);
    el.appendChild(sw);
    el.swLabel = label;
    return el;
  }

  // Línea de ayuda: textos y [clase, texto] (botón de color con su "●").
  var helpKey = null;
  function setHelp(parts) {
    var key = JSON.stringify(parts);
    if (key === helpKey) return;
    helpKey = key;
    var box = $('ed-help');
    while (box.firstChild) box.removeChild(box.firstChild);
    for (var i = 0; i < parts.length; i++) {
      if (typeof parts[i] === 'string') { box.appendChild(document.createTextNode(parts[i])); continue; }
      var s = document.createElement('span');
      s.className = parts[i][0];
      s.textContent = '● ' + parts[i][1];
      box.appendChild(s);
    }
  }

  function renderEditor() {
    var list = $('ed-list');
    var shown = 0;
    for (var i = 0; i < editor.entries.length; i++) {
      var en = editor.entries[i];
      var el = editor.els[en.id];
      if (!el) el = editor.els[en.id] = editorItem(en);
      var cls = 'ed-item' + (en.visible ? '' : ' off');
      if (i === editor.index) cls += editor.grabbed ? ' foc grab' : ' foc';
      if (el.className !== cls) el.className = cls;
      el.swLabel.textContent = en.visible ? 'Mostrar' : 'Ocultar';
      if (list.childNodes[i] !== el) list.insertBefore(el, list.childNodes[i] || null);
      if (en.visible) shown++;
    }
    $('ed-city').className = 'ed-item' + (editor.index === -1 ? ' foc' : '');
    $('ed-city-text').textContent = cityRowText();
    $('ed-count').textContent = shown + ' de ' + editor.entries.length + ' visibles';
    setHelp(editor.index === -1
      ? ['OK Cambiar la ciudad del tiempo · ↓ Elementos · ', ['k-yellow', 'Amarillo'], ' o Atrás Guardar y salir']
      : editor.grabbed
      ? ['↑↓ Mover a otra posición · ', ['k-red', 'Rojo'], ' u OK Soltar']
      : ['↑↓ Elegir · OK Mostrar/Ocultar · ', ['k-red', 'Rojo'], ' Coger para mover · ',
        ['k-yellow', 'Amarillo'], ' o Atrás Guardar y salir']);
    var viewH = $('ed-view').clientHeight;
    editor.off = ui.keepInView(editor.off, Math.max(0, editor.index), ED_ITEM_H, ED_GAP, viewH, editor.entries.length);
    list.style.transform = 'translateY(' + (-editor.off) + 'px)';
  }

  function openEditor() {
    var cur = focusedTile();
    var idx = 0;
    for (var i = 0; cur && i < entries.length; i++) if (entries[i].id === cur.id) idx = i;
    editor = { entries: entries, index: idx, grabbed: false, off: 0, els: {} };
    var list = $('ed-list');
    while (list.firstChild) list.removeChild(list.firstChild);
    $('editor').className = 'show';
    renderEditor();
  }

  function closeEditor() {
    var saved = layout.serialize(editor.entries, readJson(LAYOUT_KEY));
    editor = null;
    $('editor').className = '';
    while ($('ed-list').firstChild) $('ed-list').removeChild($('ed-list').firstChild);
    writeJson(LAYOUT_KEY, saved);
    applyLayout(layout.merge(CATALOG, installed, saved));
  }

  function editorKey(e) {
    var k = e.keyCode;
    var n = editor.entries.length;
    var cur = editor.entries[editor.index];
    if (k === KEY_YELLOW || k === KEY_BACK) { e.preventDefault(); closeEditor(); return; }
    if (k === KEY_UP || k === KEY_DOWN) {
      e.preventDefault();
      var d = k === KEY_UP ? -1 : 1;
      var to = Math.max(editor.grabbed ? 0 : -1, Math.min(n - 1, editor.index + d));
      if (to === editor.index) return;
      if (editor.grabbed && cur) editor.entries = layout.move(editor.entries, cur.id, d);
      editor.index = to;
      renderEditor();
      return;
    }
    if (editor.index === -1) {
      if (k === KEY_OK) { e.preventDefault(); openCity(); return; }
      if (k === KEY_RED || k === KEY_LEFT || k === KEY_RIGHT) e.preventDefault();
      return;
    }
    if (k === KEY_RED || (k === KEY_OK && editor.grabbed)) {
      e.preventDefault();
      editor.grabbed = !editor.grabbed;
      renderEditor();
      return;
    }
    if (k === KEY_OK) {
      e.preventDefault();
      var next = layout.toggle(editor.entries, cur.id);
      if (next[editor.index].visible === cur.visible) toast('Debe quedar al menos un elemento visible');
      editor.entries = next;
      renderEditor();
      return;
    }
    if (k === KEY_LEFT || k === KEY_RIGHT) e.preventDefault();
  }

  // --- Buscador de ciudad (desde Editar panel)
  var KEY_IME_DONE = 65376, KEY_IME_CANCEL = 65385; // Hecho / Cancelar del teclado de Tizen
  var CITY_DEBOUNCE_MS = 600;
  var city = null; // { results, idx (-1 = campo de texto), query, token, timer, pick }

  function cityRowText() {
    var loc = Panel.weather.locationFor((Panel.config || {}).weather, storage);
    return 'Ciudad del tiempo: ' + (loc.name || 'personalizada');
  }

  function cityMsg(text) { $('city-msg').textContent = text || ''; }

  function renderCity() {
    var box = $('city-list');
    while (box.firstChild) box.removeChild(box.firstChild);
    for (var i = 0; i < city.results.length; i++) {
      var el = document.createElement('div');
      el.className = 'city-item' + (i === city.idx ? ' foc' : '');
      el.textContent = city.results[i].label;
      box.appendChild(el);
    }
    $('city-input').className = city.idx === -1 ? 'foc' : '';
  }

  function openCity() {
    city = { results: [], idx: -1, query: '', token: 0, timer: null, pick: false };
    $('city-input').value = '';
    cityMsg('');
    $('city').className = 'show';
    renderCity();
  }

  function closeCity() {
    if (city && city.timer) clearTimeout(city.timer);
    if (city) city.token++;
    city = null;
    $('city-input').blur();
    $('city').className = '';
  }

  function citySearch(text) {
    var q = String(text).replace(/^\s+|\s+$/g, '');
    if (q.length < 2) { city.pick = false; cityMsg('Escribe al menos 2 letras'); return; }
    var token = ++city.token;
    city.query = q;
    cityMsg('Buscando...');
    try {
      Panel.http.request({ method: 'GET', url: Panel.weather.geocodingUrl(q), timeout: 10000 }, function (err, res) {
        if (!city || token !== city.token) return;
        var list = !err && res && res.status === 200 ? Panel.weather.parseGeocoding(res.text) : null;
        if (!list) { city.results = []; city.pick = false; cityMsg('Sin conexión'); renderCity(); return; }
        city.results = list;
        cityMsg(list.length ? '' : 'Sin resultados');
        if (city.pick) { city.idx = list.length ? 0 : -1; city.pick = false; }
        else if (city.idx >= list.length) city.idx = -1;
        renderCity();
      });
    } catch (e) { cityMsg('Sin conexión'); }
  }

  function saveCity(r) {
    writeJson(WEATHER_LOC_KEY, { name: r.name, latitude: r.latitude, longitude: r.longitude, timezone: r.timezone });
    try { storage.setItem('panel.weather', ''); } catch (e) { /* sin almacenamiento */ }
    closeCity();
    if (editor) renderEditor();
    toast('Tiempo en ' + r.name);
    loadWeather();
  }

  function cityKey(e) {
    var k = e.keyCode;
    var inp = $('city-input');
    if (document.activeElement === inp) { // el teclado de Tizen tiene el mando
      if (k === KEY_OK || k === KEY_IME_DONE || k === KEY_IME_CANCEL || k === KEY_BACK) debug('city ime key ' + k);
      if (k === KEY_OK || k === KEY_IME_DONE) {
        e.preventDefault();
        if (city.timer) { clearTimeout(city.timer); city.timer = null; }
        inp.blur();
        city.pick = true;
        citySearch(inp.value);
        renderCity();
      } else if (k === KEY_IME_CANCEL || k === KEY_BACK) {
        e.preventDefault();
        inp.blur();
      }
      return; // flechas y letras: del teclado
    }
    if (k === KEY_BACK) { e.preventDefault(); closeCity(); return; }
    if (k === KEY_UP || k === KEY_DOWN) {
      e.preventDefault();
      city.idx = Math.max(-1, Math.min(city.results.length - 1, city.idx + (k === KEY_UP ? -1 : 1)));
      renderCity();
      return;
    }
    if (k === KEY_OK) {
      e.preventDefault();
      if (city.idx === -1) inp.focus(); // abre el teclado
      else saveCity(city.results[city.idx]);
      return;
    }
    if (k === KEY_LEFT || k === KEY_RIGHT) e.preventDefault();
  }

  function onCityInput() {
    if (!city) return;
    if (city.timer) clearTimeout(city.timer);
    var text = $('city-input').value;
    city.timer = setTimeout(function () {
      if (!city) return;
      city.timer = null;
      if (String(text).replace(/\s+/g, '').length >= 3) citySearch(text);
    }, CITY_DEBOUNCE_MS);
  }

  function onKey(e) {
    if (city) { cityKey(e); return; }
    if (loginOpen) { // el overlay de YouTube captura el mando
      if (e.keyCode === KEY_BACK || e.keyCode === KEY_OK || (e.keyCode >= 37 && e.keyCode <= 40)) e.preventDefault();
      if (e.keyCode === KEY_BACK) closeLogin();
      return;
    }
    if (editor) { editorKey(e); return; }
    if (e.keyCode === KEY_YELLOW) { e.preventDefault(); openEditor(); return; }
    var dir = null;
    switch (e.keyCode) {
      case KEY_LEFT: dir = 'left'; break;
      case KEY_RIGHT: dir = 'right'; break;
      case KEY_UP: dir = 'up'; break;
      case KEY_DOWN: dir = 'down'; break;
      case KEY_OK: e.preventDefault(); select(); return;
      case KEY_BACK: e.preventDefault(); return; // no-op en la cuadricula
      default: return;
    }
    e.preventDefault();
    var next = Panel.focus.move(state, dir);
    if (next.row !== state.row || next.col !== state.col) {
      state = next;
      applyFocus();
    }
  }

  // Foco en la última app usada si está visible; si no, en el primer elemento.
  function initialFocus() {
    var last = usage.last();
    var idx = last ? tileIndex(last.tileId) : -1;
    focusIndex(idx === -1 ? 0 : idx);
  }

  // --- PSN: juegos recientes (carátulas en el hero de la PS5 + fondo de la tile)
  var psnGames = [];
  var psnProfile = null;
  var heroRecentKey = null; // carátulas pintadas ahora (para no rehacer los <img> sin cambios)
  function setHeroRecentOn(on) { setBodyClass('hero-recent-on', on); }
  // Carátula rota: se oculta (con su texto) en vez del icono de imagen rota.
  function hideBrokenCover() {
    if (this.parentNode) this.parentNode.style.display = 'none';
  }
  // Rellena #hero-recent solo si `tile` es la PS5 y hay carátulas; si no, lo oculta.
  // Estructura: .rc-profile (nivel/platinos), .rc-title y .rc-item (img + .rc-stats) por juego.
  // Si las carátulas no cambian, no se rehacen los <img> (evita parpadeo).
  function renderHeroRecent(tile) {
    var box = $('hero-recent');
    var strip = tile && tile.id === 'ps5' ? ui.recentStrip(psnGames, 5) : [];
    if (!strip.length) { box.className = ''; setHeroRecentOn(false); return; }
    var key = JSON.stringify(strip);
    if (key !== heroRecentKey || !box.firstChild) {
      heroRecentKey = key;
      while (box.firstChild) box.removeChild(box.firstChild);
      var profile = document.createElement('div');
      profile.className = 'rc-profile';
      box.appendChild(profile);
      var title = document.createElement('div');
      title.className = 'rc-title';
      title.textContent = 'Últimamente has jugado a:';
      box.appendChild(title);
      for (var i = 0; i < strip.length; i++) {
        var item = document.createElement('div');
        item.className = 'rc-item';
        var img = document.createElement('img');
        img.onerror = hideBrokenCover;
        img.src = strip[i].image;
        img.setAttribute('alt', strip[i].title || '');
        item.appendChild(img);
        var stats = document.createElement('div');
        stats.className = 'rc-stats';
        stats.textContent = strip[i].stats || '';
        item.appendChild(stats);
        box.appendChild(item);
      }
    }
    var line = ui.formatProfile(psnProfile);
    box.firstChild.textContent = line;
    box.firstChild.style.display = line ? '' : 'none';
    box.className = 'show';
    setHeroRecentOn(true);
  }

  function showPsnGames(games, profile) {
    var ps5 = tileById('ps5');
    psnGames = games || [];
    if (profile !== undefined) psnProfile = profile;
    ps5Background = psnGames.length && psnGames[0].background ? psnGames[0].background : null;
    // Si la tile PS5 ya estaba enfocada, aplicar ya carátulas y fondo sin mover el foco.
    var cur = focusedTile();
    if (cur && cur.id === 'ps5') {
      setBackground(tileBackground(ps5), ps5.background);
      renderHeroRecent(ps5);
    }
  }

  // Diagnóstico opcional: solo si config.local.js trae debugUrl (PANEL_DEBUG_URL al generar).
  // Envía estados y códigos de error, nunca tokens.
  function debug(msg) {
    var url = Panel.config && Panel.config.debugUrl;
    if (!url) return;
    try {
      var x = new XMLHttpRequest();
      x.open('POST', url, true);
      x.send('[panel] ' + msg);
    } catch (e) { /* sin diagnóstico */ }
  }
  if (Panel.config && Panel.config.debugUrl) {
    window.addEventListener('error', function (e) {
      debug('onerror ' + (e.message || '') + ' @' + (e.filename || '') + ':' + (e.lineno || ''));
    });
  }

  // Medida de arranque (solo con debugUrl): ms desde el inicio de la navegación.
  function perf(label) {
    if (!Panel.config || !Panel.config.debugUrl || !window.performance || !performance.now) return;
    debug('perf ' + label + ' ' + Math.round(performance.now()) + ' ms');
  }

  function loadPsn() {
    var cfg = Panel.config || {};
    if (!cfg.psn || !Panel.psn) return;
    var client;
    try {
      client = Panel.psn.create(Panel.http, safeStorage(), function () { return Date.now(); }, cfg.psn);
      var cached = client.cached();
      if (cached) showPsnGames(cached);
    } catch (e) { debug('create/cache error ' + e.message); return; }
    // Los juegos vienen empaquetados en config.local.js (los obtiene el PC en cada deploy).
    client.recentGames(function (err, games, profile) {
      perf('psn games=' + (games ? games.length : 0) + (err ? ' err=' + err.code : ''));
      try {
        setBanner(err && err.code === 'AUTH_EXPIRED' ? 'Renueva el token de PSN (pídeselo a Claude)' : '');
        if (games) showPsnGames(games, profile || null);
      } catch (e) { debug('show error ' + e.message); }
    });
  }

  // --- YouTube: vídeos nuevos de las suscripciones
  var youtubeClient = null;
  var loginOpen = false;
  var loginTimer = null;
  var loginToken = 0; // invalida sondeos de un login ya cerrado

  function openYoutube() {
    // Sin vídeo concreto (ruling R9): abre TizenTube.
    var tt = tileById('tizentube');
    if (tt) launcher.launchTile(tt);
  }

  function showYoutubeVideos(videos) {
    var items = [];
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i];
      items.push({
        id: 'yt-' + v.videoId, videoId: v.videoId, title: v.title, image: v.image,
        onSelect: openYoutube
      });
    }
    setRow('youtube', items.length ? { title: 'Nuevos en tus suscripciones', items: items } : null);
  }

  function showConnectCard() {
    setRow('youtube', {
      title: 'YouTube',
      items: [{ id: 'yt-connect', title: 'Conectar YouTube', image: null, onSelect: startYoutubeLogin }]
    });
  }

  function loginView(code, url, msg) {
    $('login-code').textContent = code || '';
    $('login-url').textContent = url || '';
    $('login-msg').textContent = msg || '';
  }

  function closeLogin() {
    loginOpen = false;
    loginToken++;
    if (loginTimer) { clearTimeout(loginTimer); loginTimer = null; }
    $('login').className = '';
  }

  function schedulePoll(token) {
    loginTimer = setTimeout(function () {
      loginTimer = null;
      youtubeClient.pollLogin(function (err, done) {
        if (token !== loginToken) return;
        if (err && err.code !== 'NETWORK') {
          loginView('', '', err.code === 'DENIED' ? 'Acceso denegado. Pulsa Atrás y vuelve a intentarlo.' : 'El código ha caducado. Pulsa Atrás y vuelve a intentarlo.');
          return;
        }
        if (!err && done) {
          closeLogin();
          toast('YouTube conectado');
          loadYoutubeVideos();
          return;
        }
        schedulePoll(token);
      });
    }, youtubeClient.pollInterval());
  }

  function startYoutubeLogin() {
    if (!youtubeClient) return;
    loginOpen = true;
    var token = ++loginToken;
    $('login').className = 'show';
    loginView('', '', 'Pidiendo código a Google...');
    youtubeClient.startLogin(function (err, info) {
      if (token !== loginToken) return;
      if (err) {
        loginView('', '', 'No se pudo conectar con Google. Pulsa Atrás y reintenta.');
        return;
      }
      loginView(info.userCode, info.verificationUrl, 'Escribe el código en esa dirección desde tu móvil. Atrás para cancelar.');
      schedulePoll(token);
    });
  }

  function loadYoutubeVideos() {
    if (!youtubeClient) return;
    if (youtubeClient.status() !== 'ready') { showConnectCard(); return; }
    youtubeClient.latestVideos(function (err, videos) {
      try {
        if (err && err.code === 'AUTH_EXPIRED') { showConnectCard(); return; }
        if (videos && videos.length) showYoutubeVideos(videos);
        else if (!err) setRow('youtube', null);
        // Con error y sin caché la fila no se toca (sin avisos por fallos de fondo).
      } catch (e) { debug('youtube show error ' + e.message); }
    });
  }

  function loadYoutube() {
    var cfg = Panel.config || {};
    if (!cfg.google || !Panel.youtube) return;
    try {
      youtubeClient = Panel.youtube.create(Panel.http, safeStorage(), function () { return Date.now(); }, cfg.google);
      if (youtubeClient.status() !== 'ready') { showConnectCard(); return; }
      var cached = youtubeClient.cached();
      if (cached) showYoutubeVideos(cached);
    } catch (e) { debug('youtube create error ' + e.message); return; }
    loadYoutubeVideos();
  }

  function start() {
    buildGrid();
    refreshHeader();
    scheduleClock();
    initialFocus();
    applyFocus();
    perf('grid');
    registerColorKeys();
    refreshHdmi();
    setInterval(refreshHdmi, HDMI_POLL_MS);
    document.addEventListener('keydown', onKey);
    $('city-input').addEventListener('input', onCityInput);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { refreshHeader(); refreshHdmi(); }
    });
    // Lo personalizado se carga después de pintar la cuadricula (arranque rápido).
    setTimeout(loadPsn, 0);
    setTimeout(loadYoutube, 50);
    setTimeout(loadApps, 100);
    setTimeout(loadWeather, 150);
  }

  Panel.main = { setRows: setRows, setRow: setRow, setBanner: setBanner, toast: toast };
  start();
})(Panel);
