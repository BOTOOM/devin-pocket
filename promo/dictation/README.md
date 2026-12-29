# Un café, dos cobros · Devin Pocket v0.25.0

Anuncio de 20 s para redes (1080 × 1920) y landing (1920 × 1080), a 30 fps.
Un doble toque en Pagar motiva una petición para Devin. En móvil la onda se
ve durante el dictado; el texto aparece al detenerlo. Se añade una prueba
al encargo antes de enviarlo. La última pantalla indica que Devin trabaja,
no que ya resolvió el problema.

La interfaz y el medidor son de la [versión publicada](https://github.com/BOTOOM/devin-pocket/releases/tag/v0.25.0).
La cafetería es ficticia. Playwright simula los niveles del micrófono y la
respuesta de SpeechRecognition; el servidor usa el agente de prueba del
repositorio. No mide la precisión del reconocimiento ni requiere un login.
Las palabras azules y negras son rótulos del anuncio, no subtítulos de la app.

## Editar el paquete con capturas

El ZIP contiene las dos composiciones listas para abrir en HyperFrames, las
imágenes de la sesión en `dist/capture` y la música y los efectos por separado.
Para previsualizar desde la carpeta descomprimida, usa Node 22+ y pnpm:

```sh
pnpm dlx hyperframes@0.9.100 preview dist/vertical
```

Edita las fuentes, no el HTML generado. `stage.html` contiene los textos y
SVG; `stage.css`, los encuadres; `camera.js`, la coreografía y los toques;
`score.mjs`, las pistas estéreo originales sin voces. Para modificar la taza
y la textura, la generación opcional es
`uv run --python 3.12 --with numpy --with scipy --with pillow latte.py`.
Tras editar, pasa al montaje.

## Volver a capturar desde el repositorio

Omite este paso si usas el ZIP. Desde la raíz del checkout que incluye este
anuncio y la app v0.25.0 (Node 24 y pnpm 12.6.0):

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm run build
cd promo/dictation
node capture.mjs
```

La captura necesita el servidor compilado. El estado temporal queda en
`dist/host-*`; no lo distribuyas. Para otra versión verifica los selectores,
las coordenadas táctiles y el texto de la versión. La fase de la onda y del
indicador de espera puede variar al recapturar.

## Montaje y exportación local

Desde esta carpeta, con FFmpeg y curl disponibles. La primera compilación
sin caché descarga GSAP 3.14.2 y comprueba su SHA-256. Las composiciones
resultantes no necesitan red. En Linux con problemas de fondos incompletos
en SwiftShader, desde el repo con Chromium de Playwright instalado, ejecuta
`export HYPERFRAMES_BROWSER_PATH="$PWD/cpu-chromium.sh"` antes del render.

```sh
node build.mjs
mkdir -p renders
for format in vertical landing; do
  pnpm dlx hyperframes@0.9.100 check "dist/$format" || exit 1
  pnpm dlx hyperframes@0.9.100 render "dist/$format" --fps 30 --quality delivery -o "$PWD/renders/Devin-Pocket-$format.mp4" || exit 1
done
```

Revisa la entrada de los dos recibos, el micrófono a 5,5 s, la transcripción
a 9,5 s, la edición a 12–14 s y el envío a 14,75 s. El teléfono se recorta
para ampliar el compositor y luego la burbuja enviada. La taza y los recibos
salen de cuadro. El icono se usa en la apertura horizontal y el cierre.

Tipografías locales de Google Fonts: Newsreader, Inter Tight e IBM Plex Mono
(licencias SIL OFL en `art/`). [Licencia de GSAP](https://gsap.com/standard-license/).
Icono e interfaz: Devin Pocket. No se incluyen imágenes, música ni voces de
Ed News.
