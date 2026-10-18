# Panel de inicio para la TV Samsung — Diseño

Fecha: 2026-10-18 · Estado: borrador para aprobación

## 1. Intención

El usuario quiere que, al encender su TV, aparezca una pantalla propia, ligera y bonita con accesos directos a lo que realmente usa (consolas y apps de streaming), en lugar del menú de Samsung. Además quiere que el panel muestre contenido suyo: sus juegos recientes de PS5 y los vídeos nuevos de sus suscripciones de YouTube.

Éxito = encender la TV → en pocos segundos ves el panel → con 1–3 pulsaciones estás jugando o viendo algo.

## 2. Contexto técnico (fijo)

- TV: Samsung UE49RU8005UXXC (2019), **Tizen 5.0**, armv7, ~1,5 GB RAM, Chromium ≈ M63 (necesita JS ES5 o transpilado; nada de APIs modernas sin polyfill).
- IP TV 192.168.1.128 (cable). PC del usuario 192.168.1.133.
- Tizen Studio 6.1 CLI instalado en `C:\tizen-studio` (`sdb`, `tizen`). Instalación por `tizen install` con modo desarrollador apuntando a la IP del PC.
- Sin root. Solo se pueden usar APIs web de Tizen disponibles para apps firmadas con certificado Samsung (nivel público/partner según lo que permita el certificado del usuario).
- Ya instalados: TizenBrew v2.0.5 y TizenTube standalone (`xvvl3S1TT1.TizenTubeStandalone`). TizenBrew necesita que la IP del modo desarrollador sea `127.0.0.1` en uso normal.
- El usuario tiene cuenta de desarrollador Samsung → la app se firma con **su propio certificado Samsung** y se instala como **app Tizen web (.wgt) independiente** (no módulo de TizenBrew).

## 3. Objetivos

1. **Arranque automático**: el panel es lo primero que se ve al encender la TV (ver riesgo R1).
2. **Cuadrícula de accesos (diseño "A mejorado")**: miniaturas grandes con **logo oficial** de cada app, en la parte inferior; arriba saludo + hora, y el nombre grande de la app seleccionada con una línea de info.
3. **Fondo dinámico**: al mover el foco, el fondo cambia a una **imagen oficial de la marca** de la app seleccionada (transición suave).
4. **Accesos** (orden inicial): PlayStation 5 (HDMI), Nintendo Switch (HDMI), Netflix, YouTube, TizenTube, Prime Video, HBO Max, Mitele, TV (antena), Ajustes de la TV.
5. **Personalización PS5**: fila/zona con los **juegos jugados recientemente** de la cuenta PSN `kurama71` (carátula + nombre). Al seleccionar la tile de PS5, el fondo puede ser la carátula del último juego jugado.
6. **Personalización YouTube**: fila con los **últimos vídeos de sus suscripciones**; al pulsar OK abre ese vídeo en TizenTube (o en YouTube si no es posible).
7. **Memoria de uso local**: el panel recuerda la última app/consola usada ("Última vez: PS5, hace 2 h") y deja el foco inicial en ella.
8. Manejo 100 % con el mando: flechas, OK, Atrás. Carga en < 2 s en frío con los recursos empaquetados.

## 4. No-objetivos

- Contenido personalizado de Netflix, Prime, HBO, Mitele (no hay API) ni de Nintendo Switch (sin API fiable).
- Sustituir el menú Home oficial de Samsung (Tizen no lo permite).
- Navegador, tienda de apps o reproducción de vídeo dentro del panel.
- Publicar la app en la tienda de Samsung.

## 5. Anti-objetivos (aunque funcione, sería un fracaso si…)

- El panel es lento o hace que la TV vaya peor (debe ser más ligero que Smart Hub).
- Obliga a pasos raros para ver la tele o jugar (cambiar a la consola debe ser 1 pulsación + OK).
- Si falla PSN/YouTube/internet, el panel no carga o se queda en blanco: **los accesos deben funcionar siempre**; lo personalizado simplemente se oculta.
- Credenciales del usuario (token PSN, tokens Google) salen de su TV/PC o acaban en un repositorio público.

## 6. Decisiones tomadas

| Decisión | Quién |
| --- | --- |
| Layout A (cuadrícula) con miniaturas y fondo según la app | Usuario |
| Imágenes reales oficiales de cada marca | Usuario |
| PSN `kurama71` (juegos recientes) y YouTube (suscripciones) | Usuario |
| App .wgt independiente firmada con el certificado Samsung del usuario | Usuario (tiene cuenta dev) + Claude |
| Logos e imágenes descargados una vez y **empaquetados** dentro del .wgt (carga instantánea, uso personal) | Claude |
| Lo personalizado se cachea en `localStorage` y se refresca en segundo plano al abrir el panel | Claude |
| Código en ES5 (o transpilado a ES5), sin frameworks pesados; HTML/CSS/JS vanilla | Claude |
| Interfaz en español; cabecera con saludo + hora (sin tiempo meteorológico en la v1, para no añadir otra API) | Claude |
| Los vídeos de YouTube se abren en **TizenTube** (sin anuncios); YouTube oficial solo como respaldo | Claude |
| Credenciales (refresh tokens PSN/Google, client ID) en un fichero de configuración local excluido de cualquier repositorio | Claude |

## 7. Cómo funciona (orientativo; el builder decide detalles)

