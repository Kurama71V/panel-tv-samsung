// PSN en el PC (Node). Uso: node tools/psn-setup.js [--deploy]
// La TV no puede pedir tokens a Sony (su navegador envía siempre la cabecera Origin y
// ca.account.sony.com responde 429/403), así que el PC obtiene los juegos recientes y los
// deja en secrets/psn-cache.json; build-config.js los empaqueta en config.local.js.
//  - Reutiliza el refresh token de secrets/psn-tokens.json si le queda >1 día; si no,
//    hace el intercambio NPSSO -> código -> tokens (psn-api).
//  - Si Sony rechaza el NPSSO, marca authError en la caché (la TV muestra el aviso).
//  - --deploy: salida corta (lo llama deploy.ps1).
// NUNCA imprime tokens ni el NPSSO.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const psn = require('psn-api');
const { mapGames } = require('../app/js/psn.js');

const DAY = 24 * 60 * 60 * 1000;
const root = path.resolve(__dirname, '..');
const secretsDir = path.join(root, 'secrets');
const psnFile = path.join(secretsDir, 'psn.json');
const tokensFile = path.join(secretsDir, 'psn-tokens.json');
const cacheFile = path.join(secretsDir, 'psn-cache.json');
const quiet = process.argv.includes('--deploy');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

// Quita cualquier secreto conocido de un texto antes de mostrarlo.
function scrub(text, secrets) {
  let out = String(text);
  for (const s of secrets) if (s && s.length > 8) out = out.split(s).join('[oculto]');
  return out.replace(/[A-Za-z0-9_\-\.]{40,}/g, '[oculto]');
}

function writeCache(fields) {
  const prev = readJson(cacheFile) || {};
  const next = Object.assign({ games: prev.games || [], generatedAt: prev.generatedAt || 0 }, fields);
  fs.writeFileSync(cacheFile, JSON.stringify(next, null, 2));
  return next;
}

async function getRefreshToken(cfg, secrets) {
  const saved = readJson(tokensFile);
  if (saved && saved.refreshToken && saved.refreshTokenExpiresAt > Date.now() + DAY) {
    secrets.push(saved.refreshToken);
    return saved;
  }
  const code = await psn.exchangeNpssoForAccessCode(cfg.npsso);
  secrets.push(code);
  const tokens = await psn.exchangeAccessCodeForAuthTokens(code);
  if (!tokens || !tokens.refreshToken) throw new Error('la respuesta de tokens no trae refresh token');
  secrets.push(tokens.refreshToken, tokens.accessToken, tokens.idToken);
  const out = {
    refreshToken: tokens.refreshToken,
    refreshTokenExpiresAt: Date.now() + Number(tokens.refreshTokenExpiresIn) * 1000,
    obtainedAt: Date.now()
  };
  fs.writeFileSync(tokensFile, JSON.stringify(out, null, 2));
  if (!quiet) console.log('Nuevo refresh token (NPSSO) válido hasta ' + new Date(out.refreshTokenExpiresAt).toISOString().slice(0, 10));
  return out;
}

async function main() {
  const cfg = readJson(psnFile);
  if (!cfg || !cfg.npsso) {
    console.error('PSN: falta secrets/psn.json con { onlineId, npsso }.');
    process.exit(1);
  }
  const npssoExpiresAt = cfg.npssoExpiresApprox ? Date.parse(cfg.npssoExpiresApprox) || 0 : 0;
  const secrets = [cfg.npsso];

  let saved;
  try {
    saved = await getRefreshToken(cfg, secrets);
  } catch (e) {
    writeCache({ authError: true, npssoExpiresAt });
    console.error('PSN ERROR: Sony rechazó el NPSSO (probablemente caducado). Consigue uno nuevo en');
    console.error('https://ca.account.sony.com/api/v1/ssocookie y guárdalo en secrets/psn.json. Detalle: ' +
      scrub(e && e.message, secrets).trim().split('\n')[0]);
    process.exit(2);
  }

  let games;
  try {
    const tokens = await psn.exchangeRefreshTokenForAuthTokens(saved.refreshToken);
    if (!tokens || !tokens.accessToken) throw new Error('refresh sin access token');
    secrets.push(tokens.accessToken, tokens.idToken);
    const r = await psn.getUserPlayedGames({ accessToken: tokens.accessToken }, 'me',
      { limit: 16, categories: 'ps4_game,ps5_native_game' });
    games = mapGames(r.titles);
  } catch (e) {
    // Fallo de red o de Sony: se conservan los juegos anteriores.
    writeCache({ npssoExpiresAt });
    console.error('PSN AVISO: no se pudieron obtener los juegos (' + scrub(e && e.message, secrets).slice(0, 120) +
      '); se mantienen los anteriores.');
    process.exit(3);
  }

  writeCache({ games, generatedAt: Date.now(), authError: false, npssoExpiresAt });
  console.log('OK, refresh token válido hasta ' + new Date(saved.refreshTokenExpiresAt).toISOString().slice(0, 10) +
    '; ' + games.length + ' juegos recientes guardados' + (quiet && games[0] ? ' (último: ' + games[0].title + ')' : ''));
  if (!quiet) for (const g of games) console.log('  - ' + g.title);
}

main().catch(function (e) {
  console.error('PSN ERROR inesperado: ' + String(e && e.message).slice(0, 200).replace(/[A-Za-z0-9_\-\.]{40,}/g, '[oculto]'));
  process.exit(1);
});
