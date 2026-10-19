// Genera app/js/config.local.js (ignorado por git) desde secrets/. Uso: node tools/build-config.js
// Tolera que falten secrets/psn-cache.json (psn: null) o secrets/google.json (google: null).
// PSN: solo se empaquetan los juegos que obtuvo tools/psn-setup.js (la TV no puede pedir
// tokens a Sony); ningún token de PSN llega a la TV.
// No imprime ningún secreto.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const secretsDir = path.join(root, 'secrets');
const outFile = path.join(root, 'app', 'js', 'config.local.js');

function readJson(name) {
  const file = path.join(secretsDir, name);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.warn('AVISO: secrets/' + name + ' no es JSON válido; se ignora.');
    return null;
  }
}

const psnCache = readJson('psn-cache.json');
const psn = psnCache && Array.isArray(psnCache.games)
  ? {
      games: psnCache.games,
      generatedAt: Number(psnCache.generatedAt) || 0,
      authError: !!psnCache.authError,
      npssoExpiresAt: Number(psnCache.npssoExpiresAt) || 0,
      // Nivel y platinos de trofeos (Task 6d); la TV valida los campos.
      profile: psnCache.profile && typeof psnCache.profile === 'object'
        ? { level: psnCache.profile.level, platinum: psnCache.profile.platinum }
        : null,
      // Servicio del PC (tools/psn-service.js) que la TV consulta por la LAN al abrir el panel.
      serviceUrl: 'http://' + (process.env.PANEL_PC_IP || '192.168.1.133') + ':8766/psn/games'
    }
  : null;

const googleRaw = readJson('google.json');
const google = googleRaw && googleRaw.clientId
  ? { clientId: googleRaw.clientId, clientSecret: googleRaw.clientSecret || '' }
  : null;

// El tiempo (Open-Meteo): Castellón de la Plana por defecto; configurable con PANEL_WEATHER_LAT/LON/TZ.
const weather = {
  name: process.env.PANEL_WEATHER_NAME || 'Castellón de la Plana',
  latitude: Number(process.env.PANEL_WEATHER_LAT) || 39.98567,
  longitude: Number(process.env.PANEL_WEATHER_LON) || -0.04935,
  timezone: process.env.PANEL_WEATHER_TZ || 'Europe/Madrid'
};

const config = { psn: psn, google: google, weather: weather };
// Solo para diagnóstico: PANEL_DEBUG_URL=http://<pc>:8765/log envía estados al logserver.
if (process.env.PANEL_DEBUG_URL) config.debugUrl = process.env.PANEL_DEBUG_URL;
const content = '// GENERADO por tools/build-config.js desde secrets/. No editar ni subir a git.\n' +
  'var Panel = Panel || {};\n' +
  'Panel.config = ' + JSON.stringify(config, null, 2) + ';\n';
fs.writeFileSync(outFile, content);

let psnInfo = 'no';
if (psn) {
  psnInfo = psn.games.length + ' juegos de ' + (psn.generatedAt ? new Date(psn.generatedAt).toISOString().slice(0, 16) : '?') +
    (psn.authError ? ', NPSSO RECHAZADO' : '') +
    (psn.npssoExpiresAt ? ', NPSSO caduca ~' + new Date(psn.npssoExpiresAt).toISOString().slice(0, 10) : '');
}
console.log('config.local.js generado: psn=' + psnInfo + ', google=' + (google ? 'sí' : 'no') + (config.debugUrl ? ', debug=sí' : ''));
