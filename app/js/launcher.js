(function (Panel, mod) {
  // Lanzador de apps y cambio de fuente HDMI. Recibe el objeto `tizen`.
  var SOURCE_APP = 'com.samsung.tv.coba.source';

  function noop() {}

  // Los hooks del llamador no deciden el fallback: un throw suyo se ignora aquí.
  function safe(fn, arg) {
    try { fn(arg); } catch (e) { /* fallo del hook */ }
  }

  function findHdmi(v, number) {
    var all = (v.connected || []).concat(v.disconnected || []);
    for (var i = 0; i < all.length; i++) {
      if (all[i].type === 'HDMI' && all[i].number === number) return all[i];
    }
    return null;
  }

  function create(tizenApi, hooks) {
    hooks = hooks || {};
    var onError = hooks.onError || noop;
    var onLaunched = hooks.onLaunched || noop;
    var busy = false;

    function launchApp(tile) {
      tizenApi.application.launch(tile.appId, function () {
        busy = false;
        safe(onLaunched, tile);
      }, function () {
        busy = false;
        onError('No se pudo abrir ' + tile.name);
      });
    }

    function hdmiFail(tile) {
      var done = function () { busy = false; };
      try {
        tizenApi.application.launch(SOURCE_APP, done, done);
      } catch (e) {
        busy = false;
      }
      onError('No se pudo cambiar a ' + tile.name);
    }

    function switchHdmi(tile) {
      try {
        tizenApi.systeminfo.getPropertyValue('VIDEOSOURCE', function (v) {
          var src = v ? findHdmi(v, tile.hdmi) : null;
          if (!src) { hdmiFail(tile); return; }
          try {
            tizenApi.tvwindow.setSource(src, function () {
              safe(onLaunched, tile);
              safe(function () { tizenApi.application.getCurrentApplication().exit(); });
            }, function () { hdmiFail(tile); });
          } catch (e) { hdmiFail(tile); }
        }, function () { hdmiFail(tile); });
      } catch (e) { hdmiFail(tile); }
    }

    function launchTile(tile) {
      if (busy) return false;
      busy = true;
      if (tile.kind === 'hdmi') {
        switchHdmi(tile);
      } else {
        try { launchApp(tile); } catch (e) {
          busy = false;
          onError('No se pudo abrir ' + tile.name);
        }
      }
      return true;
    }

    return { launchTile: launchTile, isBusy: function () { return busy; } };
  }

  function connectedHdmi(tizenApi, cb) {
    try {
      tizenApi.systeminfo.getPropertyValue('VIDEOSOURCE', function (v) {
        var out = [];
        var list = (v && v.connected) || [];
        for (var i = 0; i < list.length; i++) {
          if (list[i].type === 'HDMI') out.push(list[i].number);
        }
        out.sort(function (a, b) { return a - b; });
        cb(out);
      }, function () { cb([]); });
    } catch (e) { cb([]); }
  }

  Panel.exportModule('launcher', { create: create, connectedHdmi: connectedHdmi }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
