(function (Panel, mod) {
  // Funciones de interfaz. No toca document/window al cargar (se usa en tests con Node).

  // Días 06:00–12:59, tardes 13:00–20:29, noches 20:30–05:59. `minute` es opcional (0).
  function greeting(hour, minute) {
    var t = hour * 60 + (minute || 0);
    if (t >= 6 * 60 && t < 13 * 60) return 'Buenos días';
    if (t >= 13 * 60 && t < 20 * 60 + 30) return 'Buenas tardes';
    return 'Buenas noches';
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function formatClock(date) {
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  // Filas personalizadas que se deben pintar: las que tienen al menos un item.
  function visibleRows(rowsData) {
    var out = [];
    if (!rowsData) return out;
    for (var i = 0; i < rowsData.length; i++) {
      var r = rowsData[i];
      if (r && r.items && r.items.length > 0) out.push(r);
    }
    return out;
  }

  // Desplazamiento horizontal (px hacia la izquierda) de una fila para que el item
  // enfocado se vea entero: 0 mientras quepa; si no, su borde derecho queda en el
  // borde del viewport. Nunca pasa del final de la fila.
  function rowOffset(focusIndex, itemWidth, gap, viewportWidth, itemCount) {
    var step = itemWidth + gap;
    var total = itemCount * itemWidth + Math.max(0, itemCount - 1) * gap;
    var maxOff = Math.max(0, total - viewportWidth);
    var right = focusIndex * step + itemWidth;
    var off = Math.max(0, right - viewportWidth);
    return Math.min(off, maxOff);
  }

  // Desplazamiento (px) de una lista para que el elemento `index` se vea entero,
  // moviéndose lo mínimo desde `current`. Limitado a [0, final de la lista].
  function keepInView(current, index, itemSize, gap, viewSize, itemCount) {
    var step = itemSize + gap;
    var total = itemCount * itemSize + Math.max(0, itemCount - 1) * gap;
    var maxOff = Math.max(0, total - viewSize);
    var top = index * step;
    var off = current;
    if (top < off) off = top;
    if (top + itemSize > off + viewSize) off = top + itemSize - viewSize;
    return Math.max(0, Math.min(off, maxOff));
  }

  // Pinta las filas personalizadas (PSN, YouTube) en `container`, vaciándolo antes.
  // Devuelve [{ id, items, elements }] en el orden pintado, para el foco.
  function renderRows(container, rowsData) {
    var doc = container.ownerDocument;
    while (container.firstChild) container.removeChild(container.firstChild);
    var rows = visibleRows(rowsData);
    var result = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var section = doc.createElement('div');
      section.className = 'prow';
      var h = doc.createElement('div');
      h.className = 'prow-title';
      h.textContent = row.title || '';
      section.appendChild(h);
      var list = doc.createElement('div');
      list.className = 'prow-items';
      var elements = [];
      for (var j = 0; j < row.items.length; j++) {
        var item = row.items[j];
        var card = doc.createElement('div');
        card.className = 'card';
        if (item.image) {
          var img = doc.createElement('img');
          img.src = item.image;
          img.setAttribute('alt', '');
          card.appendChild(img);
        }
        var label = doc.createElement('span');
        label.textContent = item.title || '';
        card.appendChild(label);
        list.appendChild(card);
        elements.push(card);
      }
      var view = doc.createElement('div');
      view.className = 'prow-view';
      view.appendChild(list);
      section.appendChild(view);
      container.appendChild(section);
      result.push({ id: row.id, title: row.title || '', items: row.items, elements: elements, list: list });
    }
    return result;
  }

  // Carátulas para el hero de la PS5: primeros `max` (5) juegos con `image` string no vacía.
  function recentStrip(games, max) {
    var out = [];
    if (!Array.isArray(games)) return out;
    var limit = max > 0 ? max : 5;
    for (var i = 0; i < games.length && out.length < limit; i++) {
      var g = games[i];
      if (g && typeof g.image === 'string' && g.image) out.push({ title: g.title, image: g.image, stats: formatPlayStats(g) });
    }
    return out;
  }

  function isCount(n) {
    return typeof n === 'number' && isFinite(n) && n >= 0;
  }

  // "48 h · 63 %": horas jugadas (hacia abajo; < 1 h -> "<1 h") y % de trofeos del juego.
  function formatPlayStats(game) {
    var parts = [];
    if (!game) return '';
    if (isCount(game.playMinutes)) {
      parts.push(game.playMinutes < 60 ? '<1 h' : Math.floor(game.playMinutes / 60) + ' h');
    }
    if (isCount(game.trophyPercent)) parts.push(Math.round(game.trophyPercent) + ' %');
    return parts.join(' · ');
  }

  // "Nivel 312 · 🏆 12 platinos" (nivel de trofeos y platinos de la cuenta PSN).
  function formatProfile(profile) {
    var parts = [];
    if (!profile) return '';
    if (isCount(profile.level)) parts.push('Nivel ' + Math.floor(profile.level));
    if (isCount(profile.platinum)) {
      var n = Math.floor(profile.platinum);
      parts.push('🏆 ' + n + (n === 1 ? ' platino' : ' platinos'));
    }
    return parts.join(' · ');
  }

  // className con `name` añadida (on) o quitada, sin tocar las demás clases.
  function setClass(className, name, on) {
    var parts = String(className || '').split(/\s+/);
    var out = [];
    var has = false;
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      if (parts[i] === name) {
        if (!on || has) continue;
        has = true;
      }
      out.push(parts[i]);
    }
    if (on && !has) out.push(name);
    return out.join(' ');
  }

  var api = {
    setClass: setClass,
    recentStrip: recentStrip,
    formatPlayStats: formatPlayStats,
    formatProfile: formatProfile,
    greeting: greeting,
    formatClock: formatClock,
    visibleRows: visibleRows,
    rowOffset: rowOffset,
    keepInView: keepInView,
    renderRows: renderRows
  };

  Panel.exportModule('ui', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
