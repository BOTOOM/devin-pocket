import { expect, test } from '@playwright/test';
import type { ClientEnvelope, ServerMessage, SessionPlan } from '../src/shared/protocol';
import { startSession } from './session-helpers';
import './theme-screens';
import './responsive-screens';
import './desktop-session-screens';
import './session-folder-screens';
import './session-switcher-screens';

test('fake agent home → session → prompt → permission → tool and usage', async ({
  page,
}, testInfo) => {
  await page.goto('/#/');
  await expect(page.getByText('Devin Pocket')).toBeVisible();
  await startSession(page);
  await expect(page.locator('textarea')).toBeVisible();
  await page.locator('textarea').fill('Lista los archivos de src');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Devin pide permiso|asks permission/i)).toBeVisible({
    timeout: 20_000,
  });
  await page
    .getByRole('button', { name: /allow|permitir/i })
    .first()
    .click();
  await expect(page.locator('[data-chip="usage"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Done — ./src has 3 entries.')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('working-section').last().click();
  await expect(page.getByText(/Edit src\/index\.ts|Read file|ls \.\/src/i).first()).toBeVisible({
    timeout: 20_000,
  });
  // Plan and usage are below the transcript; mobile activity stays closed until requested.
  await expect(page.getByRole('region', { name: /^(Plan)$/ })).toHaveCount(0);
  await page.getByTestId('plan-trigger').click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: /Ocultar plan|Hide plan/i }).click();
  await expect(page.getByTestId('plan-trigger')).toBeFocused();
  await page.locator('[data-chip="usage"]').click();
  await expect(page.getByRole('dialog')).toContainText(/Tokens de entrada|Input tokens/);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-chip="usage"]')).toBeFocused();
  await page.getByText('Done — ./src has 3 entries.', { exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('compact-mobile.png'), scale: 'css' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const rail = page.getByTestId('plan-sidebar');
  await expect(rail).toBeVisible();
  const transcript = page.getByTestId('chat-transcript');
  const height = (await transcript.boundingBox())?.height;
  await rail.getByRole('button', { name: /Ocultar plan|Hide plan/i }).click();
  await expect(rail).toHaveCount(0);
  expect((await transcript.boundingBox())?.height).toBe(height);
  await page.getByTestId('plan-trigger').click();
  await expect(rail).toBeVisible();
  await expect(rail.getByRole('listitem')).toHaveCount(2);
  await expect(rail.getByRole('region', { name: /En cola|Queued/i })).toHaveCount(0);
  await page.getByText('Done — ./src has 3 entries.', { exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('compact-desktop.png'), scale: 'css' });

  // A plan rail can make an existing draft wrap beyond the textarea's height cap.
  await page.setViewportSize({ width: 1024, height: 900 });
  await rail.getByRole('button', { name: /Ocultar plan|Hide plan/i }).click();
  const input = page.locator('textarea');
  const draft = 'Keep this draft visible while resizing. '.repeat(9);
  await input.fill(draft);
  await expect(input).toHaveCSS('overflow-y', 'hidden');
  const wideHeight = (await input.boundingBox())?.height ?? 0;
  expect(wideHeight).toBeLessThan(144);
  await page.getByTestId('plan-trigger').click();
  await expect(input).toHaveCSS('overflow-y', 'auto');
  await expect.poll(async () => (await input.boundingBox())?.height).toBe(144);
  await expect(input).toHaveValue(draft);
  await rail.getByRole('button', { name: /Ocultar plan|Hide plan/i }).click();
  await expect(input).toHaveCSS('overflow-y', 'hidden');
  await expect.poll(async () => (await input.boundingBox())?.height).toBe(wideHeight);
  await expect(input).toHaveValue(draft);
});

