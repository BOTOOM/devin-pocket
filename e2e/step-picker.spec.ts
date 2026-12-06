import { expect, test } from '@playwright/test';
import { startSession } from './session-helpers';

test('searches prior steps, previews and confirms revert, then forks on mobile', async ({
  page,
}) => {
  await page.goto('/#/');
  await startSession(page);
  const source = page.url();
  const input = page.locator('textarea').first();
  for (const prompt of ['prepare workspace', 'update configuration']) {
    await input.fill(`STEP_FIXTURE ${prompt}`);
    await input.press('Enter');
    await expect(page.getByText(`Done: ${prompt}`, { exact: true })).toBeVisible();
  }

  await input.fill('/revert ');
  const sheet = page.getByRole('dialog');
  await expect(
    sheet.getByRole('heading', { name: /Revertir sesión|Revert session/ }),
  ).toBeVisible();
  await sheet.getByRole('searchbox').fill('configuration');
  await expect(sheet.getByRole('button', { name: /prepare workspace/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: /update configuration/ }).click();
  await expect(
    sheet.getByRole('heading', { name: /Confirmar reversión|Confirm revert/ }),
  ).toBeVisible();
  await expect(sheet.getByText(/src\/index\.ts/)).toBeVisible();
  await expect(sheet.getByText('External action cannot be undone')).toBeVisible();
  await sheet.getByRole('button', { name: /Cancelar|Cancel/ }).click();
  await expect(page.getByText('Done: update configuration', { exact: true })).toBeVisible();

  await input.fill('/revert');
  await input.press('Enter');
  await sheet.getByRole('button', { name: /update configuration/ }).click();
  await sheet
    .getByRole('button', { name: /Revertir desde este paso|Revert from this step/ })
    .click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('Done: update configuration', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Done: prepare workspace', { exact: true })).toHaveCount(1);
  expect(page.url()).toBe(source);

  await page
    .getByRole('button', { name: /Adjuntar y más acciones|Attach and more actions/i })
    .click();
  await page.getByRole('menuitem', { name: /Comandos|Commands/i }).click();
  await sheet.getByRole('option', { name: /\/fork/ }).click();
  await sheet.getByRole('button', { name: /prepare workspace/ }).click();
  await expect(page).toHaveURL((url) => url.href !== source && url.hash.includes('fork-'));
  await expect(page.getByText('Done: prepare workspace', { exact: true })).toBeVisible();
});

test.describe('message actions at 400px', () => {
  test.use({
    viewport: { width: 400, height: 860 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });

  test('copies full text and acts on the matching step without opening the picker', async ({
    page,
  }, testInfo) => {
    await page.goto('/#/');
    await startSession(page);
    const source = page.url();
    const input = page.locator('textarea').first();
    const copy = /Copiar mensaje|Copy message/;
    const fork = /Ramificar desde este mensaje|Fork from this message/;
    const revert = /Revertir desde este mensaje|Revert from this message/;
    const message = (text: string) => page.getByTestId('user-message').filter({ hasText: text });
    const submit = async (prompt: string) => {
      await input.fill(prompt);
      await input.press('Enter');
    };
    const fullText = 'STEP_FIXTURE prepare workspace\nwith all required settings';
    await submit(fullText);
    const first = message('prepare workspace');
    await expect(first.getByRole('button', { name: fork })).toBeEnabled();

    await submit('STEER_SLOW_2000');
    const unmatched = message('STEER_SLOW_2000');
    await expect(unmatched.getByRole('button', { name: copy })).toBeEnabled();
    await expect(first.getByRole('button', { name: fork })).toBeDisabled();
    await expect(first.getByRole('button', { name: revert })).toBeDisabled();
    await expect(page.getByText('Completed STEER_SLOW_2000', { exact: true })).toBeVisible();
    await expect(unmatched.getByRole('button', { name: fork })).toHaveCount(0);
    await expect(unmatched.getByRole('button', { name: revert })).toHaveCount(0);

    await submit('STEP_FIXTURE update configuration');
    const second = message('update configuration');
    const directRevert = second.getByRole('button', { name: revert });
    await expect(directRevert).toBeEnabled();
    await page.screenshot({
      path: testInfo.outputPath('message-actions-400.png'),
      animations: 'disabled',
      scale: 'css',
    });
    await directRevert.tap();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('searchbox')).toHaveCount(0);
    await expect(
      sheet.getByRole('heading', { name: /Confirmar reversión|Confirm revert/ }),
    ).toBeVisible();
    await expect(sheet.getByText(/update configuration/)).toBeVisible();
    await expect(sheet.getByText(/src\/index\.ts/)).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('message-revert-400.png'),
      animations: 'disabled',
      scale: 'css',
    });
    await sheet.getByRole('button', { name: /Cancelar|Cancel/ }).tap();
    await expect(second).toBeVisible();
    await first.getByRole('button', { name: copy }).tap();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(fullText);

    await directRevert.tap();
    await sheet
      .getByRole('button', { name: /Revertir desde este paso|Revert from this step/ })
      .tap();
    await expect(sheet).toHaveCount(0);
    await expect(second).toHaveCount(0);
    await first.getByRole('button', { name: fork }).tap();
    await expect(page).toHaveURL((url) => url.href !== source && url.hash.includes('fork-'));
    await expect(page.getByTestId('user-message')).toHaveCount(1);
    await expect(first.getByRole('button', { name: revert })).toBeEnabled();
  });
});
