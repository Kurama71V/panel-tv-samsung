// PSN en el PC (Node). Uso: node tools/psn-setup.js [--deploy]
// La TV no puede pedir tokens a Sony (su navegador envía siempre la cabecera Origin y
// ca.account.sony.com responde 429/403), así que el PC obtiene los juegos recientes y los
// deja en secrets/psn-cache.json; build-config.js los empaqueta en config.local.js.
//  - Reutiliza el refresh token de secrets/psn-tokens.json si le queda >1 día; si no,
//    hace el intercambio NPSSO -> código -> tokens (psn-api). Si Sony revoca el refresh token
//    antes de tiempo (invalid_grant), se renueva con el NPSSO en el mismo refresco.
//  - Si Sony rechaza el NPSSO, marca authError en la caché (la TV muestra el aviso).
//  - Extras (Task 6d): minutos jugados (playDuration de la misma lista), % de trofeos de los 5
//    primeros juegos con imagen, el máximo de sus sets (una llamada por lotes) y nivel/platinos
//    del perfil (una llamada). Si fallan, los juegos se guardan igual sin esos campos (el perfil anterior se conserva).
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
  // Si esta vez no hay perfil (fallo de Sony), se conserva el anterior.
  if (!next.profile && prev.profile) next.profile = prev.profile;
  fs.writeFileSync(cacheFile, JSON.stringify(next, null, 2));
  return next;
}

// "PT228H56M33S" (ISO-8601) -> minutos enteros (13736); null si no es válido.
function parsePlayDuration(text) {
  if (typeof text !== 'string') return null;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text);
  if (!m || (m[1] === undefined && m[2] === undefined && m[3] === undefined && m[4] === undefined)) return null;
  const n = function (x) { return x === undefined ? 0 : Number(x); };
  return n(m[1]) * 1440 + n(m[2]) * 60 + n(m[3]) + Math.floor(n(m[4]) / 60);
}

// Añade playMinutes a cada juego desde la respuesta de getUserPlayedGames (por titleId).
function addPlayMinutes(games, titles) {
  const byId = {};
  for (const t of Array.isArray(titles) ? titles : []) if (t && t.titleId) byId[t.titleId] = t;
  return games.map(function (g) {
    const min = byId[g.id] ? parsePlayDuration(byId[g.id].playDuration) : null;
    return min === null ? g : Object.assign({}, g, { playMinutes: min });
  });
}

// Añade trophyPercent desde getUserTrophiesForSpecificTitle ({ titles: [{ npTitleId, trophyTitles }] }).
function addTrophyPercent(games, resp) {
  const byId = {};
  const list = resp && Array.isArray(resp.titles) ? resp.titles : [];
  for (const t of list) {
    // Un juego puede tener varios sets (p. ej. KINGDOM HEARTS Collection): se usa el máximo.
    const sets = t && Array.isArray(t.trophyTitles) ? t.trophyTitles : [];
    let best = null;
    for (const tt of sets) {
      const p = tt ? tt.progress : null;
      if (typeof p === 'number' && isFinite(p) && p >= 0 && p <= 100 && (best === null || p > best)) best = p;
    }
    if (best !== null) byId[t.npTitleId] = Math.round(best);
  }
  return games.map(function (g) {
    return byId[g.id] === undefined ? g : Object.assign({}, g, { trophyPercent: byId[g.id] });
  });
}

// ids cuyos trofeos se piden: los 5 primeros juegos con imagen (los que pinta ui.recentStrip).
const TROPHY_GAMES = 5;
function trophyTitleIds(games) {
  return games.filter(function (g) { return g && typeof g.image === 'string' && g.image; })
    .slice(0, TROPHY_GAMES).map(function (g) { return g.id; });
}

// getUserTrophyProfileSummary -> { level, platinum } (solo los válidos) o null.
function profileFrom(summary) {
  if (!summary) return null;
  const out = {};
  const level = Number(summary.trophyLevel);
  if (summary.trophyLevel !== undefined && summary.trophyLevel !== '' && Number.isInteger(level) && level >= 0) out.level = level;
  const plat = summary.earnedTrophies && summary.earnedTrophies.platinum;
  if (Number.isInteger(plat) && plat >= 0) out.platinum = plat;
  return Object.keys(out).length ? out : null;
}

// Canjea el refresh token; si Sony lo ha revocado antes de tiempo (responde sin access token,
// p. ej. 400 invalid_grant) y no viene recién sacado del NPSSO, renueva con el NPSSO una vez.
// deps = { exchange(refreshToken) -> tokens, renew() -> saved nuevo }. Los errores se propagan.
async function refreshWithFallback(saved, deps) {
  const tokens = await deps.exchange(saved.refreshToken);
  if ((tokens && tokens.accessToken) || saved.fresh) return { saved, tokens };
  const renewed = await deps.renew();
  return { saved: renewed, tokens: await deps.exchange(renewed.refreshToken) };
}

async function getRefreshToken(cfg, secrets, log, force) {
  const saved = force ? null : readJson(tokensFile);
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
  if (!quiet) log('Nuevo refresh token (NPSSO) válido hasta ' + new Date(out.refreshTokenExpiresAt).toISOString().slice(0, 10));
  return Object.assign({ fresh: true }, out); // fresh no se guarda en disco
}