test('live item and markdown plans share the compact mobile sheet and desktop rail', async ({
  page,
}) => {
  const markdown: SessionPlan = {
    id: 'notes',
    kind: 'markdown',
    content: '# Rollout notes\n\nKeep queued messages beside the composer.',
  };
  const plans: SessionPlan[] = [
    { id: null, kind: 'items', entries: [{ content: 'Legacy step', status: 'pending' }] },
    {
      id: 'review',
      kind: 'items',
      entries: [
        { content: 'Review files', status: 'completed' },
        { content: 'Verify rollout', status: 'in_progress' },
      ],
    },
    markdown,
  ];
  let updatePlans: (next: SessionPlan[]) => void = () => {
    throw new Error('Session snapshot not received');
  };
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      const message = JSON.parse(String(raw)) as ServerMessage;
      if (message.type === 'session.snapshot') {
        updatePlans = (next) =>
          ws.send(JSON.stringify({ ...message, state: { ...message.state, plans: next } }));
        updatePlans(plans);
      } else ws.send(raw);
    });
  });
  await page.goto('/#/');
  await startSession(page);
  const trigger = page.getByTestId('plan-trigger');
  const sheet = page.getByRole('dialog');
  await expect(trigger).toContainText('1/3');
  await expect(sheet).toHaveCount(0);
  await trigger.click();
  await expect(sheet.getByRole('listitem')).toHaveCount(3);
  await expect(sheet.getByRole('heading', { name: 'Rollout notes' })).toBeVisible();
  updatePlans([markdown]);
  await expect(trigger).toHaveText('Plan');
  await expect(sheet.getByRole('listitem')).toHaveCount(0);
  await expect(sheet.getByRole('heading', { name: 'Rollout notes' })).toBeVisible();
  updatePlans([]);
  await expect(trigger).toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  updatePlans(plans);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(sheet).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  const rail = page.getByTestId('plan-sidebar');
  await expect(rail.getByRole('listitem')).toHaveCount(3);
  await expect(rail.getByRole('heading', { name: 'Rollout notes' })).toBeVisible();
  updatePlans([markdown]);
  await expect(rail.getByRole('listitem')).toHaveCount(0);
  await expect(rail.getByRole('heading', { name: 'Rollout notes' })).toBeVisible();
  updatePlans([
    { id: 'empty', kind: 'items', entries: [] },
    { id: 'blank', kind: 'markdown', content: '  ' },
  ]);
  await expect(rail).toHaveCount(0);
  await expect(trigger).toHaveCount(0);
});

