import { expect, test } from '@playwright/test';
import { MAX_IMAGE_BYTES, MAX_PROMPT_IMAGES } from '../src/shared/attachments';
import type { ClientEnvelope, ContentBlock } from '../src/shared/protocol';
import { startSession } from './session-helpers';

test.use({ locale: 'es-ES' });

function image(name: string, bytes = 1024) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
  const buffer = Buffer.alloc(bytes, ' ');
  buffer.write(svg);
  return { name, mimeType: 'image/svg+xml', buffer };
}

test('does not offer text copy for an image-only message', async ({ page }) => {
  await page.goto('/#/');
  await startSession(page);
  await page.locator('input[type=file]').setInputFiles(image('image-only.svg'));
  await page.getByRole('button', { name: /Enviar a la cola|Send to queue/i }).click();
  const message = page.getByTestId('user-message');
  await expect(message.locator('img')).toBeVisible();
  await expect(message.locator('button[aria-label="Copiar mensaje"]')).toHaveCount(0);
});

test('blocks sending draft text until the selected image is ready', async ({ page }) => {
  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL;
    const released = new Promise<void>((resolve) => {
      window.addEventListener('release-image-read', () => resolve(), { once: true });
    });
    FileReader.prototype.readAsDataURL = function (file) {
      void released.then(() => read.call(this, file));
    };
  });
  const prompts: ContentBlock[][] = [];
  page.on('websocket', (socket) => {
    if (!socket.url().endsWith('/ws')) return;
    socket.on('framesent', ({ payload }) => {
      const { cmd } = JSON.parse(String(payload)) as ClientEnvelope;
      if (cmd.type === 'prompt.enqueue') prompts.push(cmd.blocks);
    });
  });
  await page.goto('/#/');
  await startSession(page);
  const input = page.locator('textarea');
  const send = page.getByRole('button', { name: /Enviar a la cola|Send to queue/i });
  await input.fill('Describe esta imagen');
  await page.locator('input[type=file]').setInputFiles(image('pending.svg'));
  await expect(send).toBeDisabled();
  await input.press('Enter');
  await expect(input).toHaveValue('Describe esta imagen');

  await page.evaluate(() => window.dispatchEvent(new Event('release-image-read')));
  await expect(page.getByAltText('pending.svg')).toBeVisible();
  await expect(send).toBeEnabled();
  await send.click();
  await expect
    .poll(() => prompts)
    .toEqual([
      [
        { type: 'text', text: 'Describe esta imagen' },
        expect.objectContaining({ type: 'image', mimeType: 'image/svg+xml' }),
      ],
    ]);
});

test('accepts a 2 MiB image and warns in Spanish for an image over 10 MiB', async ({ page }) => {
  await page.goto('/#/');
  await startSession(page);
  const picker = page.locator('input[type=file]');
  await picker.setInputFiles(image('phone-photo.svg', 2 * 1024 * 1024));
  await expect(page.getByAltText('phone-photo.svg')).toBeVisible();
  await picker.setInputFiles(image('oversized.svg', MAX_IMAGE_BYTES + 1));
  await expect(
    page.getByText('oversized.svg es demasiado grande (máx. 10 MiB por imagen)'),
  ).toBeVisible();
  await expect(page.getByAltText('oversized.svg')).toHaveCount(0);
  await expect(page.getByAltText('phone-photo.svg')).toBeVisible();
});

test('counts images and bytes across selections and frees space when an image is removed', async ({
  page,
}) => {
  await page.goto('/#/');
  await startSession(page);
  const picker = page.locator('input[type=file]');
  await picker.setInputFiles([
    image('large-1.svg', MAX_IMAGE_BYTES),
    image('large-2.svg', MAX_IMAGE_BYTES),
  ]);
  await expect(page.getByAltText('large-2.svg')).toBeVisible();
  const extra = image('extra.svg', 5 * 1024 * 1024);
  await picker.setInputFiles(extra);
  await expect(
    page.getByText('Las imágenes no pueden superar 20 MiB en total por mensaje'),
  ).toBeVisible();
  await expect(page.getByAltText(extra.name)).toHaveCount(0);
  await page.getByRole('button', { name: /large-1\.svg/ }).click();
  await picker.setInputFiles(extra);
  await expect(page.getByAltText(extra.name)).toBeVisible();

  await picker.setInputFiles(
    Array.from({ length: MAX_PROMPT_IMAGES - 2 }, (_, i) => image(`small-${i}.svg`)),
  );
  await expect(page.getByAltText(`small-${MAX_PROMPT_IMAGES - 3}.svg`)).toBeVisible();
  await picker.setInputFiles(image('one-more.svg'));
  await expect(page.getByText('Puedes adjuntar hasta 8 imágenes por mensaje')).toBeVisible();
  await expect(page.getByAltText('one-more.svg')).toHaveCount(0);
});
