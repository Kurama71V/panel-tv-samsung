(function (Panel, mod) {
  // Catalogo de accesos del panel: orden de la cuadricula y datos de cada tile.
  var TILES = [
    { id: 'ps5', name: 'PlayStation 5', kind: 'hdmi', hdmi: 4, info: 'HDMI 4 · Modo juego',
      logo: 'img/logos/ps5.png', background: 'img/bg/ps5.jpg', accent: '#0070d1' },
    { id: 'switch', name: 'Nintendo Switch', kind: 'hdmi', hdmi: 1, info: 'HDMI 1',
      logo: 'img/logos/switch.png', background: 'img/bg/switch.jpg', accent: '#e60012' },
    { id: 'netflix', name: 'Netflix', kind: 'app', appId: 'org.tizen.netflix-app', info: 'Series y películas',
      logo: 'img/logos/netflix.png', background: 'img/bg/netflix.jpg', accent: '#e50914' },
    { id: 'youtube', name: 'YouTube', kind: 'app', appId: '9Ur5IzDKqV.TizenYouTube', info: 'YouTube oficial',
      logo: 'img/logos/youtube.png', background: 'img/bg/youtube.jpg', accent: '#ff0000' },
    { id: 'tizentube', name: 'TizenTube', kind: 'app', appId: 'xvvl3S1TT1.TizenTubeStandalone',
      info: 'YouTube sin anuncios',
      logo: 'img/logos/tizentube.png', background: 'img/bg/tizentube.jpg', accent: '#c4302b' },
    { id: 'prime', name: 'Prime Video', kind: 'app', appId: 'evKhCgZelL.AmazonIgnitionLauncher2', info: 'Películas y series',
      logo: 'img/logos/prime.png', background: 'img/bg/prime.jpg', accent: '#00a8e1' },
    { id: 'hbo', name: 'HBO Max', kind: 'app', appId: 'cj37Ni3qXM.HBONow', info: 'Series y películas',
      logo: 'img/logos/hbo.png', background: 'img/bg/hbo.jpg', accent: '#6b2fbf' },
    { id: 'mitele', name: 'Mitele', kind: 'app', appId: 'BTqpJutesE.Mitele', info: 'Telecinco, Cuatro y más',
      logo: 'img/logos/mitele.png', background: 'img/bg/mitele.jpg', accent: '#e4007c' },
    { id: 'livetv', name: 'TV', kind: 'app', appId: 'com.samsung.tv.coba.livetv', info: 'Canales de TV',
      logo: 'img/logos/livetv.png', background: 'img/bg/livetv.jpg', accent: '#1428a0' },
    { id: 'settings', name: 'Ajustes', kind: 'app', appId: 'org.tizen.menu', info: 'Ajustes de la TV',
      logo: 'img/logos/settings.png', background: 'img/bg/settings.jpg', accent: '#5f6368' }
  ];

  // Marca de apps conocidas que no estan en los 10 tiles fijos (se ocultan hasta activarlas en Editar panel).
  // layout.merge la aplica a las apps extra cuyo appId coincida.
  var BRANDS = {
    'skysh0WTIM.SkyShowtime': { logo: 'img/logos/skyshowtime.png', background: 'img/bg/skyshowtime.jpg',
      accent: '#5b3df5', info: 'Series y películas' }
  };

  Panel.exportModule('catalog', { TILES: TILES, BRANDS: BRANDS }, mod);
})(typeof module !== 'undefined' ? require('./namespace.js') : Panel,
   typeof module !== 'undefined' ? module : undefined);