test('compact controls stay on one row with long settings on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/#/');
  await startSession(page);
  await page.locator('[data-chip="settings"]').click();
  await page.locator('[data-chip="mode"]').click();
  await page.getByText('Bypass Permissions', { exact: true }).last().click();
  const settings = page.locator('[data-chip="settings"]');
  await expect(settings).toContainText('Bypass Permissions');
  await expect(settings).toBeFocused();
  const dock = page.getByTestId('composer-dock');
  await expect(dock.locator('[data-chip="settings"]')).toBeVisible();
  const box = await settings.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
  expect(box?.y).toBeGreaterThan((await page.locator('textarea').boundingBox())?.y ?? 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await settings.click();
  await page.locator('[data-chip="model"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('composer actions open commands without changing the draft', async ({ page }) => {
  await page.goto('/#/');
  await startSession(page);
  const input = page.locator('textarea').first();
  await input.fill('Borrador');
  await page
    .getByRole('button', { name: /Adjuntar y más acciones|Attach and more actions/i })
    .click();
  await page.getByRole('menuitem', { name: /Comandos|Commands/i }).click();
  await expect(page.getByRole('dialog').getByText('/plan', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('Borrador');
  await page.getByRole('dialog').getByText('/plan', { exact: true }).click();
  await expect(input).toHaveValue('/plan ');
});

test('mention button loads files and picks one', async ({ page }) => {
  await page.goto('/#/');
  await page.getByText('Fix the flaky test').click();
  const input = page.locator('textarea').first();
  await expect(input).toBeVisible({ timeout: 20_000 });
  await page
    .getByRole('button', { name: /Adjuntar y más acciones|Attach and more actions/i })
    .click();
  await page.getByRole('menuitem', { name: /Mencionar archivo|Mention file/i }).click();
  await expect(input).toBeFocused();
  const row = page.getByRole('button', { name: /package\.json/ }).first();
  await page.keyboard.type('pack');
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByRole('button', { name: /^@package\.json/ })).toBeVisible();
  await expect(input).toHaveValue('');
});

test('enter inserts a newline when enter-to-send is off', async ({ page }) => {
  await page.goto('/#/settings');
  const toggle = page.getByRole('switch', { name: /Enter envía|Enter sends/i });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await page.goto('/#/');
  await page.getByText('Fix the flaky test').click();
  const input = page.locator('textarea').first();
  await expect(input).toBeVisible({ timeout: 20_000 });
  await input.fill('línea uno');
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('línea uno\n');
  await page.goto('/#/settings');
  await page.getByRole('switch', { name: /Enter envía|Enter sends/i }).click();
});

test('settings shows the plan & quota card when the agent pushes billing info', async ({
  page,
}) => {
  await page.goto('/#/settings');
  await expect(page.getByText(/Plan y cuota|Plan & quota/i)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Fake Dev')).toBeVisible();
  await expect(page.getByText(/Cuota diaria|Daily quota/i)).toBeVisible();
  await expect(page.getByText('82%')).toBeVisible();
});

test('queued message edits in place keeping its position', async ({ page }) => {
  let firstQueuedId: string | undefined;
  let releaseFirstAck: (() => void) | undefined;
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => {
      const { cmd, id } = JSON.parse(String(msg)) as ClientEnvelope;
      if (cmd.type === 'prompt.enqueue' && cmd.blocks[0]?.type === 'text') {
        if (cmd.blocks[0].text === 'FIRST_QUEUED') firstQueuedId = id;
      }
      server.send(msg);
    });
    server.onMessage((msg) => {
      const data = JSON.parse(String(msg)) as ServerMessage;
      if (data.type === 'ack' && data.id === firstQueuedId) {
        releaseFirstAck = () => ws.send(msg);
        return;
      }
      ws.send(msg);
    });
  });
  await page.goto('/#/');
  await startSession(page);
  const input = page.locator('textarea');
  const queue = page.getByRole('region', { name: /En cola|Queued/i });
  const addToQueue = page.getByRole('button', { name: /Enviar a la cola|Send to queue/i });
  const stop = page.getByRole('button', { name: /^(Detener|Stop)$/ });
  await input.fill('QUEUE_HOLD');
  await input.press('Enter');
  try {
    await expect(page.getByText('Working on queued task')).toBeVisible();
    await expect(input).toHaveValue('');
    await input.fill('FIRST_QUEUED');
    await input.press('Enter');
    await expect(page.getByTestId('queue-trigger')).toContainText('(1)');
    await expect(queue).toBeVisible();
    await expect.poll(() => !!releaseFirstAck).toBe(true);

    await input.fill('SECOND_QUEUED');
    await expect(addToQueue).toBeDisabled();
    releaseFirstAck?.();
    await expect(addToQueue).toBeEnabled();
    await expect(input).toHaveValue('SECOND_QUEUED');
    await input.press('Enter');
    await expect(input).toHaveValue('');

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByTestId('plan-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('composer-dock').getByTestId('queue-trigger')).toBeVisible();
    await expect(queue).toBeVisible();
    const rows = queue.locator(':scope > div');
    const row = rows.filter({ hasText: 'SECOND_QUEUED' });
    await row.getByRole('button', { name: /Editar mensaje|Edit message/i }).click();
    const editing = page.getByText(/Editando mensaje en cola|Editing queued message/i);
    await expect(editing).toBeVisible();
    await expect(input).toHaveValue('SECOND_QUEUED');
    await expect(input).toBeFocused();
    await page.getByTestId('queue-trigger').click();
    await expect(row.getByText('SECOND_QUEUED')).toBeVisible();
    await expect(row.getByRole('button', { name: /Enviar ahora|Send now/i })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(input).toBeFocused();
    await input.fill('SECOND_EDITED');
    await page.getByRole('button', { name: /Guardar cambios|Save changes/i }).click();
    await expect(editing).toHaveCount(0);
    await page.getByTestId('queue-trigger').click();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('FIRST_QUEUED');
    await expect(rows.nth(1)).toContainText('SECOND_EDITED');
  } finally {
    await page.keyboard.press('Escape');
    // Stop does not drain queued prompts into the shared fake agent.
    if (await stop.isVisible()) {
      await stop.click();
      await expect(stop).toHaveCount(0);
    }
  }
});

test('new session shows busy state, blocks double-clicks and reports errors', async ({ page }) => {
  let newCount = 0;
  let ackId: string | null = null;
  let pendingAck: string | null = null;
  let deliver: ((msg: string) => void) | null = null;
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => {
      const data = JSON.parse(String(msg));
      if (data?.cmd?.type === 'session.new') {
        newCount++;
        ackId = data.id;
      }
      server.send(msg);
    });
    server.onMessage((msg) => {
      const data = JSON.parse(String(msg));
      if (data?.type === 'ack' && data.id === ackId) {
        pendingAck = String(msg);
        deliver = (m) => ws.send(m);
        return;
      }
      ws.send(msg);
    });
  });
  await page.goto('/#/');
  const newBtn = page.getByRole('button', { name: /Nueva sesión|New session/i }).first();
  await newBtn.click();
  const startBtn = page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Iniciar sesión|Start session)$/ });
  await startBtn.click();
  const busy = page.getByRole('button', { name: /Creando|Creating/i });
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  expect(newCount).toBe(1);
  deliver?.(JSON.stringify({ type: 'ack', id: ackId, ok: false, error: 'boom' }));
  await expect(
    page.getByText(/No se pudo crear la sesión|Could not create the session/i),
  ).toBeVisible();
  await expect(startBtn).toBeEnabled();
  pendingAck = null;
  await startBtn.click();
  await expect.poll(() => newCount).toBe(2);
  await expect.poll(() => pendingAck).not.toBeNull();
  deliver?.(pendingAck ?? '');
  await expect(page.locator('textarea')).toBeVisible();
});

