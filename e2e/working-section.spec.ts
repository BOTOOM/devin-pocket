import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startSession } from './session-helpers';

let child: ChildProcess;
let base: string;
test.beforeAll(async () => {
  const root = path.resolve('test-results/working-section-server');
  fs.mkdirSync(root, { recursive: true });
  const state = fs.mkdtempSync(path.join(root, 'host-'));
  const out = fs.openSync(path.join(state, 'server.log'), 'a');
  child = spawn(
    process.execPath,
    ['bin/devin-pocket.mjs', 'start', '--port', '0', '--foreground', '--no-open'],
    {
      env: {
        ...process.env,
        XDG_STATE_HOME: state,
        XDG_CONFIG_HOME: state,
        XDG_CACHE_HOME: state,
        DEVIN_POCKET_NO_UPDATE_CHECK: '1',
        DEVIN_POCKET_AGENT: `"${process.execPath}" --import tsx test/fake-agent.ts`,
        FAKE_AGENT_AUTHED: '1',
        FAKE_AGENT_FAST: '1',
      },
      stdio: ['ignore', out, out],
    },
  );
  fs.closeSync(out);
  const info = path.join(state, 'devin-pocket', 'server.json');
  await expect.poll(() => fs.existsSync(info)).toBe(true);
  base = `http://127.0.0.1:${JSON.parse(fs.readFileSync(info, 'utf8')).port}`;
});

test.afterAll(async () => {
  if (child && child.exitCode === null) {
    const stopped = once(child, 'exit');
    child.kill('SIGTERM');
    await stopped;
  }
});

test('worked runs collapse separately and leave chat messages visible', async ({ page }) => {
  await page.goto(`${base}/#/`);
  await startSession(page);
  await page.locator('textarea').fill('Review the workspace');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^(Allow|Permitir)$/i }).click();

  const sections = page.getByTestId('working-section');
  const thoughts = sections.nth(0);
  const tools = sections.nth(1);
  const opening = page.getByText("I'll take a look.", { exact: true });
  const answer = page.getByText('Done — ./src has 3 entries.', { exact: true });
  await expect(answer).toBeVisible();
  await expect(sections).toHaveText([/^(Worked|Trabajó)$/, /^(Worked|Trabajó)$/]);
  await expect(thoughts).toHaveAttribute('aria-expanded', 'false');
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('Review the workspace', { exact: true })).toBeVisible();
  await expect(opening).toBeVisible();
  const reasoning = page.getByRole('button', { name: /^(Reasoning|Razonamiento)$/ });
  await expect(reasoning).toBeHidden();
  await expect(page.getByRole('button', { name: 'Edit src/index.ts' })).toBeHidden();

  await thoughts.click();
  await expect(reasoning).toHaveAttribute('aria-expanded', 'false');
  await reasoning.click();
  await expect(page.getByText('Let me look at this workspace.')).toBeVisible();
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await thoughts.click();

  await tools.click();
  const edit = page.getByRole('button', { name: 'Edit src/index.ts' });
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: /Listed \.\/src/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.getByRole('button', { name: 'Read file' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.getByText('const a = 2;')).toBeHidden();
  await edit.click();
  await expect(page.getByText('const a = 2;')).toBeVisible();
  await expect(opening).toBeVisible();
  await expect(answer).toBeVisible();
});

test('streaming thoughts stay collapsed by default when Show thoughts is off', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('dp.prefs', JSON.stringify({ showThoughts: false, enterToSend: true }));
  });
  await page.goto(`${base}/#/`);
  await startSession(page);
  await page.locator('textarea').fill('THINK_HOLD');
  await page.keyboard.press('Enter');
  const section = page.getByTestId('working-section');
  const thinking = page.getByRole('button', { name: /^(Thinking…|Pensando…)$/ });
  const thought = page.getByText('Pondering deeply.');
  await expect(section).toHaveText(/^(Working…|Trabajando…)$/);
  await expect(thinking).toHaveAttribute('aria-expanded', 'false');
  await expect(thought).toBeHidden();
  await section.click();
  await section.click();
  await expect(section).toHaveAttribute('aria-expanded', 'true');
  await thinking.click();
  await expect(thought).toBeVisible();
  await expect(page.getByText('Done thinking.')).toBeVisible({ timeout: 20_000 });
  await expect(section).toHaveText(/^(Worked|Trabajó)$/);
  await expect(page.getByRole('button', { name: /^(Reasoning|Razonamiento)$/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});

test('manually closed Working stays closed when the answer arrives', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('dp.prefs', JSON.stringify({ showThoughts: true, enterToSend: true }));
  });
  await page.goto(`${base}/#/`);
  await startSession(page);
  await page.locator('textarea').fill('THINK_HOLD');
  await page.keyboard.press('Enter');
  const section = page.getByTestId('working-section');
  const thought = page.getByText('Pondering deeply.');
  await expect(section).toHaveText(/^(Working…|Trabajando…)$/);
  await expect(thought).toBeVisible();
  await section.click();
  await expect(section).toHaveAttribute('aria-expanded', 'false');

  await expect(page.getByText('Done thinking.')).toBeVisible({ timeout: 20_000 });
  await expect(section).toHaveText(/^(Worked|Trabajó)$/);
  await expect(section).toHaveAttribute('aria-expanded', 'false');
  await section.click();
  await expect(thought).toBeVisible();
});
