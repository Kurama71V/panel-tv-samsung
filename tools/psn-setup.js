// Configuración de PSN en el PC (Node). Uso: node tools/psn-setup.js
// Lee secrets/psn.json (npsso), obtiene un refresh token con psn-api y lo guarda en
// secrets/psn-tokens.json. Después comprueba "juegos recientes" e imprime solo
// recuentos y títulos. NUNCA imprime tokens ni el NPSSO.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const psn = require('psn-api');

const root = path.resolve(__dirname, '..');
const secretsDir = path.join(root, 'secrets');
const psnFile = path.join(secretsDir, 'psn.json');
const tokensFile = path.join(secretsDir, 'psn-tokens.json');

// Quita cualquier secreto conocido de un texto antes de mostrarlo.
function scrub(text, secrets) {
  let out = String(text);
  for (const s of secrets) {
    if (s && s.length > 8) out = out.split(s).join('[oculto]');
  }
  return out;
}

async function main() {
  if (!fs.existsSync(psnFile)) {
    console.error('ERROR: falta secrets/psn.json con { onlineId, npsso }.');
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(psnFile, 'utf8'));
  if (!cfg.npsso) {
    console.error('ERROR: secrets/psn.json no tiene "npsso".');
    process.exit(1);
  }
  const secrets = [cfg.npsso];

  let tokens;
  try {
    const code = await psn.exchangeNpssoForAccessCode(cfg.npsso);
    secrets.push(code);
    tokens = await psn.exchangeAccessCodeForAuthTokens(code);
  } catch (e) {
    console.error('ERROR: Sony rechazó el NPSSO (probablemente caducado).');
    console.error('Consigue uno nuevo en https://ca.account.sony.com/api/v1/ssocookie (con la sesión de PSN iniciada)');
    console.error('y guárdalo en secrets/psn.json. Detalle: ' + scrub(e && e.message, secrets).trim().split('\n')[0]);
    process.exit(2);
  }
  if (!tokens || !tokens.refreshToken || !tokens.accessToken) {
    console.error('ERROR: la respuesta de tokens de Sony no trae refresh token (¿NPSSO caducado o límite de peticiones?).');
    process.exit(2);
  }
  secrets.push(tokens.refreshToken, tokens.accessToken, tokens.idToken);

  const refreshTokenExpiresAt = Date.now() + Number(tokens.refreshTokenExpiresIn) * 1000;
  fs.writeFileSync(tokensFile, JSON.stringify({
    refreshToken: tokens.refreshToken,
    refreshTokenExpiresAt: refreshTokenExpiresAt,
    obtainedAt: Date.now()
  }, null, 2));
  console.log('OK, refresh token válido hasta ' + new Date(refreshTokenExpiresAt).toISOString().slice(0, 10) +
    ' (guardado en secrets/psn-tokens.json)');

  // Comprobación de "juegos recientes" (lo mismo que hará la TV). Solo títulos y recuentos.
  const auth = { accessToken: tokens.accessToken };
  try {
    const r = await psn.getRecentlyPlayedGames(auth, { limit: 8, categories: ['ps4_game', 'ps5_native_game'] });
    const games = r.data.gameLibraryTitlesRetrieve.games;
    console.log('getRecentlyPlayedGames: ' + games.length + ' juegos');
    for (const g of games) {
      const host = g.image && g.image.url ? new URL(g.image.url).host : '-';
      console.log('  - ' + g.name + ' [' + g.platform + '] ' + g.lastPlayedDateTime + ' img:' + host);
    }
  } catch (e) {
    console.log('getRecentlyPlayedGames falló: ' + scrub(e && e.message, secrets).slice(0, 200));
  }
  try {
    const r = await psn.getUserPlayedGames(auth, 'me', { limit: 8, categories: 'ps4_game,ps5_native_game' });
    console.log('getUserPlayedGames: ' + r.titles.length + ' de ' + r.totalItemCount);
    for (const t of r.titles) console.log('  - ' + t.name + ' [' + t.category + '] ' + t.lastPlayedDateTime);
  } catch (e) {
    console.log('getUserPlayedGames falló: ' + scrub(e && e.message, secrets).slice(0, 200));
  }
}

main().catch(function (e) {
  console.error('ERROR inesperado: ' + String(e && e.message).slice(0, 200).replace(/[A-Za-z0-9_\-\.]{40,}/g, '[oculto]'));
  process.exit(1);
});
