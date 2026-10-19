(function (Panel, mod) {
  // El tiempo actual (Open-Meteo, gratis y sin clave).
  // create(http, storage, now, config) -> { current(cb) }
  //   config = { latitude, longitude, timezone } (por defecto Castellón de la Plana).
  // current(cb): puede llamar a cb dos veces (caché de < 3 h y luego la red).
  //   cb(null, { temp, code, isDay }) o cb(err, cacheONull); err.code = NETWORK | BAD_RESPONSE.
  var CACHE_KEY = 'panel.weather';
  var MAX_AGE_MS = 3 * 60 * 60 * 1000;
  var LOCATION_KEY = 'panel.weather.location'; // ciudad elegida por el usuario
  var DEFAULTS = { name: 'Castellón de la Plana', latitude: 39.98567, longitude: -0.04935, timezone: 'Europe/Madrid' };

  function num(v, def) {
    return typeof v === 'number' && isFinite(v) ? v : def;
  }

  function isNum(n) {
    return typeof n === 'number' && isFinite(n);
  }

  function str(v, def) {
    return typeof v === 'string' && v ? v : def;
  }

  // Ubicación: la guardada (válida) > config > Castellón por defecto.
  function locationFor(config, storage) {
    var cfg = config || {};
    try {
      var s = JSON.parse(storage.getItem(LOCATION_KEY) || 'null');
      if (s && isNum(s.latitude) && isNum(s.longitude)) {
        return { name: str(s.name, ''), latitude: s.latitude, longitude: s.longitude,
          timezone: str(s.timezone, DEFAULTS.timezone) };
      }
    } catch (e) { /* corrupta: se ignora */ }
    var clat = num(cfg.latitude, DEFAULTS.latitude);
    var clon = num(cfg.longitude, DEFAULTS.longitude);
    var isDefault = clat === DEFAULTS.latitude && clon === DEFAULTS.longitude;
    return { name: str(cfg.name, isDefault ? DEFAULTS.name : ''),
      latitude: clat, longitude: clon,
      timezone: str(cfg.timezone, DEFAULTS.timezone) };
  }

  function geocodingUrl(text) {
    return 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(text) +
      '&count=6&language=es';
  }

  // Respuesta del geocoder -> [{ name, label, latitude, longitude, timezone }]
  function parseGeocoding(text) {
    var out = [];
    try {
      var results = JSON.parse(text).results;
      if (Object.prototype.toString.call(results) !== '[object Array]') return [];
      for (var i = 0; i < results.length; i++) {
        var r = results[i];
        if (!r || typeof r.name !== 'string' || !r.name || !isNum(r.latitude) || !isNum(r.longitude)) continue;
        var extra = [];
        if (typeof r.admin1 === 'string' && r.admin1) extra.push(r.admin1);
        if (typeof r.country === 'string' && r.country) extra.push(r.country);
        out.push({
          name: r.name,
          label: extra.length ? r.name + ' — ' + extra.join(', ') : r.name,
          latitude: r.latitude,
          longitude: r.longitude,
          timezone: str(r.timezone, DEFAULTS.timezone)
        });
      }
    } catch (e) { return []; }
    return out;
  }

  function create(http, storage, now, config) {
    var loc = locationFor(config, storage);
    var lat = loc.latitude;
    var lon = loc.longitude;
    var tz = loc.timezone;
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&current=temperature_2m,weather_code,is_day&timezone=' + encodeURIComponent(tz);

    function cached() {
      try {
        var c = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
        if (!c || !isNum(c.temp) || !isNum(c.code) || !isNum(c.at)) return null;
        if ((isNum(c.latitude) && c.latitude !== lat) || (isNum(c.longitude) && c.longitude !== lon)) return null;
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
          storage.setItem(CACHE_KEY, JSON.stringify({ temp: w.temp, code: w.code, isDay: w.isDay, at: now(), latitude: lat, longitude: lon }));
        } catch (e) { /* lleno */ }
        cb(null, w);
      });
    }

    return { current: current };
  }

  Panel.exportModule('weather', { create: create, locationFor: locationFor, parseGeocoding: parseGeocoding, geocodingUrl: geocodingUrl }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
