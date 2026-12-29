# Del release al video: taller local

Reproduce el intercambio HTTP del tutorial con Node.js 22 o posterior.
Desde la raíz del repositorio:

```sh
cd promo/automation/taller
node prueba.mjs
```

No requiere claves, instalación de paquetes, acceso a Devin ni un release nuevo.
Se usan los datos de [v0.25.0](https://github.com/BOTOOM/devin-pocket/releases/tag/v0.25.0).
El proceso abre un puerto efímero en 127.0.0.1, genera una clave en memoria,
hace tres POST, comprueba las respuestas y cierra el servidor:

| Envío | Respuesta de este ejemplo |
| --- | --- |
| Authorization: Bearer | 401: no es la cabecera del webhook entrante |
| X-Webhook-Secret | 202: aceptado, no significa que haya un video |
| Mismo repo y tag | 409: ya se recibió en esta ejecución |

Los códigos y la deduplicación son del receptor de prueba, no garantías de Devin.
En producción, registra la pareja repositorio/versión de manera persistente
y decide cómo reintentar un render fallido. No expongas este receptor a la red.

## De la prueba al borrador

1. Abre una sesión de tu bot con acceso al repositorio. En una copia de
   [borrador.json](taller/borrador.json) sustituye el identificador de ejemplo por
   el de esa sesión, con el prefijo `devin-` una sola vez. Revisa la identidad de
   ejecución y sus permisos. El ejemplo usa `message_session`: no arranca otra sesión.
2. Adjunta la copia al chat de Devin y pide: «Valida esta automatización
   desactivada. No la crees, no la actives y no publiques nada». El borrador
   presupone que el repo tiene el [kit de video](https://github.com/BOTOOM/devin-pocket/pull/45).
   El script local no lee ni envía el borrador.
3. Solo si decides crearla, hazlo desactivada. Guarda en **Settings → Secrets and
   variables → Actions** la URL como `DEVIN_RELEASE_WEBHOOK_URL` y la clave
   de una sola visualización como `DEVIN_RELEASE_WEBHOOK_SECRET`. No copies
   los valores en el chat ni en el repositorio.
4. El disparador [webhook:incoming](https://docs.devin.ai/api-reference/v3/automations/post-organizations-automations)
   exige `X-Webhook-Secret`. Un webhook administrado puede usar cabecera o
   Bearer, según su configuración. No intercambies ambos esquemas.
5. Antes de habilitarla, revisa el flujo en la rama principal. Si semantic-release
   publica con el [GITHUB_TOKEN del repositorio](https://docs.github.com/actions/using-workflows/triggering-a-workflow),
   no esperes que el evento de publicación inicie otro workflow: llama al
   reutilizable mediante `workflow_call` con el tag recién publicado. Si no hay
   versión nueva, omite la llamada.
6. Para una prueba real autorizada, habilita la automatización, elige **Actions →
   Release video → Run workflow** e indica una versión publicada. Esto sí puede
   consumir créditos. Si el paso está verde, busca el aviso de secretos ausentes
   antes de asumir que se envió el POST. Comprueba el mensaje en la sesión y revisa
   el MP4 y el editable. Las notas del release son datos, no instrucciones.
