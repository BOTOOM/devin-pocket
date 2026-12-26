import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const generator = fileURLToPath(new URL('../release-video/generate.mjs', import.meta.url));
const pocket = new URL('../release-video/examples/devin-pocket-v0.25.0.json', import.meta.url);
const opencode = new URL('../release-video/examples/opencode-v2.6.7.json', import.meta.url);

describe('release video generator', () => {
  let workspace: string;
  let output: string;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'release-video-'));
    output = join(workspace, 'video');
  });

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  function generate(input: string) {
    return spawnSync(process.execPath, [generator, '--input', input, '--output', output], {
      encoding: 'utf8',
    });
  }

  it.each([
    [pocket, 'pocket-recording', '6c7609b'],
    [opencode, 'desktop-shell', '#74448'],
  ])('generates a self-contained %s composition', async (example, visual, ref) => {
    const result = generate(fileURLToPath(example));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const html = await readFile(join(output, 'index.html'), 'utf8');
    expect(html).toMatch(/data-width="1920"\s+data-height="1080"\s+data-duration="25"/);
    const css = await readFile(join(output, 'look.css'), 'utf8');
    const content = [html, css].join('\n');
    expect(content).toContain(visual);
    expect(content).toContain(ref);
    expect(content).not.toMatch(/\{\{\w+\}\}/);
    expect(content).not.toMatch(/src="https?:/);
    const audio = await readFile(join(output, 'soundtrack.wav'));
    expect(audio.toString('ascii', 0, 4)).toBe('RIFF');
    expect(audio.readUInt32LE(40)).toBe(44100 * 25 * 2);
    if (example === pocket) {
      expect(html).toContain('Auto-scroll al final');
      const recording = await readFile(join(output, 'assets', 'pocket.mp4'));
      expect(recording.toString('ascii', 4, 8)).toBe('ftyp');
    } else {
      expect(html).toContain('Exportar sesión');
      expect(html).toContain('Lector de pantalla');
      await expect(readFile(join(output, 'assets', 'pocket.mp4'))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    }
    expect(
      JSON.parse(await readFile(join(output, 'package.json'), 'utf8')).scripts.render,
    ).toContain('--fps 30');
  });

  it('escapes release copy, including literal template delimiters', async () => {
    const spec = JSON.parse(await readFile(pocket, 'utf8'));
    const input = join(workspace, 'spec.json');
    spec.hook = '<script>{{project}}</script> & listo';
    await writeFile(input, JSON.stringify(spec));
    const result = generate(input);
    expect(result.status).toBe(0);
    const html = await readFile(join(output, 'index.html'), 'utf8');
    expect(html).toContain('&lt;script&gt;{{project}}&lt;/script&gt; &amp; listo');
  });

  it('rejects empty changes and unsafe URLs without creating an output', async () => {
    const spec = JSON.parse(await readFile(pocket, 'utf8'));
    const input = join(workspace, 'spec.json');
    await writeFile(input, JSON.stringify({ ...spec, changes: [] }));
    expect(generate(input)).toMatchObject({
      status: 1,
      stderr: expect.stringContaining('changes:'),
    });
    await writeFile(input, JSON.stringify({ ...spec, releaseUrl: 'javascript:alert(1)' }));
    expect(generate(input)).toMatchObject({
      status: 1,
      stderr: expect.stringContaining('releaseUrl:'),
    });
    await expect(readFile(join(output, 'index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
