(function (Panel, mod) {
  // El tiempo actual (Open-Meteo, gratis y sin clave).
  // create(http, storage, now, config) -> { current(cb) }
  //   config = { latitude, longitude, timezone } (por defecto Castellón de la Plana).
  // current(cb): puede llamar a cb dos veces (caché de < 3 h y luego la red).
  //   cb(null, { temp, code, isDay }) o cb(err, cacheONull); err.code = NETWORK | BAD_RESPONSE.
  var CACHE_KEY = 'panel.weather';
  var MAX_AGE_MS = 3 * 60 * 60 * 1000;
  var DEFAULTS = { latitude: 39.98567, longitude: -0.04935, timezone: 'Europe/Madrid' };

  function num(v, def) {
    return typeof v === 'number' && isFinite(v) ? v : def;
  }

  function isNum(n) {
    return typeof n === 'number' && isFinite(n);
  }

  function create(http, storage, now, config) {
    var cfg = config || {};
    var lat = num(cfg.latitude, DEFAULTS.latitude);
    var lon = num(cfg.longitude, DEFAULTS.longitude);
    var tz = typeof cfg.timezone === 'string' && cfg.timezone ? cfg.timezone : DEFAULTS.timezone;
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&current=temperature_2m,weather_code,is_day&timezone=' + encodeURIComponent(tz);

    function cached() {
      try {
        var c = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
        if (!c || !isNum(c.temp) || !isNum(c.code) || !isNum(c.at)) return null;
        if (now() - c.at >= MAX_AGE_MS || c.at > now() + MAX_AGE_MS) return null;
        return { temp: c.temp, code: c.code, isDay: c.isDay ? 1 : 0 };
      } catch (e) {
        return null;
      }
    }

    function parse(text) {
      try {
        var cur = JSON.parse(text).current;
        if (!cur || !isNum(cur.temperature_2m) || !isNum(cur.weather_code)) return null;
        return { temp: cur.temperature_2m, code: cur.weather_code, isDay: cur.is_day ? 1 : 0 };
      } catch (e) {
        return null;
      }
    }

    function current(cb) {
      var c = cached();
      if (c) cb(null, c);
      http.request({ method: 'GET', url: url, timeout: 10000 }, function (err, res) {
        if (err) { cb(err, c); return; }
        var w = res && res.status === 200 ? parse(res.text) : null;
        if (!w) { cb({ code: 'BAD_RESPONSE', message: 'Respuesta del tiempo no válida' }, c); return; }
        try {
          storage.setItem(CACHE_KEY, JSON.stringify({ temp: w.temp, code: w.code, isDay: w.isDay, at: now() }));
        } catch (e) { /* lleno */ }
        cb(null, w);
      });
    }

    return { current: current };
  }

  Panel.exportModule('weather', { create: create }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
