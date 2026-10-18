// Receives log lines POSTed by spike apps on the TV and appends them to spikes/tv-log.txt
var http = require('http');
var fs = require('fs');
var path = require('path');
var file = path.join(__dirname, 'tv-log.txt');

http.createServer(function (req, res) {
  var body = '';
  req.on('data', function (c) { body += c; });
  req.on('end', function () {
    if (req.method === 'POST') fs.appendFileSync(file, new Date().toISOString() + ' ' + body + '\n');
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
    res.end('ok');
  });
}).listen(8765, '0.0.0.0');
console.log('listening on 8765 -> ' + file);
