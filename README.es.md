# Devin Pocket

[English](https://github.com/BOTOOM/devin-pocket/blob/main/README.md) · [Español](https://github.com/BOTOOM/devin-pocket/blob/main/README.es.md)

[Sitio web](https://devin-pocket.edwardiaz.dev/es) · [Guías de instalación](https://devin-pocket.edwardiaz.dev/es#install) · [npm](https://www.npmjs.com/package/devin-pocket)

Una interfaz web móvil para Devin CLI sobre ACP, en Android/Termux, Linux y macOS.

[![Versión npm](https://img.shields.io/npm/v/devin-pocket)](https://www.npmjs.com/package/devin-pocket)
[![Descargas npm](https://img.shields.io/npm/dm/devin-pocket)](https://www.npmjs.com/package/devin-pocket)
[![Licencia](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/BOTOOM/devin-pocket/blob/main/LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/BOTOOM/devin-pocket/ci.yml?branch=main&label=CI)](https://github.com/BOTOOM/devin-pocket/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-green)](https://nodejs.org/)

**Proyecto comunitario no oficial. Sin afiliación con Cognition.**

## Qué es y funciones

Un proceso Node.js local sirve una PWA React por HTTP/WebSocket y administra un
hijo `devin acp` por stdio mediante Agent Client Protocol. Tras la instalación,
el uso diario ocurre en el navegador, no en una terminal. El equipo y el CLI
deben seguir encendidos; la PWA no es un agente sin conexión.

- Crear, listar, buscar, retomar, renombrar y cerrar sesiones; elegir workspace.
- Markdown en streaming, herramientas/código/diffs, permisos y planes de tareas.
- Mensajes en cola, cancelación, envío directo/en cola configurable y send-now según las capacidades del agente.
- Controles de modelo, razonamiento y Fast cuando el agente los ofrece; comparar precios.
- Menciones de archivos, imágenes adjuntas y paleta de comandos del agente.
- Temas claro/oscuro/sistema, interfaz en español e inglés (español por defecto).
- Diagnóstico, registros, reportes de modelos/precios y una PWA instalable.

Las funciones dependen del CLI/modelo. Los precios vienen de
`devin models list --format json` autenticado; no se inventan precios faltantes.
El historial viene de ACP, no de una base de datos de sesiones propia de Pocket.

## Requisitos

- Node.js **22+** para la app instalada, npm o pnpm y un navegador moderno.
- [Devin CLI](https://cli.devin.ai/) y una cuenta autorizada desde la app o con
  `devin auth login`. Sin cuenta de Pocket ni claves API separadas.
- Linux/macOS; Android usa Termux con Ubuntu/proot para el CLI con glibc.
  El instalador Android admite **ARM64 o x86_64**, no dispositivos de 32 bits.
- Internet para instalación, autenticación y funcionamiento del agente.
- Termux:API y el paquete `termux-api` opcionales para wake lock.

## Instalación

### npm, npx o pnpm

```sh
npx devin-pocket
# O instala globalmente:
npm i -g devin-pocket
# O:
pnpm add -g devin-pocket
```

Si pnpm falla por el directorio global/PATH, ejecuta `pnpm setup` y abre otra
terminal o carga sus cambios de entorno. En proot puede no cargarse `~/.profile`:
asegura el directorio global en PATH. npm global necesita un prefijo escribible.

### Instalador general

Guías por plataforma: [Linux](https://devin-pocket.edwardiaz.dev/es/docs/linux) ·
[macOS](https://devin-pocket.edwardiaz.dev/es/docs/macos).

```sh
curl -fsSL https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install.sh | bash
```

Revisa los scripts antes de ejecutarlos. Admite Linux, macOS, Termux y proot;
instala Node.js si falta (macOS requiere Homebrew ya instalado), prefiere pnpm
y recurre a npm si falla. Si falta Devin CLI, solo muestra instrucciones:
**no** instala Devin CLI ni inicia Pocket. Para Android completo usa el siguiente.

Selección de Node: si falta, instala **Node 26 LTS**; si la versión mayor instalada
es menor que 24, intenta actualizar a **Node 24 LTS**; deja **24+** sin cambios.
Si la actualización no está disponible o falla, continúa con Node **22/23**,
un aviso e instrucciones para actualizar manualmente; si falta Node o su versión
mayor es menor que **22**, se detiene. El mínimo de ejecución de la app sigue siendo
**22**. Termux nativo usa el paquete disponible
`pkg install nodejs-lts`, ya que `pkg` no permite elegir una versión mayor. En macOS,
Homebrew ofrece actualmente 26 como `node` (aún no existe `node@26`) y 24 como
`node@24`; añade al PATH de tu shell el directorio `bin` que muestra el instalador.

### Android/Termux desde cero, sin clonar

Consulta la [guía de instalación para Android/Termux](https://devin-pocket.edwardiaz.dev/es/docs/android-termux)
para ver el procedimiento completo.

1. Instala **Termux** desde [sus releases oficiales en GitHub](https://github.com/termux/termux-app/releases).
   Usa Android 7+ y ARM64/x86_64. Los APK opcionales de Termux:Widget y Termux:API
   deben venir de la misma fuente; no mezcles firmas de GitHub y F-Droid. Instalar
   APK y autorizar tu cuenta son pasos manuales.
2. En **Termux normal**, no Ubuntu/proot, ejecuta:

   ```sh
   pkg update -y && pkg install -y curl && \
     curl -fsSL https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install-termux.sh | bash
   ```

   Actualiza Termux, instala `proot-distro`, crea Ubuntu (24.04 con la interfaz
   nueva de proot-distro) o lo reutiliza, actualiza Ubuntu, prepara Node.js según
   la regla anterior (26 si falta / 24 si es menor que 24 / conserva 24+) e instala
   herramientas de compilación, e instala Devin CLI oficial si falta. Elige la
   versión estable de npm más alta publicada hace **siete días** o más. Solo un
   E404 de npm activa la compilación del archivo fuente de `main`. Si el paquete
   existe pero ninguna versión tiene esa edad, se detiene: elige `--source` o
   `--package` explícitamente.

   Compilar usa el lockfile y las reglas de seguridad y necesita más tiempo,
   memoria/espacio y descargas. Sin `git clone`, borrado de Ubuntu ni inicio o
   reinicio automático de Pocket. Conserva lanzadores existentes. Si Pocket corre
   en el Ubuntu elegido, detenlo cuando sea seguro antes de repetir. El instalador
   no pide/guarda contraseñas ni claves API; la autorización ocurre después.
3. Inicia desde Termux y abre `http://127.0.0.1:7777`:

   ```sh
   devin-pocket
   devin-pocket doctor
   devin-pocket logs
   ```

   El lanzador de Termux entra al Ubuntu elegido con el PATH necesario y reenvía
   todos los argumentos. `devin-pocket-ubuntu` sigue como alias con el mismo
   comportamiento. Si ya existe otro comando `devin-pocket`, el instalador lo
   conserva y muestra un aviso: usa `devin-pocket-ubuntu` en ese caso. Conserva los
   lanzadores y el acceso directo de Termux:Widget existentes. Pulsa **Inicia sesión en
   Devin** / **Sign in to Devin**.

Descarga el script para pasar opciones:

```sh
curl -fsSL https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install-termux.sh -o install-termux.sh
bash install-termux.sh --help
bash install-termux.sh --source main
bash install-termux.sh --package devin-pocket@0.2.0
bash install-termux.sh --package "$HOME/devin-pocket-0.2.0.tgz"
bash install-termux.sh --source main --distro ubuntu --no-upgrade
```

| Opción | Significado |
| --- | --- |
| `--source REF` | Compila una rama pública, tag o commit de BOTOOM/devin-pocket. |
| `--package SPEC` | `devin-pocket@VERSION` exacta, URL HTTPS de tarball o `.tgz` local existente. |
| `--distro NAME` | Nombre del Ubuntu a crear/reutilizar; defecto `ubuntu`; debe ser Ubuntu. |
| `--no-upgrade` | Omite actualizaciones generales, instala requisitos. |
| `--help`, `-h` | Ayuda sin instalar. |

`--source` y `--package` son excluyentes. Si el instalador cambia en una rama,
descarga también el script desde esa rama y pásala a `--source`.

### Desde código fuente o un tarball local

Usa Node.js 24 actualizado para herramientas de desarrollo/releases; la app
empaquetada admite Node.js 22+. Activa Corepack si está disponible o instala pnpm fijado:

```sh
git clone https://github.com/BOTOOM/devin-pocket.git
cd devin-pocket
npm i -g pnpm@12.6.0
pnpm install --frozen-lockfile
pnpm run build
pnpm pack
npm install -g ./devin-pocket-*.tgz
devin-pocket doctor
devin-pocket start
```

Usa npm para el enlace global del tarball: `pnpm add -g <tgz>` ha sido un no-op
silencioso en algunos proot. Para uno ya descargado:
`npm install -g /path/to/devin-pocket-VERSION.tgz`. Desde un checkout compilado,
`DEVIN_POCKET_LOCAL=1 bash install.sh` instala el directorio que contiene el
script, **no** un tarball local arbitrario.

## Inicio rápido y primer login

```sh
devin-pocket start
# Abre http://127.0.0.1:7777 si el navegador no se abre.
```

Sin comando también significa start. El inicio normal ejecuta un supervisor en
segundo plano que reintenta caídas con espera creciente (no indefinidamente).
Pulsa **Inicia sesión en Devin** / **Sign in to Devin** en la PWA y autoriza tu
cuenta en el navegador. Si hace falta, ejecuta `devin auth login` en el equipo
servidor. Elige workspace/sesión y envía un mensaje. Instala la PWA desde el
navegador si lo admite; el equipo debe seguir encendido.

## Referencia del CLI

| Comando | Comportamiento |
| --- | --- |
| `start` (defecto) | Inicia supervisor y abre navegador. |
| `stop` | Detiene el proceso registrado en el pidfile. |
| `restart` | Lo detiene e inicia un supervisor con las opciones indicadas. |
| `status` | Indica si el proceso registrado sigue activo. |
| `logs` | Muestra las últimas 100 entradas de la app por defecto. |
| `doctor` | Revisa runtime, CLI/auth/ACP, rutas, puertos y permisos. |
| `models` | Actualiza y muestra diagnóstico de modelos/precios. |
| `open` | Abre `http://127.0.0.1:PORT`, incluso con otro host configurado. |
| `agents` | Crea, lista y revoca credenciales con scopes para la API de máquina. |
| `version` | Muestra la versión instalada. |
| `help` | Muestra uso. |

| Flag | Uso/defecto |
| --- | --- |
| `--port N` | Puerto: config o `7777`; también doctor/open. |
| `--host H` | Dirección de escucha: config o `127.0.0.1`; también doctor. |
| `--cwd DIR` | Directorio ACP: directorio actual por defecto. |
| `--agent CMD` | Comando agente: prevalece sobre env/config; defecto `devin acp`. |
| `--no-open` | No abre navegador al iniciar. |
| `--foreground` | Ejecuta start en primer plano en vez de daemonizar. |
| `--dev` | Inicio de desarrollo en primer plano, sin abrir navegador. |
| `-f`, `--follow` | Sigue registros de la app (`logs`). |
| `-n N` | Cantidad de entradas (`logs`), defecto `100`. |
| `-h`, `--help` | Muestra ayuda. |
| `-v`, `--version` | Muestra versión. |

Las opciones de inicio aplican a `start`/`restart` cuando corresponde. Restart
crea un supervisor, no recupera el modo foreground ni recuerda flags anteriores.

```sh
devin-pocket start --cwd "$HOME/project" --port 7778 --no-open
devin-pocket logs -f -n 50
devin-pocket stop
```

## Configuración y entorno

Config opcional: `$XDG_CONFIG_HOME/devin-pocket/config.json`, por defecto
`~/.config/devin-pocket/config.json`. Si falta o es inválida usa los valores predeterminados.

```json
{
  "port": 7777,
  "host": "127.0.0.1",
  "agentCommand": "devin acp",
  "workspaces": [],
  "theme": "system",
  "showThoughts": false,
  "lang": "es"
}
```

Cada workspace tiene `path`, `name` y `lastUsedAt` numérico opcional. El esquema
acepta `theme`, `showThoughts` y `lang`, pero las preferencias de interfaz se
gestionan en el almacenamiento del navegador; no dependas de esos campos para fijarlas.

| Variable | Propósito |
| --- | --- |
| `DEVIN_POCKET_AGENT` | Comando agente: primero `--agent`, luego env, luego config. |
| `DEVIN_POCKET_VERBOSE=1` | Escribe también registros de la app en stderr. |
| `XDG_CONFIG_HOME` | Base de configuración; defecto `~/.config`. |
| `XDG_STATE_HOME` | Base de estado; defecto `~/.local/state`. |
| `XDG_CACHE_HOME` | Base de caché; defecto `~/.cache`. |
| `DEVIN_POCKET_MODELS_FILE` | Desarrollo: fixture JSON de catálogo en vez del CLI. |
| `DEVIN_POCKET_LOCAL=1` | Instalador general: instala su propio directorio fuente. |

Estado en el subdirectorio `devin-pocket`: `server.pid`, `titles.json` (respaldo
de renombrado), `devin-pocket.log`, `devin-acp.stderr.log`, `daemon.out.log`. Caché:
`$XDG_CACHE_HOME/devin-pocket/models.json`, defecto `~/.cache/devin-pocket/models.json`,
vigente durante 24 horas. `DEVIN_POCKET_SUPERVISOR` y `DEVIN_POCKET_DAEMON` son
marcadores internos, no opciones del usuario; Termux/proot también usa marcadores de plataforma.

## Windows (experimental)

El servidor en Windows nativo es **experimental** y aún no se ha verificado en
hardware real. Usa PowerShell en Windows Terminal con Node.js 22+ (se recomienda 24+) y
[Devin CLI oficial para Windows](https://docs.devin.ai/work-with-devin/devin-cli).

```powershell
irm https://raw.githubusercontent.com/BOTOOM/devin-pocket/main/install.ps1 | iex
```

El instalador no instala Node automáticamente. Si falta, muestra
`winget install OpenJS.NodeJS.LTS --version 26.13.1` para Node 26. Si la versión
mayor instalada es menor que 24, sugiere en su lugar
`winget upgrade OpenJS.NodeJS.LTS --version 24.22.1`. Continúa con Node 22/23 y un
aviso; rechaza versiones menores que 22. Deja Node 24+ sin cambios.
Necesita `devin.exe` en PATH: instala Devin con
`irm https://static.devin.ai/cli/setup.ps1 | iex` y vuelve a abrir PowerShell.
Para autorizar explícitamente que el instalador ejecute el de Devin, descarga
`install.ps1` y ejecuta `./install.ps1 -InstallDevin`. Usa `-Version 0.5.0` para
elegir una versión de Pocket en lugar de `latest`.

Instalación manual e inicio:

```powershell
npm.cmd install -g devin-pocket@latest
devin-pocket start
devin-pocket doctor
devin-pocket logs
devin-pocket stop
```

Abre `http://127.0.0.1:7777` e inicia sesión desde la app. Si la política de
PowerShell bloquea el shim `.ps1` de npm, usa `devin-pocket.cmd`. No relajes la
política globalmente. Mantén loopback: no se exige emparejamiento de dispositivos
y no hay TLS incorporado. Consulta la sección de seguridad más abajo.

- Configuración: `%APPDATA%\devin-pocket\config.json`.
- Estado/logs/pidfile: `%LOCALAPPDATA%\devin-pocket\state`.
- Caché de modelos: `%LOCALAPPDATA%\devin-pocket\cache`.
- `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_CACHE_HOME` tienen prioridad.
- Busca agentes por PATH/PATHEXT y prefiere ejecutables nativos. Rechaza lanzadores
  de **agente** `.cmd`/`.bat`; usa `devin.exe` o una ruta nativa entre comillas en
  `--agent`. No adivina directorios de instalación de Devin no documentados.
- Stop/restart usa `taskkill /T /F` para el árbol del daemon: el cierre es forzoso,
  no mediante señales de cierre ordenado. Guarda el trabajo antes de detenerlo.
- No hay widget de Windows equivalente a Termux. WSL no está oficialmente soportado.

## Consejos para Termux

- Wake lock intenta usar `termux-wake-lock`; instala Termux:API y ejecuta
  `pkg install termux-api` en Termux si hace falta.
- El instalador sin clonar crea `~/.shortcuts/Devin Pocket` para Termux:Widget
  opcional; no sobrescribe accesos ni lanzadores existentes.
- El instalador general ofrece acceso directo solo si ya existe el directorio;
  en proot muestra instrucciones en su lugar.
- Desactiva la optimización de batería de Termux y Termux:API. Android aún puede
  terminar procesos por falta de memoria. Termux:Boot puede ejecutar tu lanzador
  si lo configuras aparte; el instalador no configura el arranque automático.

## Dictado por voz en el dispositivo

El micrófono del compositor inserta texto editable en el cursor; nunca envía un
mensaje. Español e inglés siguen el idioma de la app por defecto, o puedes elegir
Auto/Español/English en **Ajustes → Dictado por voz**. Detener termina la grabación
(hasta 60 segundos); cancelar la descarta.

Pocket prefiere SpeechRecognition estrictamente local del navegador y ofrece
instalar el paquete local del idioma si hace falta. Como alternativa pide permiso
una vez antes de descargar Whisper base (~80–160 MB por backend). Whisper funciona
en un Web Worker con WebGPU fp16 si está disponible, o WASM q8. El audio permanece
en el navegador: no se envía a Pocket ni a servicios de voz. Los archivos del runtime
se incluyen con Pocket, sin CDN.

El servidor descarga una vez los archivos permitidos de una revisión fija de
Hugging Face y los guarda atómicamente en `models/` dentro de la caché de Pocket.
Cada navegador conserva su copia entre recargas. **Eliminar modelo descargado**
borra modelo y consentimiento del navegador; el servidor conserva su copia para
evitar otra descarga de Internet. El borrado manual o automático de la caché puede
exigir copiarlo de nuevo desde el servidor. Las descargas exigen emparejamiento
cuando está activada la autenticación de red.

El micrófono necesita **localhost o HTTPS**. En direcciones LAN con HTTP, Pocket
explica la restricción: usa el dictado del teclado Gboard/iOS o abre Pocket desde
localhost/HTTPS. Emparejar no añade HTTPS. El soporte de voz local, WebGPU,
almacenamiento y micrófono depende del navegador; WASM es la alternativa portátil.

## Seguridad y acceso remoto

Escucha predeterminada: **127.0.0.1:7777** no exige emparejamiento y rechaza
cabeceras Host inesperadas para evitar DNS rebinding. El login de Devin autentica
al agente; el emparejamiento protege por separado a los clientes de Pocket cuando
escucha fuera de loopback.

`devin-pocket start --host 0.0.0.0` protege todas las API y WebSockets mediante
emparejamiento. La terminal muestra un QR, URLs y un código de un solo uso que
caducan en diez minutos. La interfaz estática sigue siendo pública, pero no accede
a los datos del agente sin emparejarse. Escanea el QR para emparejar automáticamente,
o abre Pocket e introduce el código (con o sin guion/espacios). Puedes asignar un
nombre al dispositivo. El token del enlace se elimina de la barra de direcciones
de inmediato. Los intentos inválidos, caducados o limitados muestran instrucciones
sin conectarse al agente.

En **Ajustes → Dispositivos**, consulta la fecha de emparejamiento, la actividad y
la etiqueta del dispositivo actual. Revoca uno, todos los demás, o desvincula este;
la revocación lo desconecta y devuelve su navegador a la pantalla de emparejamiento.
**Nuevo QR de acceso** abre un QR con cuenta atrás, botones para copiar y regenerar.
Usa la dirección desde la que accediste (incluido un proxy HTTPS); las direcciones
del servidor aparecen como alternativas. Mientras el diálogo está abierto, los
dispositivos recién emparejados aparecen automáticamente.

```sh
devin-pocket pair                 # nuevo QR/código del servidor en ejecución
devin-pocket pair --qr=ascii      # bloques sin color; sin TTY solo muestra texto
devin-pocket devices
devin-pocket devices revoke <id>
devin-pocket devices revoke all
```

El CLI local se autentica con `admin.token` privado en el directorio de estado.
Las credenciales emparejadas usan cookies HttpOnly/SameSite=Strict; `devices.json`
solo guarda hashes SHA-256 (ambos archivos usan modo 0600). Los dispositivos
caducan tras 30 días sin uso. Revocar desconecta sus WebSockets inmediatamente.
Trata URLs/códigos como secretos: quien los canjee obtiene acceso completo a Pocket/agente.

**El emparejamiento no proporciona TLS.** No expongas Pocket directamente a Internet
público; usa un túnel/proxy HTTPS con control de acceso. HTTP en la LAN puede revelar
códigos/cookies a observadores y perder funciones de contexto seguro/PWA. Solo se
confía en HTTPS reenviado desde un socket loopback. Revisa permisos y reportes/registros
antes de compartir: contienen rutas e información del proyecto.

## API de máquina para otros agentes

Pocket puede actuar como una pequeña puerta de enlace para otro programa o agente de IA:

`agente remoto → túnel HTTPS → Pocket /api/v1 → ACP → Devin`

Los clientes de máquina no usan cookies de emparejamiento del navegador ni una API key
de Devin. Usa este orden:

1. Inicia Pocket en el host, por ejemplo `devin-pocket start` (agrega tus flags normales de
   modo remoto si los necesitas).
2. Exponlo por tu túnel HTTPS con control de acceso solo si el agente es remoto.
3. Mientras ese servidor corre, crea una credencial separada con alcances en el mismo host:

```sh
devin-pocket agents create \
  --name mi-agente-remoto \
  --scopes sessions:read,sessions:write,prompts:write
devin-pocket agents list
devin-pocket agents revoke <id>
```

4. En Configuración → API y MCP de Pocket, elige si los agentes pueden crear sesiones o
   cambiar modos, y qué modos están permitidos.
5. Entrega al agente la URL del túnel junto con el token.

El token `dpa_...` se muestra solo una vez; en disco se guarda únicamente su hash
SHA-256. Los scopes son `sessions:read` (listar/leer sesiones, runs, eventos y transcripts),
`sessions:write` (crear/abrir/cancelar) y `prompts:write` (enviar prompts). Usa
`Authorization: Bearer dpa_...` en cada solicitud `/api/v1`.

Endpoints principales:

| Endpoint | Comportamiento |
| --- | --- |
| `GET /api/v1/sessions` | lista sesiones conocidas/abiertas |
| `POST /api/v1/sessions` | crea sesión con `{"cwd":"...","mode":"smart"}` (`mode` opcional) |
| `GET /api/v1/sessions/:id` | lee estado de sesión |
| `POST /api/v1/sessions/:id/open` | adjunta/carga con `{"cwd":"..."}` |
| `POST /api/v1/sessions/:id/mode` | cambia el modo con `{"mode":"smart"}` |
| `GET /api/v1/sessions/:id/events?afterSeq=N` | eventos incrementales de una sesión abierta (hasta 200) |
| `GET /api/v1/sessions/:id/transcript` | transcript resumido apto para máquinas |
| `POST /api/v1/sessions/:id/prompts` | inicia un prompt de texto asíncrono |
| `GET /api/v1/runs/:runId` | consulta estado del run |
| `POST /api/v1/sessions/:id/cancel` | cancela el turno activo |

Ejemplo:

```sh
curl -X POST "$POCKET/api/v1/sessions" \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"cwd":"/home/me/project"}'

curl -X POST "$POCKET/api/v1/sessions/$SESSION/prompts" \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"text":"Resume este repositorio","clientRequestId":"run-42"}'

curl "$POCKET/api/v1/runs/$RUN" -H "Authorization: Bearer $TOKEN"
```

Enviar un prompt responde `202` con un id de run porque un turno de Devin puede tardar
minutos. `clientRequestId` es una clave de idempotencia en memoria: reintentar el mismo
valor devuelve el run original en vez de duplicar el prompt. Los estados son `running`,
`awaitingPermission`, `awaitingInput`, `done`, `cancelled` o `error`. Los runs no sobreviven un reinicio
de Pocket. Una sesión ocupada rechaza un segundo prompt de máquina con
`409 session_busy`; espera el run activo o cancélalo.

Los eventos usan valores `seq` crecientes para una sesión abierta. Consulta
`events?afterSeq=<ultimoSeq>` y conserva el `seq` más nuevo devuelto; solo se retienen
los últimos 500 eventos, así que `truncated: true` significa que debes resincronizar
desde `afterSeq=0` o usar el transcript. Un evento `transcriptReset` significa que
Pocket revirtió o recargó el historial de la sesión; descarta el estado incremental y
resincroniza desde el transcript. Los payloads
binarios de medios/recursos se redactan y los textos largos se truncan en las respuestas
de eventos. El transcript es una proyección reducida y apta
para máquinas del texto de usuario/asistente, pensamientos, estado de herramientas,
salida de comandos, ubicaciones y diffs. Ambos endpoints requieren que la sesión esté
abierta en Pocket.

Las respuestas de sesiones de máquina incluyen `currentMode` y los `modes` ofrecidos. El
control de modos está limitado por la política de API y MCP en Configuración. Por defecto
los agentes pueden crear sesiones, pero no cambiar modos; al habilitar el cambio solo se
permiten los ids seleccionados allí (`smart` inicialmente, nunca `bypass` salvo que lo
habilites explícitamente). Esta política solo limita a clientes de máquina; la UI normal de Pocket
puede usar cualquier modo ofrecido por el agente. Si la creación con un modo falla, Pocket elimina la sesión vacía
recién creada en vez de dejarla en un modo incorrecto. Como esa limpieza necesita soporte de
borrado de sesiones en el agente, con agentes antiguos puedes crear primero la sesión y luego
llamar el endpoint de modo.

La API de máquina exige credencial incluso en loopback, pero sigue sin ser una API para
exponer directamente a internet. Publícala únicamente mediante tu túnel HTTPS con
control de acceso. Las solicitudes de permiso no se autoaprueban: cuando un run entra en
`awaitingPermission`, aprueba o rechaza desde la interfaz normal de Pocket.

### Endpoint MCP

Pocket también expone un endpoint MCP Streamable HTTP sin estado en `POST /mcp`. Usa la
misma credencial `Authorization: Bearer dpa_...` y los mismos scopes que `/api/v1`; no
existe una credencial MCP separada. Está pensado para clientes de IA remotos detrás del
mismo túnel HTTPS con control de acceso.

Herramientas disponibles:

| Herramienta | Propósito |
| --- | --- |
| `pocket_list_sessions` | listar sesiones y estado |
| `pocket_create_session` | crear/abrir una sesión en un cwd, opcionalmente con modo |
| `pocket_open_session` | abrir/cargar una sesión existente |
| `pocket_set_mode` | cambiar el modo de una sesión cuando la política lo permite |
| `pocket_send_message` | iniciar un prompt de texto asíncrono |
| `pocket_wait_run` | esperar hasta 120s por el estado de un run |
| `pocket_get_events` | leer eventos incrementales por secuencia |
| `pocket_get_transcript` | leer el transcript apto para máquinas |
| `pocket_cancel` | cancelar el turno activo |

Un cliente MCP típico apunta a `https://tu-tunel.example/mcp` y envía el token en un
header `Authorization`. La sintaxis exacta de configuración depende del cliente.
`pocket_send_message` es deliberadamente asíncrono: conserva `run.id`, luego llama
`pocket_wait_run` y `pocket_get_transcript`. Los permisos siguen requiriendo aprobación humana.

## Diagnóstico y preguntas frecuentes

```sh
devin-pocket doctor
devin-pocket logs -n 100
devin-pocket models
```

**Diagnostics / Diagnóstico** incluye comprobaciones, registros y reporte JSON
descargable. El diagnóstico de modelos muestra comando, fuente, errores y salida
del CLI. Revisa información sensible antes de adjuntar reportes a issues.

- **¿Falta CLI/login bloqueado?** Instala CLI en el servidor; prueba `devin auth login`.
- **¿Puerto ocupado?** Detén la instancia previa o inicia con `--port 7778`.
- **¿Faltan precios?** Revisa login y `models`; algunos modelos no tienen precios
  y la caché puede estar desactualizada.
- **¿Faltan sesiones?** Dependen de ACP/workspace, no de una base de datos local.
- **¿Fast/razonamiento/imágenes?** Dependen del agente/modelo. Puedes adjuntar
  hasta 8 imágenes por mensaje, con un límite de 10 MiB por imagen y 20 MiB en
  total antes de codificarlas. El límite del servidor WebSocket es de unos
  29 MiB por mensaje codificado.
- **¿Sin versión npm con siete días?** Elige `--source main` o
  `--package devin-pocket@VERSION`; npm/npx directos no aplican ese filtro.
- **¿Sin conexión o reemplaza Devin?** No: Pocket es un cliente para Devin CLI.
- **¿Windows?** El servidor nativo es experimental; consulta la sección Windows.

## Actualización

```sh
devin-pocket update --check
devin-pocket update
devin-pocket update --version 0.5.0 --yes
```

`--check` solo muestra las versiones instalada y disponible (sale con código 0 aunque
haya una actualización). El comando detecta instalaciones globales npm/pnpm y pide
confirmación; `--yes` omite la pregunta. Detiene el daemon de Pocket, instala la versión
y lo inicia con las opciones de arranque registradas, o las predeterminadas en
instalaciones antiguas. Si falla la instalación, intenta reiniciar la versión anterior.
No modifica versiones iguales o posteriores ni actualiza Devin CLI: usa su propio instalador.
Cuando el directorio global pertenece a root (p. ej. `/usr` de NodeSource), la
instalación usa `sudo` y puede pedir tu contraseña; sin `sudo` se detiene antes e
imprime el comando manual en vez de fallar a mitad de la actualización. Los globals
de pnpm nunca se elevan —`pnpm add -g` rechaza sudo— así que una instalación pnpm
de root imprime instrucciones de recuperación. Las instalaciones con pnpm pasan
`--config.minimumReleaseAgeExclude=devin-pocket`, así que devin-pocket se actualiza
recién publicado mientras sus dependencias mantienen la guardia de antigüedad.

No modifica instalaciones desde código, npx o desconocidas: repite el instalador original
o compila y reinstala el paquete. Con la instalación automática de Termux puedes ejecutar
`devin-pocket-ubuntu update --check` / `devin-pocket-ubuntu update` desde Termux normal.
También puedes detener Pocket cuando sea seguro y repetir `install-termux.sh`; ese script
mantiene el filtro de siete días, mientras que `update` usa la versión `latest` de npm.

El servidor consulta nuevas versiones al iniciar y cada 24 horas, con caché en
`~/.cache/devin-pocket/update.json` (o `$XDG_CACHE_HOME/devin-pocket/update.json`).
Ajustes y Diagnóstico muestran un aviso descartable. Los fallos se registran sin bloquear
la app; `DEVIN_POCKET_NO_UPDATE_CHECK=1` desactiva las consultas en segundo plano.
Se respeta `npm_config_registry` / `NPM_CONFIG_REGISTRY`; cada consulta vence a los cinco segundos.

## Hoja de ruta y limitaciones

Se planean flujos de cliente remoto para desktop/laptop. Hoy es una interfaz
móvil servida por el equipo local. Quedan pendientes los túneles de acceso remoto
administrados y la virtualización de listas/transcripts grandes. Los comandos editados
en permisos se muestran como solo lectura; las capacidades varían según el agente.

## Desarrollo

Usa pnpm fijado y Node.js 24 actualizado.

```sh
pnpm install --frozen-lockfile
pnpm run dev
# O servidor + agente falso sin login de Devin:
pnpm run dev:fake
pnpm run check
pnpm run typecheck
pnpm test
pnpm run build
pnpm run test:e2e
```

`dev` inicia Vite en 5173 y el servidor. `src/server` contiene HTTP/WS y ACP,
`src/shared` el protocolo/reducer, `src/web` la PWA React. Compila antes de usar
`bin/devin-pocket.mjs`, que carga `dist/server.mjs`.
Consulta [AGENTS.md](https://github.com/BOTOOM/devin-pocket/blob/main/AGENTS.md).

## Contribuir

Abre [issues](https://github.com/BOTOOM/devin-pocket/issues) con pasos para
reproducir y diagnóstico sin datos sensibles; los PR enfocados son bienvenidos.
Mantén ambos README sincronizados, usa conventional commits y ejecuta los checks
anteriores. `docs(readme)` genera un patch con semantic-release en main; nunca
edites versiones manualmente ni subas tags de release.
Los commits de CI usan `ci:` / `ci(release):` y nunca publican; se excluyen los tipos
ci/build/test y scopes ci/actions/workflows/release, incluso con breaking changes.

## Licencia y atribución

Apache License 2.0. Consulta [LICENSE](https://github.com/BOTOOM/devin-pocket/blob/main/LICENSE)
y [NOTICE](https://github.com/BOTOOM/devin-pocket/blob/main/NOTICE). Porciones
portadas de **devin-tui**, copyright Mark Fenner, bajo MIT.
