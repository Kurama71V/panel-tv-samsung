(function (Panel, mod) {
  // Juegos recientes de PSN.
  //
  // La TV NO puede pedir tokens a Sony: su navegador envía siempre la cabecera Origin y
  // ca.account.sony.com responde 429 (Origin file://) o 403 (otros) — comprobado en la TV
  // y desde el PC. Por eso tools/psn-setup.js (en cada deploy) obtiene los juegos en el PC
  // con psn-api y build-config.js los empaqueta en config.local.js (Panel.config.psn):
  //   { games: [{ id, title, image, background }], generatedAt, authError, npssoExpiresAt }
  // Además tools/psn-service.js (servicio en el PC) los refresca cada 6 h y la TV los pide por la
  // red local (config.serviceUrl) al abrir el panel; si el PC está apagado, se ignora en silencio.
  //
  // create(http, storage, now, config) -> { recentGames(cb), cached() }
  //   http = Panel.http (solo para serviceUrl); storage = getItem/setItem; now = () -> ms.
  // recentGames(cb): puede llamar a cb dos veces (la 2ª con datos más nuevos del servicio).
  //   cb(null, games) o cb(err, juegosONull); err.code en
  //   AUTH_EXPIRED (NPSSO rechazado o caduca en < 7 días; trae juegos si los hay) |
  //   NO_CONFIG | NO_DATA | BAD_RESPONSE. Nunca lanza.
  // mapGames(titles): respuesta de gamelist/v2 (getUserPlayedGames) -> games. Lo usa el PC.

  var CATEGORIES = ['ps4_game', 'ps5_native_game'];
  var MAX_GAMES = 8;
  var WARN_MS = 7 * 24 * 60 * 60 * 1000; // aviso preventivo de caducidad del NPSSO
  var CACHE_KEY = 'panel.psn.cache';
  // Imagen preferida para el fondo (apaisada) en orden; si no hay, el icono del juego.
  var BG_TYPES = ['SIXTEEN_BY_NINE_BANNER', 'BACKGROUND_LAYER_ART', 'GAMEHUB_COVER_ART', 'FOUR_BY_THREE_BANNER'];

  function error(code, message) {
    return { code: code, message: message || code };
  }

  function isArray(x) {
    return Object.prototype.toString.call(x) === '[object Array]';
  }

  function withWidth(url, w) {
    if (typeof url !== 'string' || !url) return null;
    return url + (url.indexOf('?') === -1 ? '?' : '&') + 'w=' + w;
  }

  function pickBackground(t) {
    var images = t.concept && t.concept.media && t.concept.media.images;
    if (isArray(images)) {
      for (var p = 0; p < BG_TYPES.length; p++) {
        for (var i = 0; i < images.length; i++) {
          if (images[i] && images[i].type === BG_TYPES[p] && images[i].url) return images[i].url;
        }
      }
    }
    return t.imageUrl || null;
  }

  // Lista de la API -> [{ id, title, image, background }] (máx. 8, PS4/PS5, última partida primero).
  function mapGames(titles) {
    var list = [];
    for (var i = 0; i < titles.length; i++) {
      var t = titles[i];
      if (!t || CATEGORIES.indexOf(t.category) === -1) continue;
      list.push(t);
    }
    list.sort(function (a, b) {
      var x = a.lastPlayedDateTime || '', y = b.lastPlayedDateTime || '';
      return x < y ? 1 : (x > y ? -1 : 0);
    });
    var games = [];
    for (var j = 0; j < list.length && games.length < MAX_GAMES; j++) {
      var g = list[j];
      games.push({
        id: g.titleId,
        title: g.localizedName || g.name || '',
        image: withWidth(g.localizedImageUrl || g.imageUrl, 480),
        background: withWidth(pickBackground(g), 1920)
      });
    }
    return games;
  }

  // Valida juegos ya mapeados (empaquetados o de la caché); null si el formato no vale.
  function validGames(games) {
    if (!isArray(games)) return null;
    var out = [];
    for (var i = 0; i < games.length && out.length < MAX_GAMES; i++) {
      var g = games[i];
      if (!g || typeof g.id !== 'string' || typeof g.title !== 'string') return null;
      out.push({
        id: g.id,
        title: g.title,
        image: typeof g.image === 'string' ? g.image : null,
        background: typeof g.background === 'string' ? g.background : null
      });
    }
    return out;
  }

  var SERVICE_TIMEOUT_MS = 3000;

  function create(http, storage, now, config) {
    // Caché de localStorage: { at, games, generatedAt, authError, npssoExpiresAt }.
    function readCache() {
      try {
        var c = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
        var games = c && validGames(c.games);
        if (!games || !games.length) return null;
        return {
          games: games,
          generatedAt: Number(c.generatedAt) || 0,
          authError: !!c.authError,
          npssoExpiresAt: Number(c.npssoExpiresAt) || 0
        };
      } catch (e) {
        return null;
      }
    }

    function cached() {
      var c = readCache();
      return c ? c.games : null;
    }

    function save(games, meta) {
      try {
        storage.setItem(CACHE_KEY, JSON.stringify({
          at: now(), games: games, generatedAt: meta.generatedAt,
          authError: !!meta.authError, npssoExpiresAt: meta.npssoExpiresAt
        }));
      } catch (e) { /* lleno */ }
    }

    function meta(src) {
      return {
        generatedAt: Number(src && src.generatedAt) || 0,
        authError: !!(src && src.authError),
        npssoExpiresAt: Number(src && src.npssoExpiresAt) || 0
      };
    }

    // Resultado { err, games } para unos datos válidos (games) con sus metadatos.
    function evaluate(m, games) {
      var shown = games.length ? games : cached();
      if (m.authError || (m.npssoExpiresAt && m.npssoExpiresAt < now() + WARN_MS)) {
        return { err: error('AUTH_EXPIRED', 'Renovar el NPSSO de PSN'), games: shown };
      }
      if (!games.length) return { err: error('NO_DATA', 'Sin juegos nuevos de PSN'), games: shown };
      return { err: null, games: games };
    }

    var current = null; // metadatos de lo que se muestra

    function compute() {
      if (!config) return { err: error('NO_CONFIG', 'PSN sin configurar'), games: cached() };
      var games = validGames(config.games);
      if (!games) return { err: error('BAD_RESPONSE', 'Datos de PSN no válidos'), games: cached() };
      var m = meta(config);
      var c = readCache();
      // Gana lo más reciente por generatedAt: la caché puede venir del servicio del PC.
      if (c && c.generatedAt > m.generatedAt) {
        current = meta(c);
        return evaluate(current, c.games);
      }
      current = m;
      if (games.length) save(games, m);
      return evaluate(m, games);
    }

    function isNewer(m) {
      return m.generatedAt > current.generatedAt ||
        (m.generatedAt === current.generatedAt && m.authError !== current.authError);
    }

    // Pide los juegos al servicio del PC; todo error se ignora en silencio.
    function fetchService(cb) {
      var url = config && config.serviceUrl;
      if (!url || !current || !http || typeof http.request !== 'function') return;
      try {
        http.request({ method: 'GET', url: url, timeout: SERVICE_TIMEOUT_MS }, function (err, res) {
          try {
            if (err || !res || res.status !== 200) return;
            var data = JSON.parse(res.text);
            var games = data && validGames(data.games);
            if (!games || !games.length) return;
            var m = meta(data);
            if (!m.generatedAt || !isNewer(m)) return;
            current = m;
            save(games, m);
            var r = evaluate(m, games);
            cb(r.err, r.games);
          } catch (e) { /* respuesta inválida o fallo del callback: se ignora */ }
        });
      } catch (e) { /* sin red */ }
    }

    function recentGames(cb) {
      var result;
      try {
        result = compute();
      } catch (e) {
        result = { err: error('BAD_RESPONSE', 'Error inesperado'), games: cached() };
      }
      cb(result.err, result.games);
      fetchService(cb);
    }

    return { recentGames: recentGames, cached: cached };
  }

  var api = { create: create, mapGames: mapGames };

  Panel.exportModule('psn', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
