# Panel de inicio TV — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Tizen web (.wgt) "Panel TV" que se abre al encender la TV y ofrece una cuadrícula de accesos (consolas por HDMI + apps) con fondo dinámico, juegos recientes de PSN y vídeos de suscripciones de YouTube.

**Architecture:** App web estática ES5 sin paso de build: scripts clásicos que cuelgan de un namespace global `Panel` y además exportan con `module.exports` para poder testear la lógica pura en Node. La lógica (catálogo, navegación, lanzador, memoria de uso, clientes PSN/YouTube) va en módulos pequeños con dependencias inyectadas (`tizen`, `fetch`/XHR, `storage`, `now`) para testearlos con dobles. Los secretos se generan en un `config.local.js` desde `secrets/` y nunca se versionan. Scripts de PowerShell/Node en `tools/` empaquetan, firman con el perfil `panel-tv` e instalan por `sdb`.

**Tech Stack:** HTML/CSS/JS ES5 (Chromium ~M63 de Tizen 5.0), APIs Tizen (`tizen.application`, `tizen.tvwindow`, `tizen.systeminfo`, `tizen.tvinputdevice`), Node 26 (`node --test`) para tests y scripts de PC, Tizen Studio CLI 6.1 (`C:\tizen-studio`), API no oficial de PSN (constantes de la librería `psn-api`), YouTube Data API v3 + OAuth device flow.

**Spec:** `docs/superpowers/specs/2026-10-18-panel-inicio-tv-design.md`

## Global Constraints

- TV: UE49RU8005UXXC, Tizen 5.0, IP `192.168.1.128`, `sdb` target `192.168.1.128:26101`; PC `192.168.1.133`.
- Firmar SIEMPRE con el perfil `panel-tv` (`tizen package -t wgt -s panel-tv`). Nunca con otro certificado.
- ID de app: package `PanelTV001`, app id `PanelTV001.Panel`, nombre visible `Panel TV`.
- Código de `app/` en ES5 puro: sin `let/const`, arrow functions, clases, template literals, `fetch`, `Promise` sin polyfill, `Object.assign`, `Array.prototype.includes/find`. Usar `XMLHttpRequest` y callbacks.
- Resolución de diseño 1920×1080 (`<meta name="viewport" content="width=1920">`).
- PS5 = HDMI 4, Nintendo Switch = HDMI 1.
- IDs de apps: Netflix `org.tizen.netflix-app`, YouTube `9Ur5IzDKqV.TizenYouTube`, TizenTube `xvvl3S1TT1.TizenTubeStandalone`, Prime Video `evKhCgZelL.AmazonIgnitionLauncher2`, HBO Max `cj37Ni3qXM.HBONow`, Mitele `BTqpJutesE.Mitele`, Ajustes `com.samsung.tv.coba.setting`, TV en directo `com.samsung.tv.coba.livetv`, menú de fuentes (respaldo) `com.samsung.tv.coba.source`.
- Cambio de HDMI: objeto de `tizen.systeminfo.getPropertyValue('VIDEOSOURCE')` (buscar en `connected.concat(disconnected)`) → `tizen.tvwindow.setSource(src, ok, err)` → en `ok`, `tizen.application.getCurrentApplication().exit()`.
- UI en español. Cabecera: saludo según hora + reloj. Sin tiempo meteorológico en v1.
- Secretos solo en `secrets/` y `app/js/config.local.js`, ambos en `.gitignore`. Nunca loguear tokens.
- Si internet/PSN/YouTube fallan, la cuadrícula se pinta y funciona igual; las filas personalizadas se ocultan o muestran caché.
- Arranque en frío < 2 s con recursos empaquetados (imágenes optimizadas: fondos JPG 1920×1080 ≤ 300 KB, logos PNG/SVG ≤ 50 KB).

## Review Focus

1. **Sin internet al encender** → cuadrícula visible y operativa al instante; filas PSN/YouTube muestran caché o se ocultan sin errores visibles. (Test en Task 6 y Task 7: cliente devuelve error → `renderRows` no lanza y oculta la fila.)
2. **Consola apagada al elegir PS5/Switch** → igualmente cambia a la entrada (la TV mostrará "sin señal"); nunca se queda bloqueado en el panel. (Test en Task 3: fuente en `disconnected` → se llama a `setSource` igual.)
3. **Token PSN caducado o inválido** → aviso visible "Renueva el token de PSN" y el resto funciona. (Test en Task 6: refresh responde 400 → `onAuthExpired` llamado, sin excepción.)
4. **App desinstalada** (p. ej. borras HBO) → `launch` falla → aviso breve "No se pudo abrir HBO Max" y el foco sigue en el panel. (Test en Task 3.)
5. **Teclas rápidas / tecla Atrás** → Atrás en la cuadrícula no cierra el panel (es la pantalla de inicio); pulsaciones repetidas de OK no lanzan dos veces. (Test en Task 3: segundo `launchTile` mientras hay uno en curso se ignora.)