test('ACP Markdown renders on mobile without losing file references or code', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#/');
  await startSession(page);
  await page.locator('textarea').fill('MARKDOWN_FIXTURE');
  await page.keyboard.press('Enter');
  const response = page
    .locator('.prose')
    .filter({ has: page.getByRole('heading', { name: 'Título' }) });
  await expect(response.getByRole('listitem')).toHaveCount(2);
  await expect(response.locator('table td').last()).toHaveText('$1');
  await expect(response.locator('.file-reference')).toHaveText([
    '/tmp/proyecto/src/index.ts:10-12',
    '/tmp/proyecto/README.md',
  ]);
  await expect(response.locator('script')).toHaveCount(0);
  await expect(response.locator('pre code')).toHaveText('const test = "<script>";');
  await response.locator('[data-copy-code]').click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('const test = "<script>";');
  await expect(response.locator('a')).toHaveAttribute('href', 'https://example.com');
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflows).toBe(false);
});

for (const width of [390, 1440]) {
  test(`queue expands upward inline without blocking the composer at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/#/');
    await startSession(page);
    const input = page.locator('textarea');
    const dock = page.getByTestId('composer-dock');
    const trigger = dock.getByTestId('queue-trigger');
    const queue = dock.getByRole('region', { name: /En cola|Queued/i });
    const stop = page.getByRole('button', { name: /^(Detener|Stop)$/ });
    await input.fill('QUEUE_HOLD');
    await input.press('Enter');
    try {
      await expect(page.getByText('Working on queued task')).toBeVisible();
      for (let i = 0; i < 4; i++) {
        await expect(input).toHaveValue('');
        await input.fill(`QUEUED_${i} ${'A longer queued message. '.repeat(8)}`);
        await input.press('Enter');
        await expect(trigger).toContainText(`(${i + 1})`);
      }
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(queue).toBeVisible();
      await trigger.click();
      await expect(queue).toHaveCount(0);
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(queue).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(
        queue.getByRole('button', { name: /Enviar ahora|Send now/i }).first(),
      ).toBeFocused();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCount(0);
      const panelBox = await queue.boundingBox();
      const triggerBox = await trigger.boundingBox();
      if (!panelBox || !triggerBox) throw new Error('Queue panel and trigger must be visible');
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(triggerBox.y);
      expect(panelBox.height).toBeLessThanOrEqual(247);
      await expect.poll(() => queue.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await input.fill('Keep this unsent draft');
      await input.focus();
      await expect(input).toBeFocused();
      await expect(queue).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await trigger.click();
      await expect(queue).toHaveCount(0);
      await expect(input).toHaveValue('Keep this unsent draft');
      await trigger.click();
      await queue
        .getByRole('button', { name: /Quitar mensaje|Remove message/i })
        .first()
        .click();
      await expect(trigger).toContainText('(3)');
      await expect(queue).not.toContainText('QUEUED_0');
      await expect(input).toHaveValue('Keep this unsent draft');
      await trigger.focus();
      await page.keyboard.press('Escape');
      await expect(queue).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      for (let count = 3; count > 0; count--) {
        await queue
          .getByRole('button', { name: /Quitar mensaje|Remove message/i })
          .first()
          .click();
        await expect(queue.locator(':scope > div')).toHaveCount(count - 1);
      }
      await expect(trigger).toHaveCount(0);
      await input.fill('AFTER_EMPTY');
      await input.press('Enter');
      await expect(trigger).toContainText('(1)');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(queue).toBeVisible();
    } finally {
      if (await stop.isVisible()) {
        await stop.click();
        await expect(stop).toHaveCount(0);
      }
    }
  });
}

test('queue can interrupt an active turn on mobile', async ({ page }) => {
  await page.goto('/#/');
  await startSession(page);
  await page.locator('textarea').fill('QUEUE_HOLD');
  await page.keyboard.press('Enter');
  const stop = page.getByRole('button', { name: /^(Detener|Stop)$/ });
  await expect(stop).toBeVisible();
  await page.locator('textarea').fill('QUEUE_RESULT_mobile');
  await expect(stop).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Enviar a la cola|Send to queue/i })).toBeVisible();
  await page.keyboard.press('Enter');
  const queue = page.getByRole('region', { name: /En cola|Queued/i });
  await expect(queue.getByText('QUEUE_RESULT_mobile')).toBeVisible();
  await queue.getByRole('button', { name: /Enviar ahora|Send now/i }).click();
  await expect(page.getByText('Completed QUEUE_RESULT_mobile')).toBeVisible({ timeout: 15_000 });
  await expect(queue).toHaveCount(0);
});

test('send mode setting and dropdown choose direct or queue', async ({ page }) => {
  const sent: { text: string; immediate: boolean }[] = [];
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => {
      const { cmd } = JSON.parse(String(msg)) as ClientEnvelope;
      if (cmd.type === 'prompt.enqueue' && cmd.blocks[0]?.type === 'text') {
        sent.push({ text: cmd.blocks[0].text, immediate: cmd.immediate === true });
      }
      server.send(msg);
    });
    server.onMessage((msg) => ws.send(msg));
  });

  await page.goto('/#/settings');
  await expect(page.getByRole('radio', { name: /^(Cola|Queue)$/ })).toHaveAttribute(
    'data-state',
    'on',
  );
  await page.getByRole('radio', { name: /^(Directo|Direct)$/ }).click();
  await page.goto('/#/');
  await startSession(page);
  const input = page.locator('textarea');
  await input.fill('QUEUE_HOLD');
  await input.press('Enter');
  await expect(page.getByText('Working on queued task')).toBeVisible();

  await input.fill('DIRECT_DEFAULT');
  await expect(page.getByRole('button', { name: /Enviar directo|Send direct/i })).toBeVisible();
  await input.press('Enter');
  await expect.poll(() => sent.find((s) => s.text === 'DIRECT_DEFAULT')?.immediate).toBe(true);

  await input.fill('QUEUE_OVERRIDE');
  await page.getByRole('button', { name: /Opciones de envío|Send options/i }).click();
  await page.getByRole('menuitem', { name: /Enviar a la cola|Send to queue/i }).click();
  const queue = page.getByRole('region', { name: /En cola|Queued/i });
  await expect(queue.getByText('QUEUE_OVERRIDE')).toBeVisible();
  await expect.poll(() => sent.find((s) => s.text === 'QUEUE_OVERRIDE')?.immediate).toBe(false);
  await queue.getByRole('button', { name: /Quitar mensaje|Remove message/i }).click();
  const stop = page.getByRole('button', { name: /^(Detener|Stop)$/ });
  if (await stop.isVisible()) await stop.click();
});

test('ctrl enter uses the opposite send action on desktop', async ({ page }) => {
  const sent: { text: string; immediate: boolean }[] = [];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => {
      const { cmd } = JSON.parse(String(msg)) as ClientEnvelope;
      if (cmd.type === 'prompt.enqueue' && cmd.blocks[0]?.type === 'text') {
        sent.push({ text: cmd.blocks[0].text, immediate: cmd.immediate === true });
      }
      server.send(msg);
    });
    server.onMessage((msg) => ws.send(msg));
  });

  await page.goto('/#/');
  await startSession(page);
  const input = page.locator('textarea');
  await expect(input).not.toHaveAttribute('placeholder', /Ctrl\+Enter/);
  await input.fill('QUEUE_HOLD');
  await expect(page.getByRole('button', { name: /Enviar directo|Send direct/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Opciones de envío|Send options/i })).toHaveCount(
    0,
  );
  await input.press('Enter');
  await expect.poll(() => sent.find((s) => s.text === 'QUEUE_HOLD')?.immediate).toBe(true);
  await expect(page.getByText('Working on queued task')).toBeVisible();
  await expect(input).toHaveAttribute('placeholder', /Ctrl\+Enter/);

  await input.fill('CTRL_DIRECT');
  await expect(page.getByRole('button', { name: /Enviar a la cola|Send to queue/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Opciones de envío|Send options/i })).toBeVisible();
  await input.press('Control+Enter');
  await expect.poll(() => sent.find((s) => s.text === 'CTRL_DIRECT')?.immediate).toBe(true);
  await expect(input).toHaveValue('');

  await input.fill('ALT_QUEUE');
  await input.press('Alt+Enter');
  await expect.poll(() => sent.find((s) => s.text === 'ALT_QUEUE')?.immediate).toBe(false);

  const send = page.getByRole('button', { name: /Enviar a la cola|Send to queue/i });
  await input.fill('STILL_DRAFT');
  const inputBox = await input.boundingBox();
  const sendBox = await send.boundingBox();
  const shellBox = await input.evaluate((el) => el.parentElement?.getBoundingClientRect());
  expect(inputBox).toBeTruthy();
  expect(sendBox).toBeTruthy();
  expect(shellBox).toBeTruthy();
  if (!inputBox || !sendBox || !shellBox) return;
  expect(sendBox.y).toBeGreaterThan(inputBox.y + inputBox.height - 1);
  expect(inputBox.width).toBeGreaterThan(shellBox.width - 4);

  await input.fill('');
  const stop = page.getByRole('button', { name: /^(Detener|Stop)$/ });
  await stop.click();
  await expect(stop).toHaveCount(0);
  await input.fill('AFTER_STOP_WITH_PENDING_QUEUE');
  await expect(page.getByRole('button', { name: /Enviar a la cola|Send to queue/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Opciones de envío|Send options/i })).toBeVisible();
  await input.press('Enter');
  await expect
    .poll(() => sent.find((s) => s.text === 'AFTER_STOP_WITH_PENDING_QUEUE')?.immediate)
    .toBe(false);
});

test('long history renders the last page and expands on load earlier', async ({ page }) => {
  await page.goto('/#/');
  await page.getByText('Fix the flaky test').click();
  const earlier = page.getByRole('button', { name: /Cargar.*anteriores|Load.*earlier/i });
  await expect(earlier).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('working-section').last().dispatchEvent('click');
  // newest items rendered; oldest stay out of the DOM
  await expect(page.getByRole('button', { name: 'Filler call 80', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filler call 1', exact: true })).toHaveCount(0);
  await earlier.dispatchEvent('click'); // no scroll — it would auto-expand
  await expect(page.getByRole('button', { name: 'Filler call 80', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filler call 1', exact: true })).toBeVisible();
  await expect(earlier).toHaveCount(0);
  // a double session.open would have replayed the history twice
  await expect(page.getByText('package.json is 22 lines.')).toHaveCount(1);
});

test('side question works alongside an active turn', async ({ page }) => {
  await page.goto('/#/');
  await startSession(page);
  await expect(page.getByRole('button', { name: /Pregunta aparte|Side question/i })).toBeVisible();
  await page.locator('textarea').first().fill('QUEUE_HOLD');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Working on queued task')).toBeVisible();
  await page.getByRole('button', { name: /Pregunta aparte|Side question/i }).click();
  const panel = page.getByRole('region', { name: /Pregunta aparte|Side question/i });
  await panel.getByRole('textbox').fill('¿Cómo va?');
  await panel
    .getByRole('button', { name: /Preguntar sin interrumpir|Ask without interrupting/i })
    .click();
  await expect(panel.getByText('Side answer: ¿Cómo va?')).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Detener|Stop)$/ })).toBeVisible();
  await expect(page.locator('.prose').filter({ hasText: 'Side answer:' })).toHaveCount(1);
});
