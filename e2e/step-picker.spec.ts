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

  await page.getByRole('button', { name: /Comandos|Commands/i }).click();
  await sheet.getByRole('option', { name: /\/fork/ }).click();
  await sheet.getByRole('button', { name: /prepare workspace/ }).click();
  await expect(page).toHaveURL((url) => url.href !== source && url.hash.includes('fork-'));
  await expect(page.getByText('Done: prepare workspace', { exact: true })).toBeVisible();
});
