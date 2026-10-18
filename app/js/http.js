(function (Panel, mod) {
  // Peticiones HTTP con XMLHttpRequest y callbacks (ES5, sin fetch ni Promise).
  // request({ method, url, headers, body, timeout? ms }, cb(err, { status, text })). Error de red / timeout /
  // status 0 -> err = { code: 'NETWORK' }. El callback se llama una sola vez.
  var TIMEOUT_MS = 15000;

  function create(XHR) {
    return function request(opts, cb) {
      var done = false;
      function finish(err, res) {
        if (done) return;
        done = true;
        cb(err, res);
      }
      function netError(msg) {
        finish({ code: 'NETWORK', message: msg || 'Error de red' });
      }
      try {
        var xhr = new XHR();
        xhr.open(opts.method || 'GET', opts.url, true);
        var headers = opts.headers || {};
        for (var k in headers) {
          if (Object.prototype.hasOwnProperty.call(headers, k)) xhr.setRequestHeader(k, headers[k]);
        }
        xhr.timeout = opts.timeout || TIMEOUT_MS;
        xhr.onload = function () {
          if (!xhr.status) { netError('Sin respuesta'); return; }
          finish(null, { status: xhr.status, text: xhr.responseText });
        };
        xhr.onerror = function () { netError(); };
        xhr.ontimeout = function () { netError('Tiempo de espera agotado'); };
        xhr.send(opts.body === undefined ? null : opts.body);
      } catch (e) {
        netError('No se pudo enviar la petición');
      }
    };
  }

  var api = {
    create: create,
    request: function (opts, cb) {
      return create(window.XMLHttpRequest)(opts, cb);
    }
  };

  Panel.exportModule('http', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
