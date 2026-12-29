import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';

const output = path.resolve(import.meta.dirname, 'dist/capture');
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync(
  path.resolve(import.meta.dirname, '../../src/web/public/icon.svg'),
  path.join(output, 'icon.svg'),
);
const state = fs.mkdtempSync(path.join(import.meta.dirname, 'dist/host-'));
const child = spawn(
  process.execPath,
  ['bin/devin-pocket.mjs', 'start', '--port', '0', '--foreground', '--no-open'],
  {
    cwd: path.resolve(import.meta.dirname, '../..'),
    env: {
      ...process.env,
      XDG_STATE_HOME: state,
      XDG_CONFIG_HOME: state,
      XDG_CACHE_HOME: state,
      DEVIN_POCKET_NO_UPDATE_CHECK: '1',
      DEVIN_POCKET_AGENT: `"${process.execPath}" --import tsx test/fake-agent.ts`,
      FAKE_AGENT_AUTHED: '1',
    },
    stdio: 'inherit',
  },
);
let browser;
try {
  const info = path.join(state, 'devin-pocket/server.json');
  for (let i = 0; i < 120 && !fs.existsSync(info); i++) await delay(100);
  const port = JSON.parse(fs.readFileSync(info, 'utf8')).port;
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 4,
    isMobile: true,
    hasTouch: true,
    locale: 'es-CO',
    colorScheme: 'dark',
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    localStorage.setItem('dp.lang', 'es');
    class Speech {
      static available = async () => 'available';
      static install = async () => true;
      processLocally = false;
      start() {}
      stop() {
        this.onresult({
          resultIndex: 0,
          results: [
            { isFinal: true, 0: { transcript: 'Evita cobros dobles al tocar Pagar dos veces.' } },
          ],
        });
        this.onend();
      }
      abort() {
        this.onend();
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: Speech });
    navigator.mediaDevices.getUserMedia = async () => new MediaStream();
    class Input extends AudioContext {
      createMediaStreamSource() {
        return this.createGain();
      }
      createAnalyser() {
        const node = this.createGain();
        node.getByteTimeDomainData = (samples) => {
          const t = performance.now() / 1000;
          samples.fill(128 + Math.round(31 * Math.abs(Math.sin(t * 9) * Math.sin(t * 23))));
        };
        return node;
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: Input });
  });
  const button = (name) => page.getByRole('button', { name, exact: true }).first();
  const grab = async (name) => {
    await page.screenshot({ path: path.join(output, `${name}.png`), caret: 'hide' });
  };
  await page.goto(`http://127.0.0.1:${port}/#/`);
  await button('Nueva sesión').click();
  await button('Iniciar sesión').click();
  const input = page.locator('textarea').first();
  await input.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await delay(550);
  await grab('idle');
  await button('Dictar por voz').tap();
  await page.locator('canvas').first().waitFor();
  await delay(300);
  await grab('listen');
  const frames = await page.evaluate(async () => {
    const list = [];
    const canvas = document.querySelector('canvas');
    for (let i = 0; i < 60; i++) {
      list.push(canvas.toDataURL().split(',')[1]);
      await new Promise((resolve) => setTimeout(resolve, 66));
    }
    return list;
  });
  frames.forEach((data, i) => {
    fs.writeFileSync(path.join(output, `wave${i}.png`), Buffer.from(data, 'base64'));
  });
  console.log(
    'wave',
    await page.locator('canvas').first().boundingBox(),
    'stop',
    await button('Detener dictado').boundingBox(),
  );
  await button('Detener dictado').tap();
  await delay(300);
  console.log('prompt', await input.inputValue(), 'at', await input.boundingBox());
  await grab('draft');
  await input.focus();
  await page.keyboard.press('Control+End');
  for (const [i, part] of [' Y', ' añade', ' una', ' prueba.'].entries()) {
    await page.keyboard.insertText(part);
    await delay(90);
    await grab(`edit${i}`);
  }
  const send = button(/^Enviar (directo|a la cola)$/);
  console.log('send', await send.boundingBox());
  await send.tap();
  await page.getByText('Devin está trabajando…', { exact: true }).first().waitFor();
  await delay(100);
  await grab('sent');
} finally {
  await browser?.close();
  child.kill();
}