---

### Task 0: Proyecto, app vacía y despliegue

**Files:**
- Create: `package.json` (solo `"scripts": {"test": "node --test tests/"}`, sin dependencias)
- Create: `app/config.xml`, `app/index.html`, `app/css/panel.css`, `app/js/namespace.js`, `app/icon.png` (117×117)
- Create: `tools/deploy.ps1`
- Modify: `.gitignore` (añadir `app/js/config.local.js`, `out/`, `spikes/tv-log.txt`)
- Test: `tests/namespace.test.js`

**Interfaces:**
- Produces: `app/js/namespace.js` define `var Panel = Panel || {};` y el helper `Panel.exportModule(name, obj)` que hace `Panel[name] = obj` y, si existe `module`, `module.exports = obj`. Todos los módulos de `app/js/` lo usan.
- Produces: `tools/deploy.ps1 [-NoLaunch]` empaqueta `app/` → `out/PanelTV.wgt` con perfil `panel-tv`, instala en `192.168.1.128:26101` y lanza `PanelTV001.Panel`; sale con código ≠ 0 si cualquier paso falla.

- [ ] **Step 1:** `git init`, primer commit con `.gitignore`, `docs/`, `spikes/` (sin `secrets/`). Verificar con `git status` que `secrets/psn.json` no aparece.
- [ ] **Step 2: Test que falla** — `tests/namespace.test.js`: `require('../app/js/namespace.js')` exporta `exportModule`; tras `exportModule('X', {a:1})` el objeto se devuelve por `module.exports` en un módulo de prueba.
- [ ] **Step 3:** `npm test` → FAIL (módulo no existe).
- [ ] **Step 4:** Implementar `namespace.js`; `config.xml` con privilegios `application.launch`, `application.info`, `tv.inputdevice`, `tv.window`, `internet`, `<access origin="*" subdomains="true"/>`, `tizen:profile name="tv-samsung"`, `hwkey-event="enable"`; `index.html` que carga los scripts y muestra "Panel TV".
- [ ] **Step 5:** `npm test` → PASS.
- [ ] **Step 6:** `powershell -File tools/deploy.ps1` → salida contiene `Tizen application is successfully installed` y `successfully launched`; en la TV se ve "Panel TV".
- [ ] **Step 7:** Commit `feat: esqueleto de la app Panel TV y script de despliegue`.

### Task 1: Spike de riesgos R1, R4, R5 (desechable)

Usar la app `spikes/diag` (`PnlDiag002.Diag`) y `spikes/logserver.js` (POST a `http://192.168.1.133:8765/log`). Sin tests; el resultado es texto en el spec.

- [ ] **Step 1 (R4 – red):** desde la TV, XHR GET a `https://ca.account.sony.com/api/v1/ssocookie`, POST a `https://oauth2.googleapis.com/device/code` (sin credenciales, se espera 400/401 con cuerpo JSON) y GET `https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw`. Éxito = `status` > 0 y `responseText` legible (no bloqueado por CORS).
- [ ] **Step 2 (R5 – deep link):** probar en orden, con un ID de vídeo fijo (`dQw4w9WgXcQ`): `launchAppControl` a `xvvl3S1TT1.TizenTubeStandalone` y a `9Ur5IzDKqV.TizenYouTube` con operación `http://tizen.org/appcontrol/operation/view` y `ApplicationControlData('PAYLOAD', ['{"values":"v=dQw4w9WgXcQ"}'])`; luego con `uri` `https://www.youtube.com/watch?v=dQw4w9WgXcQ`. El usuario confirma cuál abre el vídeo directamente.
- [ ] **Step 3 (R1 – arranque):** con el usuario: activar "Ejecutar automáticamente la última aplicación"; abrir PanelDiag; apagar/encender (normal, no reinicio largo). Anotar si vuelve a PanelDiag. Repetir abriendo Netflix desde PanelDiag antes de apagar y anotar qué abre.
- [ ] **Step 4:** Escribir los resultados en §8 del spec (R1/R4/R5 → resuelto / limitación / alternativa elegida). Si R4 falla para Sony, Task 6 hace el refresh también en el PC (ver nota en Task 6). Commit `docs: resultados del spike R1/R4/R5`.

