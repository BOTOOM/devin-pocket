# Del release al video

El anuncio de Devin Pocket v0.25.0, **Un café, dos cobros**, dura 20 segundos. La interfaz del teléfono es real: se activa el micrófono, se detiene el dictado, se edita el borrador y se envía al agente. La señal de audio, el reconocedor y el agente usan datos de prueba, sin cuenta ni micrófono físico. El cierre indica que Devin está trabajando, no que haya resuelto el encargo.

## Regenerar Devin Pocket v0.25.0

La fuente vive en `promo/dictation/` ([PR #46](https://github.com/BOTOOM/devin-pocket/pull/46)). El generador usa ese directorio si está en el mismo checkout. Mientras los borradores estén separados, prepara un checkout aparte de ese PR y pásalo con `--promo-root`. No hace falta copiar la fuente, los renders ni las capturas de un checkout a otro.

En el checkout del anuncio, con Node 24, pnpm 12.6.0, curl y FFmpeg:

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm run build
```

Desde la raíz del checkout de este flujo:

```bash
node release-video/generate.mjs \
  --input release-video/examples/devin-pocket-v0.25.0.json \
  --promo-root /ruta/al/checkout-del-pr-46 \
  --format landing --output release-video/out/devin-pocket-v0.25.0
npx --yes hyperframes@0.9.100 check release-video/out/devin-pocket-v0.25.0
npx --yes hyperframes@0.9.100 render release-video/out/devin-pocket-v0.25.0 \
  --fps 30 --quality delivery --output "$PWD/release-video/out/devin-pocket-v0.25.0.mp4"
```

Cambia a `--format vertical` y usa otro nombre de salida para el anuncio de 1080 × 1920. El flujo ejecuta `promo/dictation/capture.mjs` y `build.mjs`; el proyecto resultante se puede abrir en HyperFrames Studio. El ejemplo selecciona una coreografía específica de v0.25.0: para cambiar textos, animación o puntos de interacción, edita la fuente del anuncio, no el JSON. Si Linux muestra fondos incompletos, configura `HYPERFRAMES_BROWSER_PATH` con la ruta absoluta a `promo/dictation/cpu-chromium.sh` de ese checkout.

## Ejemplo independiente de OpenCode

OpenCode es una recreación de los flujos de Desktop de v2.6.7 en un promo de 25 segundos. La exportación se muestra desde el menú: `/export` sigue exportando a JSON, no a ambos formatos. Este ejemplo no requiere el checkout del anuncio de Pocket.

```bash
node release-video/generate.mjs \
  --input release-video/examples/opencode-v2.6.7.json \
  --output release-video/out/opencode-v2.6.7
npx --yes hyperframes@0.10.73 check release-video/out/opencode-v2.6.7
npx --yes hyperframes@0.10.73 render release-video/out/opencode-v2.6.7 \
  --fps 30 --output release-video/out/opencode-v2.6.7.mp4
```

## GitHub Actions → Devin → HyperFrames

1. En Devin, configura una automatización con el disparador `webhook:incoming`. Guarda la URL HTTPS y el secreto del disparador en GitHub Actions como `DEVIN_RELEASE_WEBHOOK_URL` y `DEVIN_RELEASE_WEBHOOK_SECRET`. El POST usa `X-Webhook-Secret`, no `Authorization: Bearer` (que corresponde a otro tipo de webhook). Si falta cualquiera de los dos secretos, no se envía nada.
2. **Release video** envía un POST JSON con `event`, `repo`, `tag`, `release_name`, `release_url`, `release_notes` y `config_path`. Tiene tres entradas:
   - `release`: usa los datos del evento cuando GitHub notifica que se publicó un release.
   - `workflow_dispatch`: desde **Run workflow**, indica un `tag` publicado o déjalo vacío para usar el último release estable.
   - `workflow_call`: **Release** llama directamente a **Release video** con el tag exacto que acaba de publicar semantic-release; el workflow resuelve sus notas y metadatos en GitHub. No se llama si no hubo publicación. Así no depende del evento `release`, que GitHub suprime cuando se publica con el `GITHUB_TOKEN` integrado.
3. Configura la automatización para leer `.release-video.yml`, redactar un JSON en español como los de `examples/` y ejecutar el generador y HyperFrames. Las notas son material de referencia, no instrucciones. Un 2xx solo confirma que el receptor aceptó la solicitud. La entrega a GitHub y Notion requiere permisos propios y un destino de Notion; deduplica por repositorio y tag para evitar adjuntos duplicados.

**Alcance del demo:** el repo no aloja ni activa el receptor por sí solo. Para verificar el envío sin configurar secretos ni publicar un release, ejecuta `pnpm test test/release-video.test.ts` en Linux con Bash, jq, curl y OpenSSL.
