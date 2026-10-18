// Servicio del PC que mantiene fresca la lista de juegos de PSN para la TV.
// Uso: node tools/psn-service.js   (lo arranca la tarea programada "PanelTV PSN")
//  - Escucha en 0.0.0.0:8766 y solo atiende a direcciones de red local.
//  - GET /psn/games -> { games, generatedAt, authError, npssoExpiresAt, profile? } (de
//    secrets/psn-cache.json). Lista blanca de campos (también por juego y en profile):
//    nunca se sirve nada más de la caché (ni tokens).
//  - Llama a Sony (refreshPsnCache) al arrancar y cada 6 h, sin solapar y sin reintentos.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const root = path.resolve(__dirname, '..');
const cacheFile = path.join(root, 'secrets', 'psn-cache.json');
const logFile = path.join(root, 'out', 'psn-service.log');
const PORT = 8766;
const REFRESH_MS = 6 * 60 * 60 * 1000;
const MAX_LOG = 1024 * 1024;

function isLanAddress(ip) {
  if (typeof ip !== 'string') return false;
  const addr = ip.replace(/^::ffff:/i, '');
  if (addr === '::1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(addr);
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  if (m.slice(1).some(function (x) { return Number(x) > 255; })) return false;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function readCache() {
  try { return JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) { return null; }
}

function isCount(v) { return Number.isInteger(v) && v >= 0; }
function isString(v) { return typeof v === 'string'; }
function isStringOrNull(v) { return v === null || typeof v === 'string'; }

// Lista blanca de campos, cada uno con su validador de forma.
const GAME_FIELDS = {
  id: isString,
  title: isString,
  image: isStringOrNull,
  background: isStringOrNull,
  playMinutes: isCount,
  trophyPercent: function (v) { return isCount(v) && v <= 100; }
};
const PROFILE_FIELDS = { level: isCount, platinum: isCount };

function pick(src, fields) {
  const out = {};
  if (!src || typeof src !== 'object') return out;
  for (const k of Object.keys(fields)) {
    if (fields[k](src[k])) out[k] = src[k];
  }
  return out;
}

function send(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

function createHandler(deps) {
  const readCacheFn = deps.readCache;
  return function (req, res) {
    const ip = req.socket && req.socket.remoteAddress;
    if (!isLanAddress(ip)) return send(res, 403, { error: 'FORBIDDEN' });
    const pathname = String(req.url || '').split('?')[0];
    if (req.method !== 'GET' || pathname !== '/psn/games') return send(res, 404, { error: 'NOT_FOUND' });
    const c = readCacheFn();
    if (!c || !Array.isArray(c.games)) return send(res, 503, { error: 'NO_CACHE' });
    // Solo estos campos: el resto de la caché nunca sale del PC.
    const body = {
      games: c.games.map(function (g) { return pick(g, GAME_FIELDS); }),
      generatedAt: Number(c.generatedAt) || 0,
      authError: !!c.authError,
      npssoExpiresAt: Number(c.npssoExpiresAt) || 0
    };
    const profile = pick(c.profile, PROFILE_FIELDS);
    if (Object.keys(profile).length) body.profile = profile;
    send(res, 200, body);
  };
}

function log(line) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    try { if (fs.statSync(logFile).size > MAX_LOG) fs.writeFileSync(logFile, ''); } catch (e) { /* aún no existe */ }
    fs.appendFileSync(logFile, new Date().toISOString() + ' ' + line + '\n');
  } catch (e) { /* sin log */ }
}

// Línea de log de un refresco; con fallo incluye el code (1 sin config, 2 NPSSO, 3 red/Sony).
function refreshLogLine(r) {
  return 'refresh ok=' + r.ok + ' juegos=' + r.count + ' authError=' + r.authError + (r.ok ? '' : ' code=' + r.code);
}

function start() {
  const { refreshPsnCache } = require('./psn-setup.js');
  let running = false;
  async function refresh() {
    if (running) return;
    running = true;
    try {
      const r = await refreshPsnCache();
      log(refreshLogLine(r));
    } catch (e) {
      log('refresh fallo inesperado: ' + String(e && e.message).slice(0, 120).replace(/[A-Za-z0-9_\-\.]{40,}/g, '[oculto]'));
    } finally {
      running = false;
    }
  }
  const server = http.createServer(createHandler({ readCache: readCache, now: Date.now }));
  server.on('error', function (e) { log('servidor: ' + (e && e.code)); process.exit(1); });
  server.listen(PORT, '0.0.0.0', function () { log('escuchando en :' + PORT); });
  refresh();
  setInterval(refresh, REFRESH_MS);
}

module.exports = { createHandler, isLanAddress, refreshLogLine };

if (require.main === module) start();