### Task 2: Catálogo de accesos y navegación por foco

**Files:**
- Create: `app/js/catalog.js`, `app/js/focus.js`
- Test: `tests/catalog.test.js`, `tests/focus.test.js`

**Interfaces:**
- Produces: `Panel.catalog.TILES` — array ordenado de `{ id, name, kind: 'app'|'hdmi', appId?, hdmi?, info, logo, background, accent }`. Orden e ids: `ps5` (hdmi 4, info "HDMI 4 · Modo juego"), `switch` (hdmi 1, "HDMI 1"), `netflix`, `youtube`, `tizentube` (info "YouTube sin anuncios"), `prime`, `hbo`, `mitele`, `livetv` (nombre "TV"), `settings` (nombre "Ajustes"). `logo`/`background` son rutas relativas `img/logos/<id>.png` y `img/bg/<id>.jpg`.
- Produces: `Panel.focus.move(state, key) -> state` puro. `state = { row, col, rows: [[tileIds...], ...] }` donde fila 0 = cuadrícula (5 columnas × 2 filas → `rows[0]` y `rows[1]`), filas siguientes opcionales = PSN y YouTube. `key ∈ 'left'|'right'|'up'|'down'`. No envuelve; al cambiar de fila conserva la columna limitada a la longitud de la fila destino; filas vacías se saltan.

- [ ] **Step 1: Tests que fallan:** `catalog`: 10 tiles, ids únicos, `ps5.hdmi === 4`, `switch.hdmi === 1`, todo `kind:'app'` tiene `appId`. `focus`: `move({row:0,col:4,rows:[[a,b,c,d,e],[f,g,h,i,j]]},'right')` → `col` 4; `'down'` desde `(0,2)` → `(1,2)`; `'down'` desde `(1,4)` a una fila de 2 → `(2,1)`; fila vacía intermedia se salta; `'up'` desde `(0,x)` → igual.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar ambos módulos (ES5).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: catálogo de accesos y navegación por foco`.

### Task 3: Lanzador (apps y HDMI)

**Files:**
- Create: `app/js/launcher.js`
- Test: `tests/launcher.test.js` (con un `fakeTizen` que registra llamadas)

**Interfaces:**
- Consumes: tiles de `Panel.catalog.TILES`.
- Produces: `Panel.launcher.create(tizenApi, hooks) -> { launchTile(tile), isBusy() }`; `hooks = { onError(message), onLaunched(tile) }`. Para `kind:'app'`: `tizen.application.launch(appId, ok, err)`. Para `kind:'hdmi'`: VIDEOSOURCE → `setSource` → `exit()`. Mientras una llamada está en curso `launchTile` se ignora (devuelve `false`). Si la fuente no aparece en VIDEOSOURCE o `setSource` falla → `launch('com.samsung.tv.coba.source')` y `onError('No se pudo cambiar a ' + name)`.
- Produces: `Panel.launcher.connectedHdmi(tizenApi, cb)` → `cb([numbers])` de HDMI conectados (para el punto verde de consola encendida).

- [ ] **Step 1: Tests que fallan:** app → `launch` llamado con el `appId` y `onLaunched`; error de `launch` → `onError('No se pudo abrir HBO Max')` y `isBusy()` vuelve a `false`; hdmi con fuente en `disconnected` → `setSource` llamado con ese objeto y luego `exit`; fuente inexistente → respaldo `com.samsung.tv.coba.source`; dos `launchTile` seguidos → el segundo devuelve `false`; `connectedHdmi` devuelve `[1,4]` para un VIDEOSOURCE con HDMI1 y HDMI4 conectados.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: lanzador de apps y cambio de HDMI`.

### Task 4: Memoria de uso

**Files:**
- Create: `app/js/usage.js`
- Test: `tests/usage.test.js`

**Interfaces:**
- Produces: `Panel.usage.create(storage, now) -> { record(tileId), last() -> {tileId, at}|null, label(now) -> string|null }`. `storage` con `getItem/setItem` (localStorage o fake); clave `panel.usage`. `label` → `"Última vez: PS5, hace 2 h"` (minutos < 60 → `"hace N min"`, horas < 24 → `"hace N h"`, si no `"hace N días"`). Datos corruptos en storage → se ignoran sin lanzar.

