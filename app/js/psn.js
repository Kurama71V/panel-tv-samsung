(function (Panel, mod) {
  // Juegos recientes de PSN.
  //
  // La TV NO puede pedir tokens a Sony: su navegador envía siempre la cabecera Origin y
  // ca.account.sony.com responde 429 (Origin file://) o 403 (otros) — comprobado en la TV
  // y desde el PC. Por eso tools/psn-setup.js (en cada deploy) obtiene los juegos en el PC
  // con psn-api y build-config.js los empaqueta en config.local.js (Panel.config.psn):
  //   { games: [{ id, title, image, background }], generatedAt, authError, npssoExpiresAt }
  // Los juegos se actualizan en cada deploy.
  //
  // create(http, storage, now, config) -> { recentGames(cb), cached() }
  //   http no se usa (se mantiene la firma); storage = getItem/setItem; now = () -> ms.
  // recentGames(cb): cb(null, games) o cb(err, juegosONull); err.code en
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

  function create(http, storage, now, config) {
    function cached() {
      try {
        var c = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
        var games = c && validGames(c.games);
        return games && games.length ? games : null;
      } catch (e) {
        return null;
      }
    }

    function save(games) {
      try { storage.setItem(CACHE_KEY, JSON.stringify({ at: now(), games: games })); } catch (e) { /* lleno */ }
    }

    function recentGames(cb) {
      var result;
      try {
        result = compute();
      } catch (e) {
        result = { err: error('BAD_RESPONSE', 'Error inesperado'), games: cached() };
      }
      cb(result.err, result.games);
    }

    function compute() {
      if (!config) return { err: error('NO_CONFIG', 'PSN sin configurar'), games: cached() };
      var games = validGames(config.games);
      if (!games) return { err: error('BAD_RESPONSE', 'Datos de PSN no válidos'), games: cached() };
      if (games.length) save(games);
      var shown = games.length ? games : cached();
      if (config.authError || (config.npssoExpiresAt && config.npssoExpiresAt < now() + WARN_MS)) {
        return { err: error('AUTH_EXPIRED', 'Renovar el NPSSO de PSN'), games: shown };
      }
      if (!games.length) return { err: error('NO_DATA', 'Sin juegos nuevos de PSN'), games: shown };
      return { err: null, games: games };
    }

    return { recentGames: recentGames, cached: cached };
  }

  var api = { create: create, mapGames: mapGames };

  Panel.exportModule('psn', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
