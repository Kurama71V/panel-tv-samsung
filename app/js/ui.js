(function (Panel, mod) {
  // Funciones de interfaz. No toca document/window al cargar (se usa en tests con Node).

  function greeting(hour) {
    if (hour >= 6 && hour <= 12) return 'Buenos días';
    if (hour >= 13 && hour <= 20) return 'Buenas tardes';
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
      section.appendChild(list);
      container.appendChild(section);
      result.push({ id: row.id, items: row.items, elements: elements });
    }
    return result;
  }

  var api = {
    greeting: greeting,
    formatClock: formatClock,
    visibleRows: visibleRows,
    renderRows: renderRows
  };

  Panel.exportModule('ui', api, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