- [ ] **Step 1: Tests que fallan:** record+last; los tres formatos de `label`; JSON corrupto → `last()` es `null`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat: memoria de la última app usada`.

### Task 5: Interfaz, imágenes oficiales y teclado

**Files:**
- Create: `app/js/ui.js`, `app/js/main.js`, `app/img/logos/*.png`, `app/img/bg/*.jpg`, `app/img/SOURCES.md`
- Modify: `app/index.html`, `app/css/panel.css`
- Test: `tests/ui.test.js` (solo funciones puras: `greeting(hour)`, `formatClock(date)`)

**Interfaces:**
- Consumes: `catalog`, `focus`, `launcher`, `usage`.
- Produces: `Panel.ui.greeting(hour)` → `"Buenos días"` (6–12), `"Buenas tardes"` (13–20), `"Buenas noches"` (resto); `Panel.ui.formatClock(date)` → `"HH:MM"`; `Panel.ui.renderRows(container, rowsData)` donde `rowsData = [{ id:'psn'|'youtube', title, items:[{id,title,image,onSelect}] }]` — fila con `items` vacío o `null` no se pinta.
- Produces: `main.js` usa solo las teclas nativas (flechas, OK `13`, Atrás `10009`; no registra teclas extra), aplica el foco inicial a `usage.last()` si existe, cambia fondo con transición de opacidad 400 ms entre dos capas `<div>` (precargar la imagen antes de mostrar), punto verde en tiles de consola según `connectedHdmi` (consulta al arrancar y cada 10 s), Atrás (`10009`) en la cuadrícula = no-op.

- [ ] **Step 1: Tests que fallan:** `greeting(7)`, `greeting(15)`, `greeting(23)`, `formatClock(new Date(2026,0,1,9,5))` → `"09:05"`.
- [ ] **Step 2–4:** FAIL → implementar funciones puras → PASS.
- [ ] **Step 5:** Imágenes: logos oficiales de cada marca (Wikimedia Commons o kits de prensa oficiales) y un fondo oficial por tile (arte de marca/consola de las webs oficiales o prensa). Redimensionar a 1920×1080 JPG ≤ 300 KB y logos ≤ 50 KB. Registrar URL de origen de cada archivo en `app/img/SOURCES.md`.
- [ ] **Step 6:** Maquetar según el boceto aprobado `.superpowers/brainstorm/*/content/layout-v2.html` (cuadrícula 5×2 abajo, hero con nombre grande + línea `info`, cabecera saludo/reloj, foco = borde blanco 3 px + escala 1.08).
- [ ] **Step 7:** `tools/deploy.ps1` → el usuario recorre las 10 tiles: fondo cambia, OK abre cada app, PS5/Switch cambian de entrada. Anotar fallos y corregir.
- [ ] **Step 8:** Commit `feat: interfaz del panel con fondos oficiales`.

### Task 6: Juegos recientes de PSN

**Files:**
- Create: `tools/psn-setup.js` (Node, PC), `tools/build-config.js`, `app/js/psn.js`
- Test: `tests/psn.test.js` (XHR falso inyectado)

**Interfaces:**
- Produces: `node tools/psn-setup.js` lee `secrets/psn.json` (`npsso`), hace el intercambio NPSSO → código → tokens tal como `psn-api` (`exchangeNpssoForAccessCode`, `exchangeAccessCodeForAuthTokens`; copiar URLs/cabeceras/client de `node_modules/psn-api`, instalado solo como devDependency) y guarda `secrets/psn-tokens.json` `{ refreshToken, refreshTokenExpiresAt }`. Mensaje claro si el NPSSO caducó.
- Produces: `node tools/build-config.js` genera `app/js/config.local.js` con `Panel.config = { psn: { refreshToken, refreshTokenExpiresAt }, google: { clientId, clientSecret } }` desde `secrets/`. `deploy.ps1` lo ejecuta antes de empaquetar.
- Produces: `Panel.psn.create(http, storage, now, config) -> { recentGames(cb) }`; `cb(err, games)` con `games = [{ id, title, image }]` (máx. 8, orden de última partida, solo PS4/PS5). Refresca el access token con el refresh token (endpoint de `psn-api` `exchangeRefreshTokenForAuthTokens`) y guarda el nuevo refresh token si lo devuelve. Cachea el último resultado en `storage` (`panel.psn.cache`) y lo entrega primero si la red falla. `err.code === 'AUTH_EXPIRED'` si el refresh devuelve 400/401 o `refreshTokenExpiresAt` < `now + 7 días` (aviso preventivo).
- `http` = `Panel.http.request({method,url,headers,body}, cb(err, {status, text}))` — crear en `app/js/http.js` (XHR) en esta misma task.
- Nota: si Task 1 demostró que la TV no puede llamar a Sony, `recentGames` lee en su lugar un `psn-cache.json` empaquetado que `psn-setup.js` genera (actualizado en cada `deploy`), y se documenta la limitación.

- [ ] **Step 1: Tests que fallan:** refresh OK + lista → 8 juegos mapeados; red caída con caché → caché; refresh 400 → `AUTH_EXPIRED`; expiración en 3 días → `AUTH_EXPIRED` sin llamada de red; respuesta JSON inválida → error, no excepción.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `node tools/psn-setup.js` con el NPSSO real → imprime "OK, refresh token válido hasta <fecha>" (sin imprimir el token).
- [ ] **Step 6:** Integrar en `main.js`: fila "Tus juegos recientes" (carátulas); al enfocar `ps5`, fondo = carátula del juego más reciente si hay; OK sobre un juego = cambiar a HDMI 4. Aviso `AUTH_EXPIRED`: banner "Renueva el token de PSN (pídeselo a Claude)".
- [ ] **Step 7:** deploy → la fila muestra los juegos reales de `kurama71`. Commit `feat: juegos recientes de PSN`.

### Task 7: Suscripciones de YouTube

**Files:**
- Create: `app/js/youtube.js`, `app/js/rss.js`
- Test: `tests/youtube.test.js`, `tests/rss.test.js`

**Interfaces:**
- Prerrequisito del usuario (guiado en este paso): proyecto Google Cloud, activar YouTube Data API v3, credencial OAuth tipo "TVs y dispositivos de entrada limitada"; `secrets/google.json` = `{ clientId, clientSecret }`.
- Produces: `Panel.youtube.create(http, storage, now, config) -> { status() -> 'needs_login'|'ready', startLogin(cb(err, {userCode, verificationUrl})), pollLogin(cb(err, done)), latestVideos(cb(err, videos)) }`. Device flow con `https://oauth2.googleapis.com/device/code` y `/token`, scope `https://www.googleapis.com/auth/youtube.readonly`; tokens en `storage` (`panel.youtube.tokens`). `latestVideos`: `subscriptions?mine=true&part=snippet&maxResults=50&order=relevance` (cache de canales 24 h) → RSS de los 15 primeros canales → mezclar, ordenar por fecha, devolver 10 `{ videoId, title, channel, image, publishedAt }`. Caché `panel.youtube.cache` como en PSN.
- Produces: `Panel.rss.parseYoutubeFeed(xmlText) -> [{videoId,title,channel,publishedAt}]` (con `DOMParser`; en Node usar un parser mínimo por regex dentro de la misma función si `DOMParser` no existe).
- Abrir vídeo: el método ganador del Step 2 de Task 1; si ninguno funcionó, abrir TizenTube sin vídeo.

