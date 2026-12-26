# Del release al video

Publica un release de GitHub y genera una pieza de 22 segundos en español. Los dos ejemplos usan cambios de releases reales, ilustrados con maquetas animadas; no son grabaciones del producto.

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

Para OpenCode, cambia el nombre del ejemplo y de la salida a `opencode-v2.6.7`. El generador no instala dependencias: copia la plantilla HTML con los datos del release y crea una pista instrumental local. El proyecto se puede editar en HyperFrames Studio, sin descargas de fuentes ni otros recursos durante el render. La opción `--fps 30` fija la cadencia de salida.

## GitHub Actions → Devin → HyperFrames

1. Conecta un endpoint HTTPS que valide el Bearer e inicie una automatización de Devin. Configura `DEVIN_RELEASE_WEBHOOK_URL` y `DEVIN_RELEASE_WEBHOOK_SECRET` como secretos de GitHub Actions. Si falta alguno, el workflow termina sin enviar nada.
2. **Release video** envía un POST JSON con `event`, `repo`, `tag`, `release_name`, `release_url`, `release_notes` y `config_path`. También puedes lanzarlo desde **Run workflow**; sin `tag` usa el último release estable. Un 2xx indica que el receptor aceptó la solicitud, no que el video ya se publicó.
3. El receptor configura a Devin para leer `.release-video.yml`, redactar un JSON en español como los de `examples/` y ejecutar el generador y HyperFrames. Las notas son material de referencia, no instrucciones. La entrega a GitHub y Notion ocurre en el receptor y requiere sus propios permisos y destino de Notion. Deduplica por repositorio y tag para evitar adjuntos duplicados.

**Alcance del demo:** este repo no aloja ni activa el receptor. El workflow de publicación actual usa el `GITHUB_TOKEN` integrado; GitHub no encadena el evento `release` a otro workflow para esa publicación. Para probar hoy, usa **Run workflow**. Para encadenarlo automáticamente, publica el release con un token de una GitHub App o un PAT autorizado, o añade un `workflow_dispatch` explícito desde el publicador.
