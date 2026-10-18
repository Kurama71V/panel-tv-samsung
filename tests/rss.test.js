var test = require('node:test');
var assert = require('node:assert');
var rss = require('../app/js/rss.js');

var FEED = '<?xml version="1.0" encoding="UTF-8"?>' +
  '<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">' +
  '<link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=UC1"/>' +
  '<id>yt:channel:UC1</id><yt:channelId>UC1</yt:channelId><title>Canal Uno</title>' +
  '<author><name>Canal Uno</name></author>' +
  '<entry><id>yt:video:AAA</id><yt:videoId>AAA</yt:videoId><yt:channelId>UC1</yt:channelId>' +
  '<title>Primer &amp; v&#237;deo</title><published>2026-10-10T10:00:00+00:00</published></entry>' +
  '<entry><id>yt:video:BBB</id><yt:videoId>BBB</yt:videoId><yt:channelId>UC1</yt:channelId>' +
  '<title>Segundo</title><published>2026-10-12T10:00:00+00:00</published></entry>' +
  '</feed>';

test('parseYoutubeFeed extrae ids, títulos, canal y fechas', function () {
  var v = rss.parseYoutubeFeed(FEED);
  assert.strictEqual(v.length, 2);
  assert.deepStrictEqual(v[0], { videoId: 'AAA', title: 'Primer & vídeo', channel: 'Canal Uno', publishedAt: '2026-10-10T10:00:00+00:00' });
  assert.strictEqual(v[1].videoId, 'BBB');
  assert.strictEqual(v[1].title, 'Segundo');
});

test('parseYoutubeFeed con basura devuelve lista vacía', function () {
  assert.deepStrictEqual(rss.parseYoutubeFeed('no es xml'), []);
  assert.deepStrictEqual(rss.parseYoutubeFeed(null), []);
});
