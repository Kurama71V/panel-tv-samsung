(function (Panel, mod) {
  // Vídeos nuevos de las suscripciones de YouTube (OAuth device flow + YouTube Data API v3 + RSS).
  //
  // create(http, storage, now, config) -> { status, startLogin, pollLogin, pollInterval, latestVideos, cached }
  //   config = { clientId, clientSecret } (config.local.js); sin config todo falla con NO_CONFIG.
  //   status() -> 'needs_login' | 'ready'
  //   startLogin(cb(err, { userCode, verificationUrl }))
  //   pollLogin(cb(err, done)): done=true al aprobar; err.code NO_LOGIN | DENIED | EXPIRED | NETWORK | BAD_RESPONSE
  //   pollInterval() -> ms entre sondeos (sube con slow_down)
  //   latestVideos(cb(err, videos)): videos = [{ videoId, title, channel, image, publishedAt }] (máx. 10).
  //     En error, videos = la caché si hay (o null). err.code: NO_CONFIG | AUTH_EXPIRED | NETWORK | BAD_RESPONSE.
  // Los tokens viven solo en storage (panel.youtube.tokens). Nunca se registran.

  var DEVICE_URL = 'https://oauth2.googleapis.com/device/code';
  var TOKEN_URL = 'https://oauth2.googleapis.com/token';
  var SUBS_URL = 'https://www.googleapis.com/youtube/v3/subscriptions?mine=true&part=snippet&maxResults=50&order=relevance';
  var FEED_URL = 'https://www.youtube.com/feeds/videos.xml?channel_id=';
  var SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
  var TOKENS_KEY = 'panel.youtube.tokens';
  var CACHE_KEY = 'panel.youtube.cache';
  var CHANNELS_KEY = 'panel.youtube.channels';
  var CHANNELS_TTL = 24 * 60 * 60 * 1000;
  var MAX_CHANNELS = 15;
  var MAX_VIDEOS = 10;
  var SKEW_MS = 60 * 1000;
  var FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

  function error(code, message) {
    return { code: code, message: message || code };
  }

  function isArray(x) {
    return Object.prototype.toString.call(x) === '[object Array]';
  }

  function form(obj) {
    var parts = [];
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
    }
    return parts.join('&');
  }

  function parse(res) {
    try { return JSON.parse(res.text); } catch (e) { return null; }
  }

  function rssModule() {
    return typeof module !== 'undefined' ? require('./rss.js') : Panel.rss;
  }

  function create(http, storage, now, config) {
    var pending = null; // { deviceCode, interval (ms), expiresAt }

    function load(key) {
      try { return JSON.parse(storage.getItem(key) || 'null'); } catch (e) { return null; }
    }
    function store(key, value) {
      try { storage.setItem(key, JSON.stringify(value)); } catch (e) { /* lleno */ }
    }
    function drop(key) {
      try {
        if (typeof storage.removeItem === 'function') storage.removeItem(key); else storage.setItem(key, 'null');
      } catch (e) { /* nada */ }
    }

    function tokens() {
      var t = load(TOKENS_KEY);
      return t && typeof t.refresh_token === 'string' && t.refresh_token ? t : null;
    }

    function status() {
      return config && config.clientId && tokens() ? 'ready' : 'needs_login';
    }

    function post(url, body, cb) {
      http.request({ method: 'POST', url: url, headers: FORM, body: form(body) }, function (err, res) {
        if (err || !res) { cb(error('NETWORK', 'Sin conexión')); return; }
        cb(null, res, parse(res));
      });
    }

    // --- Login (device flow)
    function startLogin(cb) {
      if (!config || !config.clientId) { cb(error('NO_CONFIG', 'YouTube sin configurar')); return; }
      post(DEVICE_URL, { client_id: config.clientId, scope: SCOPE }, function (err, res, data) {
        if (err) { cb(err); return; }
        if (res.status !== 200 || !data || !data.device_code || !data.user_code) {
          cb(error('BAD_RESPONSE', 'Google rechazó la petición'));
          return;
        }
        pending = {
          deviceCode: data.device_code,
          interval: (Number(data.interval) || 5) * 1000,
          expiresAt: now() + (Number(data.expires_in) || 1800) * 1000
        };
        cb(null, { userCode: data.user_code, verificationUrl: data.verification_url || data.verification_uri || 'https://www.google.com/device' });
      });
    }

    function pollInterval() {
      return pending ? pending.interval : 5000;
    }

    function pollLogin(cb) {
      if (!pending) { cb(error('NO_LOGIN', 'No hay conexión en curso')); return; }
      if (now() > pending.expiresAt) { pending = null; cb(error('EXPIRED', 'El código ha caducado')); return; }
      post(TOKEN_URL, {
        client_id: config.clientId,
        client_secret: config.clientSecret || '',
        device_code: pending.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      }, function (err, res, data) {
        if (err) { cb(err); return; }
        if (res.status === 200 && data && data.access_token) {
          store(TOKENS_KEY, {
            access_token: data.access_token,
            refresh_token: data.refresh_token || '',
            expiresAt: now() + (Number(data.expires_in) || 3600) * 1000
          });
          pending = null;
          cb(null, true);
          return;
        }
        var code = data && data.error;
        if (code === 'authorization_pending') { cb(null, false); return; }
        if (code === 'slow_down') { pending.interval += 5000; cb(null, false); return; }
        if (code === 'expired_token') { pending = null; cb(error('EXPIRED', 'El código ha caducado')); return; }
        if (code === 'access_denied') { pending = null; cb(error('DENIED', 'Acceso denegado')); return; }
        cb(error('BAD_RESPONSE', 'Respuesta inesperada de Google'));
      });
    }

    // --- Access token (con refresh)
    function accessToken(cb) {
      var t = tokens();
      if (!t) { cb(error('AUTH_EXPIRED', 'Hay que conectar YouTube')); return; }
      if (t.access_token && Number(t.expiresAt) > now() + SKEW_MS) { cb(null, t.access_token); return; }
      post(TOKEN_URL, {
        client_id: config.clientId,
        client_secret: config.clientSecret || '',
        refresh_token: t.refresh_token,
        grant_type: 'refresh_token'
      }, function (err, res, data) {
        if (err) { cb(err); return; } // sin red: se conservan los tokens
        if (res.status === 200 && data && data.access_token) {
          store(TOKENS_KEY, {
            access_token: data.access_token,
            refresh_token: data.refresh_token || t.refresh_token,
            expiresAt: now() + (Number(data.expires_in) || 3600) * 1000
          });
          cb(null, data.access_token);
          return;
        }
        if (res.status === 400 || res.status === 401) {
          drop(TOKENS_KEY);
          cb(error('AUTH_EXPIRED', 'Hay que volver a conectar YouTube'));
          return;
        }
        cb(error('BAD_RESPONSE', 'No se pudo renovar el acceso'));
      });
    }

    // --- Suscripciones (caché 24 h)
    function channels(cb) {
      var c = load(CHANNELS_KEY);
      if (c && isArray(c.ids) && c.ids.length && now() - Number(c.at) < CHANNELS_TTL && now() >= Number(c.at)) {
        cb(null, c.ids);
        return;
      }
      accessToken(function (err, token) {
        if (err) { cb(err); return; }
        http.request({ method: 'GET', url: SUBS_URL, headers: { Authorization: 'Bearer ' + token } }, function (err2, res) {
          if (err2 || !res) { cb(error('NETWORK', 'Sin conexión')); return; }
          var data = parse(res);
          if (res.status === 401) {
            // El access token no vale: forzar refresh la próxima vez.
            var t = tokens();
            if (t) { t.expiresAt = 0; store(TOKENS_KEY, t); }
            cb(error('NETWORK', 'Token rechazado; se reintentará'));
            return;
          }
          if (res.status !== 200 || !data || !isArray(data.items)) { cb(error('BAD_RESPONSE', 'Suscripciones no válidas')); return; }
          var ids = [];
          for (var i = 0; i < data.items.length && ids.length < MAX_CHANNELS; i++) {
            var s = data.items[i] && data.items[i].snippet;
            var id = s && s.resourceId && s.resourceId.channelId;
            if (typeof id === 'string' && id) ids.push(id);
          }
          if (ids.length) store(CHANNELS_KEY, { at: now(), ids: ids });
          cb(null, ids);
        });
      });
    }

    // --- Caché de vídeos
    function validVideos(list) {
      if (!isArray(list)) return null;
      var out = [];
      for (var i = 0; i < list.length && out.length < MAX_VIDEOS; i++) {
        var v = list[i];
        if (!v || typeof v.videoId !== 'string' || typeof v.title !== 'string') return null;
        out.push({
          videoId: v.videoId, title: v.title,
          channel: typeof v.channel === 'string' ? v.channel : '',
          image: typeof v.image === 'string' ? v.image : null,
          publishedAt: typeof v.publishedAt === 'string' ? v.publishedAt : ''
        });
      }
      return out;
    }

    function cached() {
      var c = load(CACHE_KEY);
      var v = c && validVideos(c.videos);
      return v && v.length ? v : null;
    }

    function fail(err, cb) {
      cb(err, cached());
    }

    function fetchFeeds(ids, cb) {
      var remaining = ids.length;
      var all = [];
      var okCount = 0;
      function one(id) {
        http.request({ method: 'GET', url: FEED_URL + encodeURIComponent(id) }, function (err, res) {
          try {
            if (!err && res && res.status === 200) {
              okCount++;
              var vids = rssModule().parseYoutubeFeed(res.text);
              for (var i = 0; i < vids.length; i++) all.push(vids[i]);
            }
          } catch (e) { /* canal ilegible: se ignora */ }
          remaining--;
          if (remaining === 0) cb(okCount, all);
        });
      }
      for (var i = 0; i < ids.length; i++) one(ids[i]);
    }

    function latestVideos(cb) {
      if (!config || !config.clientId) { fail(error('NO_CONFIG', 'YouTube sin configurar'), cb); return; }
      if (status() !== 'ready') { fail(error('AUTH_EXPIRED', 'Hay que conectar YouTube'), cb); return; }
      channels(function (err, ids) {
        if (err) { fail(err, cb); return; }
        if (!ids.length) { cb(null, []); return; }
        fetchFeeds(ids, function (okCount, all) {
          if (!okCount) { fail(error('NETWORK', 'No se pudieron leer los canales'), cb); return; }
          var seen = {};
          var uniq = [];
          for (var i = 0; i < all.length; i++) {
            if (seen[all[i].videoId]) continue;
            seen[all[i].videoId] = true;
            uniq.push(all[i]);
          }
          uniq.sort(function (a, b) {
            return a.publishedAt < b.publishedAt ? 1 : (a.publishedAt > b.publishedAt ? -1 : 0);
          });
          var videos = [];
          for (var j = 0; j < uniq.length && videos.length < MAX_VIDEOS; j++) {
            var u = uniq[j];
            videos.push({
              videoId: u.videoId, title: u.title, channel: u.channel,
              image: 'https://i.ytimg.com/vi/' + u.videoId + '/mqdefault.jpg',
              publishedAt: u.publishedAt
            });
          }
          store(CACHE_KEY, { at: now(), videos: videos });
          cb(null, videos);
        });
      });
    }

    return {
      status: status, startLogin: startLogin, pollLogin: pollLogin, pollInterval: pollInterval,
      latestVideos: latestVideos, cached: cached
    };
  }

  var api = { create: create };

  Panel.exportModule('youtube', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