// Refresca secrets/psn-cache.json. Reutilizable (CLI y tools/psn-service.js).
// opts.log / opts.error: funciones de salida (por defecto mudas). Nunca imprime secretos.
// -> { ok, count, authError, code } (code = código de salida del CLI: 0, 1, 2 o 3)
async function refreshPsnCache(opts) {
  const log = (opts && opts.log) || function () {};
  const err = (opts && opts.error) || function () {};
  const cfg = readJson(psnFile);
  if (!cfg || !cfg.npsso) {
    err('PSN: falta secrets/psn.json con { onlineId, npsso }.');
    return { ok: false, count: 0, authError: false, code: 1 };
  }
  const npssoExpiresAt = cfg.npssoExpiresApprox ? Date.parse(cfg.npssoExpiresApprox) || 0 : 0;
  const secrets = [cfg.npsso];

  function authFailed(e) {
    writeCache({ authError: true, npssoExpiresAt });
    err('PSN ERROR: Sony rechazó el NPSSO (probablemente caducado). Consigue uno nuevo en');
    err('https://ca.account.sony.com/api/v1/ssocookie y guárdalo en secrets/psn.json. Detalle: ' +
      scrub(e && e.message, secrets).trim().split('\n')[0]);
    return { ok: false, count: 0, authError: true, code: 2 };
  }

  let saved;
  try {
    saved = await getRefreshToken(cfg, secrets, log);
  } catch (e) {
    return authFailed(e);
  }

  let games, auth, playedTitles;
  try {
    const fb = await refreshWithFallback(saved, {
      exchange: function (rt) { return psn.exchangeRefreshTokenForAuthTokens(rt); },
      renew: async function () {
        err('PSN AVISO: Sony ha revocado el refresh token; se pide uno nuevo con el NPSSO.');
        try { return await getRefreshToken(cfg, secrets, log, true); } catch (e) { e.npssoRejected = true; throw e; }
      }
    });
    saved = fb.saved;
    const tokens = fb.tokens;
    if (!tokens || !tokens.accessToken) throw new Error('refresh sin access token');
    secrets.push(tokens.accessToken, tokens.idToken);
    auth = { accessToken: tokens.accessToken };
    const r = await psn.getUserPlayedGames(auth, 'me',
      { limit: 16, categories: 'ps4_game,ps5_native_game' });
    playedTitles = r.titles;
    games = mapGames(r.titles);
  } catch (e) {
    if (e && e.npssoRejected) return authFailed(e);
    // Fallo de red o de Sony: se conservan los juegos anteriores.
    writeCache({ npssoExpiresAt });
    err('PSN AVISO: no se pudieron obtener los juegos (' + scrub(e && e.message, secrets).slice(0, 120) +
      '); se mantienen los anteriores.');
    return { ok: false, count: 0, authError: false, code: 3 };
  }

  // Extras: cada bloque por separado; un fallo no impide guardar la lista de juegos.
  games = addPlayMinutes(games, playedTitles);
  const extraErrors = [];
  if (games.length) {
    try {
      const ids = trophyTitleIds(games).join(',');
      if (ids) games = addTrophyPercent(games, await psn.getUserTrophiesForSpecificTitle(auth, 'me', { npTitleIds: ids }));
    } catch (e) {
      extraErrors.push('trofeos: ' + scrub(e && e.message, secrets).slice(0, 120));
    }
  }
  const fields = { games, generatedAt: Date.now(), authError: false, npssoExpiresAt };
  try {
    const profile = profileFrom(await psn.getUserTrophyProfileSummary(auth, 'me'));
    if (profile) fields.profile = profile;
  } catch (e) {
    extraErrors.push('perfil: ' + scrub(e && e.message, secrets).slice(0, 120));
  }
  for (const m of extraErrors) err('PSN AVISO: sin datos extra (' + m + ')');

  const saved2 = writeCache(fields);
  log('OK, refresh token válido hasta ' + new Date(saved.refreshTokenExpiresAt).toISOString().slice(0, 10) +
    '; ' + games.length + ' juegos recientes guardados' + (quiet && games[0] ? ' (último: ' + games[0].title + ')' : ''));
  if (!quiet) {
    for (const g of games) {
      log('  - ' + g.title + ' | ' + (g.playMinutes === undefined ? '?' : g.playMinutes) + ' min | ' +
        (g.trophyPercent === undefined ? '?' : g.trophyPercent) + ' %');
    }
    const p = saved2.profile;
    log('  perfil: ' + (p ? 'nivel ' + p.level + ', ' + p.platinum + ' platinos' + (fields.profile ? '' : ' (anterior)') : 'sin datos'));
  }
  return { ok: true, count: games.length, authError: false, code: 0 };
}

module.exports = { refreshPsnCache, refreshWithFallback,parsePlayDuration, addPlayMinutes, addTrophyPercent, trophyTitleIds, profileFrom };

if (require.main === module) {
  refreshPsnCache({ log: console.log, error: console.error }).then(function (r) {
    process.exit(r.code);
  }, function (e) {
    console.error('PSN ERROR inesperado: ' + String(e && e.message).slice(0, 200).replace(/[A-Za-z0-9_\-\.]{40,}/g, '[oculto]'));
    process.exit(1);
  });
}
