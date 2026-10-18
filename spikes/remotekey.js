// Spike: send remote-control keys to the TV over its WebSocket API.
// Usage: node remotekey.js KEY_HDMI4 [KEY_...]
var fs = require('fs');
var path = require('path');
var tokenFile = path.join(__dirname, '..', 'secrets', 'tv-token.txt');
var token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
var name = Buffer.from('PanelTV').toString('base64');
var url = 'wss://192.168.1.128:8002/api/v2/channels/samsung.remote.control?name=' + name + (token ? '&token=' + token : '');
var keys = process.argv.slice(2);

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
var ws = new WebSocket(url);
ws.onmessage = function (m) {
  var d = JSON.parse(m.data);
  console.log('<-', d.event, d.data && d.data.token ? '(token received)' : '');
  if (d.data && d.data.token) fs.writeFileSync(tokenFile, d.data.token);
  if (d.event === 'ms.channel.connect') {
    keys.forEach(function (k, i) {
      setTimeout(function () {
        console.log('-> ' + k);
        ws.send(JSON.stringify({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: k, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }));
      }, 500 + i * 1500);
    });
    setTimeout(function () { ws.close(); }, 1500 + keys.length * 1500);
  }
};
ws.onerror = function (e) { console.log('error', e.message || e); };
ws.onclose = function () { console.log('closed'); };
