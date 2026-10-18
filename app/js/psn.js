(function (Panel, mod) {
  // Juegos recientes de PSN (API no oficial, la misma que usa la librería psn-api).
  // create(http, storage, now, config) -> { recentGames(cb), cached() }
  //   http    = objeto con request(opts, cb(err, { status, text })) (Panel.http)
  //   storage = getItem/setItem (localStorage)
  //   now     = function () -> ms
  //   config  = { refreshToken, refreshTokenExpiresAt } (Panel.config.psn) o null
  // recentGames(cb): cb(null, games) o cb(err, gamesDeCachéONull); err.code en
  //   AUTH_EXPIRED | NO_CONFIG | NETWORK | HTTP | BAD_RESPONSE.
  // No registra nunca tokens.

  // Copiado de psn-api (exchangeRefreshTokenForAuthTokens, getUserPlayedGames).
  var TOKEN_URL = 'https://ca.account.sony.com/api/authz/v3/oauth/token';
  var BASIC_AUTH = 'Basic MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=';
  var SCOPE = 'psn:mobile.v2.core psn:clientapp';
  var GAMES_URL = 'https://m.np.playstation.com/api/gamelist/v2/users/me/titles';
  var CATEGORIES = ['ps4_game', 'ps5_native_game'];

  var MAX_GAMES = 8;
  var FETCH_LIMIT = 16; // margen por si algún título no es de PS4/PS5
  var WARN_MS = 7 * 24 * 60 * 60 * 1000; // aviso preventivo de caducidad
  var ACCESS_MARGIN_MS = 60 * 1000;
  var AUTH_KEY = 'panel.psn.auth';
  var CACHE_KEY = 'panel.psn.cache';
  // Imagen preferida para el fondo (apaisada) en orden; si no hay, el icono del juego.
  var BG_TYPES = ['SIXTEEN_BY_NINE_BANNER', 'BACKGROUND_LAYER_ART', 'GAMEHUB_COVER_ART', 'FOUR_BY_THREE_BANNER'];

  function error(code, message) {
    return { code: code, message: message || code };
  }

  function readJson(storage, key) {
    try {
      var raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeJson(storage, key, value) {
    try { storage.setItem(key, JSON.stringify(value)); } catch (e) { /* almacenamiento lleno o bloqueado */ }
  }

  function parse(text) {
    try { return JSON.parse(text); } catch (e) { return undefined; }
  }

  function withWidth(url, w) {
    if (!url) return null;
    return url + (url.indexOf('?') === -1 ? '?' : '&') + 'w=' + w;
  }

  function pickBackground(t) {
    var images = t.concept && t.concept.media && t.concept.media.images;
    if (images && images.length) {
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

  function formEncode(params) {
    var parts = [];
    for (var k in params) {
      if (Object.prototype.hasOwnProperty.call(params, k)) {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
      }
    }
    return parts.join('&');
  }

  function create(http, storage, now, config) {
    // Credenciales vigentes: las guardadas en la TV, salvo que la config (deploy) traiga
    // un refresh token que caduque más tarde.
    function loadAuth() {
      var saved = readJson(storage, AUTH_KEY);
      var fromConfig = config && config.refreshToken ? config : null;
      if (saved && saved.refreshToken &&
          (!fromConfig || (saved.refreshTokenExpiresAt || 0) >= (fromConfig.refreshTokenExpiresAt || 0))) {
        return saved;
      }
      if (!fromConfig) return null;
      return { refreshToken: fromConfig.refreshToken, refreshTokenExpiresAt: fromConfig.refreshTokenExpiresAt };
    }

    function cached() {
      var c = readJson(storage, CACHE_KEY);
      return c && c.games && c.games.length ? c.games : null;
    }

    function refresh(auth, cb) {
      http.request({
        method: 'POST',
        url: TOKEN_URL,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Authorization': BASIC_AUTH },
        body: formEncode({
          refresh_token: auth.refreshToken,
          grant_type: 'refresh_token',
          token_format: 'jwt',
          scope: SCOPE
        })
      }, function (err, res) {
        if (err) { cb(err.code ? err : error('NETWORK')); return; }
        if (res.status === 400 || res.status === 401) { cb(error('AUTH_EXPIRED', 'Token de PSN caducado')); return; }
        if (res.status < 200 || res.status >= 300) { cb(error('HTTP', 'PSN token ' + res.status)); return; }
        var body = parse(res.text);
        if (!body || typeof body.access_token !== 'string') { cb(error('BAD_RESPONSE', 'Respuesta de token no válida')); return; }
        var t = now();
        var next = {
          refreshToken: auth.refreshToken,
          refreshTokenExpiresAt: auth.refreshTokenExpiresAt,
          accessToken: body.access_token,
          accessTokenExpiresAt: t + (Number(body.expires_in) || 0) * 1000
        };
        if (body.refresh_token) {
          next.refreshToken = body.refresh_token;
          if (body.refresh_token_expires_in) next.refreshTokenExpiresAt = t + Number(body.refresh_token_expires_in) * 1000;
        }
        writeJson(storage, AUTH_KEY, next);
        cb(null, next);
      });
    }

    function fetchGames(accessToken, cb) {
      http.request({
        method: 'GET',
        url: GAMES_URL + '?limit=' + FETCH_LIMIT + '&categories=' + encodeURIComponent(CATEGORIES.join(',')),
        headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' }
      }, function (err, res) {
        if (err) { cb(err.code ? err : error('NETWORK')); return; }
        if (res.status === 401) { cb(error('UNAUTHORIZED')); return; }
        if (res.status < 200 || res.status >= 300) { cb(error('HTTP', 'PSN juegos ' + res.status)); return; }
        var body = parse(res.text);
        if (!body || Object.prototype.toString.call(body.titles) !== '[object Array]') { cb(error('BAD_RESPONSE', 'Respuesta de juegos no válida')); return; }
        cb(null, mapGames(body.titles));
      });
    }

    function recentGames(cb) {
      var done = false;
      function fail(err) {
        if (done) return;
        done = true;
        cb(err, cached());
      }
      function ok(games) {
        if (done) return;
        done = true;
        writeJson(storage, CACHE_KEY, { at: now(), games: games });
        cb(null, games);
      }

      var auth = loadAuth();
      if (!auth) { fail(error('NO_CONFIG', 'PSN sin configurar')); return; }
      if (!auth.refreshTokenExpiresAt || auth.refreshTokenExpiresAt < now() + WARN_MS) {
        fail(error('AUTH_EXPIRED', 'El token de PSN caduca pronto'));
        return;
      }

      function withFreshToken() {
        refresh(auth, function (err, next) {
          if (err) { fail(err); return; }
          fetchGames(next.accessToken, function (err2, games) {
            if (err2) { fail(err2.code === 'UNAUTHORIZED' ? error('AUTH_EXPIRED', 'PSN rechaza el token') : err2); return; }
            ok(games);
          });
        });
      }

      try {
        if (auth.accessToken && auth.accessTokenExpiresAt > now() + ACCESS_MARGIN_MS) {
          fetchGames(auth.accessToken, function (err, games) {
            if (err && err.code === 'UNAUTHORIZED') { withFreshToken(); return; }
            if (err) { fail(err); return; }
            ok(games);
          });
        } else {
          withFreshToken();
        }
      } catch (e) {
        fail(error('BAD_RESPONSE', 'Error inesperado'));
      }
    }

    return { recentGames: recentGames, cached: cached };
  }

  var api = { create: create, mapGames: mapGames };

  Panel.exportModule('psn', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
