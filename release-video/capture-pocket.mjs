import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium, expect } from '@playwright/test';

const output = process.argv[2];
if (!output) throw new Error('Uso: node release-video/capture-pocket.mjs <archivo.mp4>');

const width = 460;
const height = 760;
const fps = 18;
const duration = 25;
const prompt =
  'Revisa el flujo de registro desde el móvil, comprueba que los campos sean fáciles de entender y señala en qué paso se puede atascar una persona que entra por primera vez.';
const words = prompt.split(' ');
const browser = await chromium.launch({ args: ['--no-sandbox'] });

try {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: 'dark' });
  await page.addInitScript(() => {
    localStorage.setItem('dp.lang', 'es');
    localStorage.setItem('dp.theme', 'dark');

    let recognition;
    class LocalSpeech {
      static available = async () => 'available';
      static install = async () => true;
      processLocally = false;
      start() {
        recognition = this;
      }
      stop() {
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: Reflect.get(window, 'captureTranscript') } }],
        });
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: LocalSpeech });
    navigator.mediaDevices.getUserMedia = async () => new MediaStream();

    const AudioContext = window.AudioContext;
    class FixtureAudio extends AudioContext {
      createMediaStreamSource() {
        return this.createGain();
      }
      createAnalyser() {
        const node = this.createGain();
        node.fftSize = 512;
        node.getByteTimeDomainData = (samples) => {
          const t = performance.now() / 1000;
          const amplitude = 7 + (0.5 + 0.5 * Math.sin(t * 7)) * (45 + 51 * Math.sin(t * 11) ** 2);
          samples.forEach((_, index) => {
            samples[index] = 128 + Math.round(Math.sin(index * 0.17) * amplitude);
          });
        };
        return node;
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: FixtureAudio });
    Reflect.set(window, 'captureDictation', (text) => {
      Reflect.set(window, 'captureTranscript', text);
      recognition.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: false, 0: { transcript: text } }],
      });
    });
  });

  await page.goto('http://127.0.0.1:7801/#/');
  await page.getByRole('button', { name: 'Nueva sesión' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Iniciar sesión' }).click();
  const mic = page.getByRole('button', { name: 'Dictar por voz', exact: true });
  const stop = page.getByRole('button', { name: 'Detener dictado', exact: true });
  const send = page.getByRole('button', { name: /^(Enviar|Enviar directo|Enviar ahora)$/ }).first();
  await expect(mic).toBeEnabled();
  const click = async (locator) => {
    await locator.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const ring = document.createElement('div');
      ring.style.cssText = `position:fixed;z-index:9999;left:${x + width / 2 - 18}px;top:${y + height / 2 - 18}px;width:36px;height:36px;border:2px solid #c9ff87;border-radius:50%;pointer-events:none`;
      document.body.append(ring);
      ring
        .animate(
          [
            { transform: 'scale(.45)', opacity: 1 },
            { transform: 'scale(1.85)', opacity: 0 },
          ],
          {
            duration: 490,
            easing: 'ease-out',
          },
        )
        .finished.then(() => ring.remove());
    });
    await locator.click();
  };

  const encoder = spawn(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-c:v',
      'mjpeg',
      '-i',
      'pipe:0',
      '-an',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-crf',
      '24',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      output,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const encoded = once(encoder, 'exit');
  let shown = 0;
  const start = performance.now();
  try {
    for (let frame = 0; frame < duration * fps; frame += 1) {
      const time = frame / fps;
      const wait = start + time * 1000 - performance.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      if (frame === 3 * fps) {
        await click(mic);
        await expect(stop).toBeVisible();
      }
      if (time >= 4 && time < 13.5) {
        const count = Math.min(words.length, Math.floor((time - 4) * 3.7) + 1);
        if (count > shown) {
          shown = count;
          await page.evaluate(
            (text) => Reflect.get(window, 'captureDictation')(text),
            words.slice(0, count).join(' '),
          );
        }
      }
      if (frame === 13.5 * fps) {
        const interim = page.getByTestId('dictation-interim');
        await expect(interim).toHaveText(prompt);
        expect(
          await interim.evaluate((element) => {
            const scroller = element.parentElement;
            return (
              scroller.scrollTop > 0 &&
              scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 2
            );
          }),
        ).toBe(true);
        await click(stop);
        await expect(page.locator('textarea')).toHaveValue(prompt);
      }
      if (frame === 14.5 * fps) {
        await click(send);
        await expect(page.getByText(prompt, { exact: true }).first()).toBeVisible();
      }
      if (frame === 17 * fps) {
        await click(page.getByRole('button', { name: 'Allow', exact: true }));
      }
      if (frame === 19 * fps) {
        await expect(page.getByText('Done — ./src has 3 entries.', { exact: true })).toBeVisible();
      }
      const jpeg = await page.screenshot({ type: 'jpeg', quality: 86 });
      if (!encoder.stdin.write(jpeg)) await once(encoder.stdin, 'drain');
    }
  } finally {
    encoder.stdin.end();
  }
  const [code] = await encoded;
  if (code !== 0) throw new Error(`ffmpeg terminó con código ${code}`);
  console.log(`Captura real: ${output}`);
} finally {
  await browser.close();
}