- [ ] **Step 1: Tests que fallan:** `parseYoutubeFeed` con un feed de ejemplo (2 entradas) → ids/títulos/fechas; `latestVideos` mezcla dos canales y ordena por fecha desc; token caducado → usa refresh; refresh falla → `status()` = `needs_login`; red caída → caché.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Integrar: si `needs_login`, la fila YouTube muestra una tarjeta "Conectar YouTube" → OK enseña el código y la URL en grande, hace polling cada 5 s; después la fila "Nuevos en tus suscripciones" con miniaturas; OK abre el vídeo.
- [ ] **Step 6:** deploy → el usuario conecta su cuenta con el código y ve sus vídeos. Commit `feat: vídeos nuevos de suscripciones de YouTube`.

### Task 8: Pulido, rendimiento y arranque automático

**Files:**
- Modify: los que hagan falta según lo observado.

- [ ] **Step 1:** Medir arranque: `main.js` envía `performance.now()` al pintar la cuadrícula al logserver en modo `?debug`; objetivo < 2000 ms tras lanzar. Si no, diferir PSN/YouTube a `setTimeout(…, 0)` tras el primer pintado y comprimir imágenes.
- [ ] **Step 2:** Recorrer los 5 puntos de Review Focus en la TV real (sin cable de red, consola apagada, token caducado simulado borrando `refreshToken`, app desinstalada simulada con un appId falso temporal, OK repetido).
- [ ] **Step 3:** Arranque automático según el resultado de Task 1-R1 (ajuste de autoarranque y/o fijar Panel TV como primer elemento de la barra Home); explicar al usuario qué esperar.
- [ ] **Step 4:** Desinstalar apps de spike `PnlDiag002` (y pedir al usuario que borre `PnlDiag001`); volver a poner Host PC IP en `127.0.0.1` si TizenBrew/TizenTube lo necesitan y comprobar que Panel TV sigue funcionando.
- [ ] **Step 5:** `npm test` → todo PASS. Commit `chore: pulido y puesta en marcha`.
