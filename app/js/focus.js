(function (Panel, mod) {
  // Navegacion por foco pura. state = { row, col, rows: [[tileIds...], ...] }.
  // No envuelve en los bordes; al cambiar de fila conserva la columna limitada
  // a la longitud de la fila destino; las filas vacias se saltan.

  function clampCol(col, rowArr) {
    var last = rowArr.length - 1;
    if (last < 0) return 0;
    return col > last ? last : col;
  }

  function findRow(rows, from, step) {
    var r = from + step;
    while (r >= 0 && r < rows.length) {
      if (rows[r] && rows[r].length > 0) return r;
      r += step;
    }
    return -1;
  }

  function move(state, key) {
    var rows = state.rows;
    var row = state.row;
    var col = state.col;
    var rowArr = rows[row] || [];
    var nRow = row;
    var nCol = col;

    if (key === 'left') {
      if (col > 0) nCol = clampCol(col - 1, rowArr);
    } else if (key === 'right') {
      if (col < rowArr.length - 1) nCol = col + 1;
    } else if (key === 'up' || key === 'down') {
      var target = findRow(rows, row, key === 'up' ? -1 : 1);
      if (target !== -1) {
        nRow = target;
        nCol = clampCol(col, rows[target]);
      }
    }

    return { row: nRow, col: nCol, rows: rows };
  }

  Panel.exportModule('focus', { move: move }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
