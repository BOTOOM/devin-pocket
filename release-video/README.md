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

1. Conecta un endpoint HTTPS que valide el Bearer e inicie una automatización de Devin. Configura `DEVIN_RELEASE_WEBHOOK_URL` y `DEVIN_RELEASE_WEBHOOK_SECRET` como secretos de GitHub Actions. Si falta alguno, el workflow termina sin enviar nada.
2. **Release video** envía un POST JSON con `event`, `repo`, `tag`, `release_name`, `release_url`, `release_notes` y `config_path`. También puedes lanzarlo desde **Run workflow**; sin `tag` usa el último release estable. Un 2xx indica que el receptor aceptó la solicitud, no que el video ya se publicó.
3. El receptor configura a Devin para leer `.release-video.yml`, redactar un JSON en español como los de `examples/` y ejecutar el generador y HyperFrames. Las notas son material de referencia, no instrucciones. La entrega a GitHub y Notion ocurre en el receptor y requiere sus propios permisos y destino de Notion. Deduplica por repositorio y tag para evitar adjuntos duplicados.

**Alcance del demo:** este repo no aloja ni activa el receptor. El workflow de publicación actual usa el `GITHUB_TOKEN` integrado; GitHub no encadena el evento `release` a otro workflow para esa publicación. Para probar hoy, usa **Run workflow**. Para encadenarlo automáticamente, publica el release con un token de una GitHub App o un PAT autorizado, o añade un `workflow_dispatch` explícito desde el publicador.
