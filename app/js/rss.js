(function (Panel, mod) {
  // Lector del feed RSS/Atom de un canal de YouTube.
  // parseYoutubeFeed(xmlText) -> [{ videoId, title, channel, publishedAt }] (en el orden del feed).
  // Usa DOMParser si existe; si no (Node en tests) o falla, un parser mínimo por regex.

  function decode(s) {
    return String(s)
      .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(parseInt(d, 10)); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function tagText(xml, tag) {
    var m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>').exec(xml);
    return m ? decode(m[1]).replace(/^\s+|\s+$/g, '') : '';
  }

  function parseWithRegex(text) {
    var out = [];
    var first = text.indexOf('<entry');
    var channel = tagText(first === -1 ? text : text.substring(0, first), 'title');
    var re = /<entry[\s>][\s\S]*?<\/entry>/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var e = m[0];
      var id = tagText(e, 'yt:videoId');
      if (!id) continue;
      out.push({ videoId: id, title: tagText(e, 'title'), channel: channel, publishedAt: tagText(e, 'published') });
    }
    return out;
  }

  function childText(parent, name) {
    var nodes = parent.getElementsByTagName(name);
    return nodes.length && nodes[0].textContent ? nodes[0].textContent.replace(/^\s+|\s+$/g, '') : '';
  }

  function parseWithDom(text) {
    var doc = new DOMParser().parseFromString(text, 'text/xml');
    var feed = doc.documentElement;
    if (!feed || doc.getElementsByTagName('parsererror').length) return null;
    var channel = '';
    for (var c = feed.firstChild; c; c = c.nextSibling) {
      if (c.nodeName === 'title') { channel = (c.textContent || '').replace(/^\s+|\s+$/g, ''); break; }
    }
    var entries = doc.getElementsByTagName('entry');
    var out = [];
    for (var i = 0; i < entries.length; i++) {
      var id = childText(entries[i], 'yt:videoId');
      if (!id) continue;
      out.push({ videoId: id, title: childText(entries[i], 'title'), channel: channel, publishedAt: childText(entries[i], 'published') });
    }
    return out;
  }

  function parseYoutubeFeed(xmlText) {
    if (typeof xmlText !== 'string' || !xmlText) return [];
    try {
      if (typeof DOMParser !== 'undefined') {
        var r = parseWithDom(xmlText);
        if (r) return r;
      }
    } catch (e) { /* se usa el parser mínimo */ }
    try {
      return parseWithRegex(xmlText);
    } catch (e2) {
      return [];
    }
  }

  var api = { parseYoutubeFeed: parseYoutubeFeed };

  Panel.exportModule('rss', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