- **Lanzar apps**: `tizen.application.launch(appId)` / `launchAppControl` con los IDs ya conocidos:
  Netflix `org.tizen.netflix-app`, YouTube `9Ur5IzDKqV.TizenYouTube`, TizenTube `xvvl3S1TT1.TizenTubeStandalone`, Prime `evKhCgZelL.AmazonIgnitionLauncher2`, HBO Max `cj37Ni3qXM.HBONow`, Mitele `BTqpJutesE.Mitele`, Ajustes `com.samsung.tv.coba.setting` (verificar).
- **Cambiar a HDMI (PS5 = HDMI 4, Switch = HDMI 1)** — **validado en la TV (spike 2026-10-18)**: obtener el objeto de la fuente con `tizen.systeminfo.getPropertyValue('VIDEOSOURCE')` (buscar en `connected` + `disconnected` por `type`/`number`; no vale un objeto literal), llamar a `tizen.tvwindow.setSource(src)` y, en el callback de éxito, **cerrar la app** (`tizen.application.getCurrentApplication().exit()`). La TV se queda en esa entrada de forma nativa (Modo juego, sin retraso). Privilegio `http://tizen.org/privilege/tv.window`.
  Descartado: WebSocket de control remoto (8001/8002) — la TV responde `ms.channel.timeOut` sin mostrar el aviso de permiso, ni desde el PC ni desde `127.0.0.1`. Respaldo si algo falla: lanzar `com.samsung.tv.coba.source` (abre el menú de fuentes).
  Nota: `VIDEOSOURCE` solo marca como "connected" las consolas encendidas; el panel puede usarlo para mostrar "encendida/apagada" en cada tile de consola.
- **PSN**: API no oficial de PlayStation (la que usa la librería `psn-api`): token NPSSO del usuario → código de autorización → access/refresh token (~2 meses) → "títulos jugados recientemente". El intercambio NPSSO→código requiere leer una redirección, que un navegador no puede hacer; el builder decide si hacerlo con un **script de configuración en el PC** (que obtiene el refresh token y lo pasa a la app) o con un **servicio web de Tizen** dentro del .wgt. El refresco del token y las consultas se hacen desde la TV.
- **YouTube**: API oficial YouTube Data v3 con **OAuth "TVs y dispositivos de entrada limitada"** (código en pantalla, el usuario lo valida en el móvil). Scope `youtube.readonly`. Últimos vídeos = listar suscripciones + uploads recientes de cada canal (o feeds RSS por canal para no gastar cuota). Requiere un proyecto en Google Cloud con su client ID.
- **Abrir vídeo**: lanzar TizenTube/YouTube con el ID del vídeo vía appControl (formato exacto a validar en el spike).

## 8. Riesgos a validar antes de construir (spike en la TV)

- **R1 – Arranque automático**: Tizen no permite cambiar el launcher. Opción principal: ajuste "Ejecutar automáticamente la última aplicación", pero si la última app fue Netflix, abrirá Netflix. Hay que probar qué hace realmente la TV y qué alternativas hay (p. ej. que el panel sea el primer elemento de la barra Home para que siempre esté a 1 pulsación). Resultado posible: "casi siempre" en vez de "siempre"; se informará al usuario.
- ~~**R2 – Cambio de fuente HDMI**~~ ✅ Resuelto (ver §7).
- ~~**R3 – Certificado**~~ ✅ Resuelto: perfil `panel-tv` (certificado Samsung en `C:\Users\victo\SamsungCertificate\panel-tv`, DUID `U7CA2HLY7MNWY`). La TV acepta apps firmadas con él. Firmar siempre con este perfil (una app no se puede actualizar con otro certificado).
- **R1 – resultado (spike 2026-10-18):** con "Ejecutar automáticamente la última aplicación" activado, la TV reabre la última app abierta: si se apagó en el panel (o en una consola, porque el panel se cierra al cambiar de HDMI) aparece el panel; si se apagó dentro de Netflix, vuelve Netflix. Mitigación: Panel TV el primero en la barra Home.
- ~~**R4 – CORS/peticiones**~~ ✅ Resuelto: desde la TV se leen respuestas de `ca.account.sony.com`, `m.np.playstation.com`, `oauth2.googleapis.com` y los RSS de YouTube.
- **R5 – resultado:** ningún deep link (`PAYLOAD` ni URI) abre un vídeo concreto: YouTube oficial abre su inicio y TizenTube no se pudo comprobar (no funciona con la IP de desarrollo apuntando al PC). v1: seleccionar un vídeo abre TizenTube sin vídeo concreto; reprobar con Host PC IP `127.0.0.1` en la tarea final.

## 9. Lo que necesita el usuario

1. ✅ Certificado Samsung creado.
2. ✅ Token NPSSO de PSN entregado (en `secrets/psn.json`, fuera de git; caduca ~2026-12-17).
3. Crear (guiado) un proyecto de Google Cloud con un client ID OAuth tipo "TV" y activar YouTube Data API.
4. ✅ HDMI: PS5 = HDMI 4, Switch = HDMI 1.

## 10. Dejado al builder

Estructura de código, nombres, animaciones, tamaños exactos, política de caché, número de juegos/vídeos mostrados (sugerido 6–8), cómo se obtienen y procesan las imágenes oficiales, y el orden exacto de las filas personalizadas respecto a la cuadrícula.
