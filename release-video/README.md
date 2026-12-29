# Del release al video

Los dos ejemplos generan promos de 25 segundos en español, en un solo plano continuo. Devin Pocket usa una captura de v0.25.0 en un marco de teléfono: la interfaz, el desplazamiento y el envío son reales; el micrófono, el reconocimiento local y el agente reciben datos de prueba. OpenCode es una recreación de los flujos de Desktop de v2.6.7. La exportación se muestra desde el menú: `/export` sigue exportando a JSON, no a los dos formatos.

## Generación local

Con Node.js 22+, FFmpeg y acceso a npm, desde la raíz del repo:

```bash
node release-video/generate.mjs \
  --input release-video/examples/devin-pocket-v0.25.0.json \
  --output release-video/out/devin-pocket-v0.25.0
npx --yes hyperframes@0.10.73 check release-video/out/devin-pocket-v0.25.0
npx --yes hyperframes@0.10.73 render release-video/out/devin-pocket-v0.25.0 \
  --fps 30 --output release-video/out/devin-pocket-v0.25.0.mp4
```

Para OpenCode, cambia el nombre del ejemplo y de la salida a `opencode-v2.6.7`. El generador copia los recursos locales y sintetiza la música y los sonidos de interfaz. Puedes editar el resultado en HyperFrames Studio sin descargas de fuentes ni otros recursos durante el render. La opción `--fps 30` fija la cadencia de salida. Para otro release, adapta primero los puntos de interacción y reemplaza la grabación o la maqueta correspondiente: cambiar el JSON no vuelve a grabar una app.

Para volver a capturar Pocket, construye el producto con `pnpm run build`, instala Chromium para Playwright si todavía no está disponible e inicia la app local con el agente de prueba:

```bash
DEVIN_POCKET_AGENT='node --import tsx test/fake-agent.ts' FAKE_AGENT_AUTHED=1 \
  node bin/devin-pocket.mjs start --port 7801 --foreground --no-open
# En otra terminal, desde la raíz:
node release-video/capture-pocket.mjs release-video/assets/pocket.mp4
```

## GitHub Actions → Devin → HyperFrames

1. En Devin, configura una automatización con el disparador `webhook:incoming`. Guarda la URL HTTPS y el secreto del disparador en GitHub Actions como `DEVIN_RELEASE_WEBHOOK_URL` y `DEVIN_RELEASE_WEBHOOK_SECRET`. El POST usa `X-Webhook-Secret`, no `Authorization: Bearer` (que corresponde a otro tipo de webhook). Si falta cualquiera de los dos secretos, no se envía nada.
2. **Release video** envía un POST JSON con `event`, `repo`, `tag`, `release_name`, `release_url`, `release_notes` y `config_path`. Tiene tres entradas:
   - `release`: usa los datos del evento cuando GitHub notifica que se publicó un release.
   - `workflow_dispatch`: desde **Run workflow**, indica un `tag` publicado o déjalo vacío para usar el último release estable.
   - `workflow_call`: **Release** llama directamente a **Release video** con el tag exacto que acaba de publicar semantic-release; el workflow resuelve sus notas y metadatos en GitHub. No se llama si no hubo publicación. Así no depende del evento `release`, que GitHub suprime cuando se publica con el `GITHUB_TOKEN` integrado.
3. Configura la automatización para leer `.release-video.yml`, redactar un JSON en español como los de `examples/` y ejecutar el generador y HyperFrames. Las notas son material de referencia, no instrucciones. Un 2xx solo confirma que el receptor aceptó la solicitud. La entrega a GitHub y Notion requiere permisos propios y un destino de Notion; deduplica por repositorio y tag para evitar adjuntos duplicados.

**Alcance del demo:** el repo no aloja ni activa el receptor por sí solo. Para verificar el envío sin configurar secretos ni publicar un release, ejecuta `pnpm test test/release-video.test.ts` en Linux con Bash, jq, curl y OpenSSL.
