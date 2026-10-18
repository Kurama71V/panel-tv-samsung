// Arranque del panel en el navegador (no se usa en tests).
(function (Panel) {
  var KEY_LEFT = 37, KEY_UP = 38, KEY_RIGHT = 39, KEY_DOWN = 40, KEY_OK = 13, KEY_BACK = 10009;
  var COLS = 5;
  var HDMI_POLL_MS = 10000;
  var TOAST_MS = 3000;
  // Deben coincidir con .card (width, margin-right) y el ancho util de #main en panel.css.
  var CARD_W = 240, CARD_GAP = 24, ROW_VIEW_W = 1728;

  var TILES = Panel.catalog.TILES;
  var ui = Panel.ui;

  function $(id) { return document.getElementById(id); }

  // --- Acceso a tizen envuelto: en un navegador de escritorio solo se registra en consola.
  function desktopTizen() {
    function log(msg) { if (window.console) console.log('[sin tizen] ' + msg); }
    return {
      application: {
        launch: function (id, ok) { log('launch ' + id); if (ok) ok(); },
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

  var usage = Panel.usage.create(safeStorage(), function () { return Date.now(); });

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
    $('clock').textContent = ui.formatClock(now);
    $('last-used').textContent = usage.label(now.getTime()) || '';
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
  function buildGrid() {
    var grid = $('grid');
    for (var i = 0; i < TILES.length; i++) {
      var t = TILES[i];
      var el = document.createElement('div');
      el.className = 't t-' + t.id;
      var logo = document.createElement('div');
      logo.className = 'logo';
      var img = document.createElement('img');
      img.src = t.logo;
      img.setAttribute('alt', '');
      logo.appendChild(img);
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

  // --- Estado de foco. rows[0..1] = cuadricula; rows[2..] = filas personalizadas.
  var gridIds = [];
  for (var gi = 0; gi < TILES.length; gi++) gridIds.push(TILES[gi].id);
  var state = { row: 0, col: 0, rows: [gridIds.slice(0, COLS), gridIds.slice(COLS)] };
  var personal = []; // [{ id, items, elements }]
  var focusedEl = null;

  function tileAt(row, col) { return TILES[row * COLS + col]; }

  function applyFocus() {
    var el;
    if (state.row < 2) {
      var tile = tileAt(state.row, state.col);
      el = tileEls[state.row * COLS + state.col];
      $('hero-name').textContent = tile.name;
      $('hero-info').textContent = tile.info;
      setBackground(tileBackground(tile), tile.background);
      renderHeroRecent(tile);
    } else {
      renderHeroRecent(null);
      var p = personal[state.row - 2];
      var item = p.items[state.col];
      el = p.elements[state.col];
      $('hero-name').textContent = item.title || '';
      $('hero-info').textContent = p.title;
      var off = ui.rowOffset(state.col, CARD_W, CARD_GAP, ROW_VIEW_W, p.items.length);
      p.list.style.transform = 'translateX(' + (-off) + 'px)';
    }
    if (focusedEl && focusedEl !== el) focusedEl.className = focusedEl.className.replace(/ foc\b/, '');
    if (el && el.className.indexOf(' foc') === -1) el.className += ' foc';
    focusedEl = el;
  }

  function select() {
    if (state.row < 2) {
      launcher.launchTile(tileAt(state.row, state.col));
    } else {
      var item = personal[state.row - 2].items[state.col];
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
    for (var i = 0; i < TILES.length; i++) if (TILES[i].id === id) return TILES[i];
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
    document.body.className = (personal.length > 0 ? 'has-rows' : '') + (/hero-recent-on/.test(document.body.className) ? ' hero-recent-on' : '');
    var rows = [state.rows[0], state.rows[1]];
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
        if (TILES[i].kind !== 'hdmi') continue;
        var el = tileEls[i];
        var on = nums.indexOf(TILES[i].hdmi) !== -1;
        var has = / on\b/.test(el.className);
        if (on && !has) el.className += ' on';
        if (!on && has) el.className = el.className.replace(/ on\b/, '');
      }
    });
  }

  function onKey(e) {
    if (loginOpen) { // el overlay de YouTube captura el mando
      if (e.keyCode === KEY_BACK || e.keyCode === KEY_OK || (e.keyCode >= 37 && e.keyCode <= 40)) e.preventDefault();
      if (e.keyCode === KEY_BACK) closeLogin();
      return;
    }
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

  function initialFocus() {
    var last = usage.last();
    if (!last) return;
    for (var i = 0; i < TILES.length; i++) {
      if (TILES[i].id === last.tileId) {
        state.row = Math.floor(i / COLS);
        state.col = i % COLS;
        return;
      }
    }
  }

  // --- PSN: juegos recientes (carátulas en el hero de la PS5 + fondo de la tile)
  var psnGames = [];
  var psnProfile = null;
  var heroRecentKey = null; // carátulas pintadas ahora (para no rehacer los <img> sin cambios)
  function setHeroRecentOn(on) {
    var c = document.body.className.replace(/ ?hero-recent-on/, '');
    document.body.className = on ? (c ? c + ' ' : '') + 'hero-recent-on' : c;
  }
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
    if (state.row < 2 && tileAt(state.row, state.col) === ps5) {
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

  function loadPsn() {
    var cfg = Panel.config || {};
    debug('loadPsn config=' + !!Panel.config + ' psn=' + !!cfg.psn + ' mod=' + !!Panel.psn + ' http=' + !!Panel.http +
      ' now=' + new Date().toISOString());
    if (!cfg.psn || !Panel.psn) return;
    var client;
    try {
      client = Panel.psn.create(Panel.http, safeStorage(), function () { return Date.now(); }, cfg.psn);
      var cached = client.cached();
      debug('cache=' + (cached ? cached.length : 0));
      if (cached) showPsnGames(cached);
    } catch (e) { debug('create/cache error ' + e.message); return; }
    // Los juegos vienen empaquetados en config.local.js (los obtiene el PC en cada deploy).
    client.recentGames(function (err, games, profile) {
      debug('recentGames err=' + (err ? err.code + ' ' + err.message : 'null') + ' games=' + (games ? games.length : 'null'));
      try {
        setBanner(err && err.code === 'AUTH_EXPIRED' ? 'Renueva el token de PSN (pídeselo a Claude)' : '');
        if (games) showPsnGames(games, profile || null);
        debug('rows=' + personal.length + ' body=' + document.body.className);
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
    refreshHdmi();
    setInterval(refreshHdmi, HDMI_POLL_MS);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { refreshHeader(); refreshHdmi(); }
    });
    // Lo personalizado se carga después de pintar la cuadricula (arranque rápido).
    setTimeout(loadPsn, 0);
    setTimeout(loadYoutube, 50);
  }

  Panel.main = { setRows: setRows, setRow: setRow, setBanner: setBanner, toast: toast };
  start();
})(Panel);
