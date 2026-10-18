// Genera app/js/config.local.js (ignorado por git) desde secrets/. Uso: node tools/build-config.js
// Tolera que falten secrets/psn-tokens.json (psn: null) o secrets/google.json (google: null).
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

const psnTokens = readJson('psn-tokens.json');
const psn = psnTokens && psnTokens.refreshToken
  ? { refreshToken: psnTokens.refreshToken, refreshTokenExpiresAt: Number(psnTokens.refreshTokenExpiresAt) || 0 }
  : null;

const googleRaw = readJson('google.json');
const google = googleRaw && googleRaw.clientId
  ? { clientId: googleRaw.clientId, clientSecret: googleRaw.clientSecret || '' }
  : null;

const config = { psn: psn, google: google };
const content = '// GENERADO por tools/build-config.js desde secrets/. No editar ni subir a git.\n' +
  'var Panel = Panel || {};\n' +
  'Panel.config = ' + JSON.stringify(config, null, 2) + ';\n';
fs.writeFileSync(outFile, content);

let psnInfo = 'no';
if (psn) {
  const days = Math.floor((psn.refreshTokenExpiresAt - Date.now()) / 86400000);
  psnInfo = 'sí (caduca ' + new Date(psn.refreshTokenExpiresAt).toISOString().slice(0, 10) + ', en ' + days + ' días)';
}
console.log('config.local.js generado: psn=' + psnInfo + ', google=' + (google ? 'sí' : 'no'));
