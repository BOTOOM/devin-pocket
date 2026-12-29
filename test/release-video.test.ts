import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:https';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const generator = fileURLToPath(new URL('../release-video/generate.mjs', import.meta.url));
const pocket = new URL('../release-video/examples/devin-pocket-v0.25.0.json', import.meta.url);
const opencode = new URL('../release-video/examples/opencode-v2.6.7.json', import.meta.url);
const exec = promisify(execFile);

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

  function generate(input: string, ...args: string[]) {
    return spawnSync(process.execPath, [generator, '--input', input, '--output', output, ...args], {
      encoding: 'utf8',
    });
  }

  it('generates a self-contained OpenCode composition', async () => {
    const result = generate(fileURLToPath(opencode));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const html = await readFile(join(output, 'index.html'), 'utf8');
    expect(html).toMatch(/data-width="1920"\s+data-height="1080"\s+data-duration="25"/);
    const css = await readFile(join(output, 'look.css'), 'utf8');
    const content = [html, css].join('\n');
    expect(content).toContain('desktop-shell');
    expect(content).toContain('#74448');
    expect(content).not.toMatch(/\{\{\w+\}\}/);
    expect(content).not.toMatch(/src="https?:/);
    const audio = await readFile(join(output, 'soundtrack.wav'));
    expect(audio.toString('ascii', 0, 4)).toBe('RIFF');
    expect(audio.readUInt32LE(40)).toBe(44100 * 25 * 2);
    expect(html).toContain('Exportar sesión');
    expect(html).toContain('Lector de pantalla');
    await expect(readFile(join(output, 'assets', 'pocket.mp4'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(
      JSON.parse(await readFile(join(output, 'package.json'), 'utf8')).scripts.render,
    ).toContain('--fps 30');
  });

  it('escapes release copy, including literal template delimiters', async () => {
    const spec = JSON.parse(await readFile(opencode, 'utf8'));
    const input = join(workspace, 'spec.json');
    spec.hook = '<script>{{project}}</script> & listo';
    await writeFile(input, JSON.stringify(spec));
    const result = generate(input);
    expect(result.status).toBe(0);
    const html = await readFile(join(output, 'index.html'), 'utf8');
    expect(html).toContain('&lt;script&gt;{{project}}&lt;/script&gt; &amp; listo');
  });

  it.each(['landing', 'vertical'])(
    'captures, builds, then copies the %s Pocket project',
    async (format) => {
      const cwd = join(workspace, 'promo', 'dictation');
      await mkdir(cwd, { recursive: true });
      await writeFile(join(workspace, 'package.json'), '{"version":"0.25.0"}');
      await writeFile(
        join(cwd, 'capture.mjs'),
        `
      import fs from 'node:fs';
      fs.writeFileSync('capture.txt', 'real-ui fixture');
    `,
      );
      await writeFile(
        join(cwd, 'build.mjs'),
        `
      import fs from 'node:fs';
      for (const format of ['landing', 'vertical']) {
        fs.mkdirSync('dist/' + format + '/assets', { recursive: true });
        fs.writeFileSync('dist/' + format + '/index.html', format);
        fs.copyFileSync('capture.txt', 'dist/' + format + '/assets/capture.txt');
      }
    `,
      );
      const args = format === 'landing' ? [] : ['--format', format];
      const result = generate(fileURLToPath(pocket), '--promo-root', workspace, ...args);
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(await readFile(join(output, 'index.html'), 'utf8')).toBe(format);
      expect(await readFile(join(output, 'assets', 'capture.txt'), 'utf8')).toBe('real-ui fixture');
    },
  );

  it('explains how to generate Pocket without bundled promo sources', async () => {
    expect(generate(fileURLToPath(pocket), '--promo-root', workspace)).toMatchObject({
      status: 1,
      stderr: expect.stringContaining('Usa --promo-root con el checkout del PR #46.'),
    });
    await expect(readFile(join(output, 'index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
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

describe('semantic-release video handoff', () => {
  const gitHubRelease = { pluginName: '@semantic-release/github', id: 42 };
  const nextRelease = { gitTag: 'v1.2.3' };

  it.each([
    { result: false, output: '' },
    { result: { releases: [gitHubRelease] }, output: '' },
    { result: { nextRelease, releases: [{ pluginName: '@semantic-release/npm' }] }, output: '' },
    { result: { nextRelease, releases: [gitHubRelease] }, output: 'published_tag=v1.2.3\n' },
  ])('exports the tag only for a new GitHub release: $result', async ({ result, output }) => {
    const workflow = await readFile(
      new URL('../.github/workflows/release.yml', import.meta.url),
      'utf8',
    );
    const script = workflow.match(/<<'NODE'\n([\s\S]*?)\n {10}NODE/)?.[1];
    if (!script) throw new Error('Missing semantic-release workflow step');
    const workspace = await mkdtemp(join(tmpdir(), 'published-tag-'));
    try {
      const outputFile = join(workspace, 'output');
      await writeFile(outputFile, '');
      await exec(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          script.replace(
            "import semanticRelease from 'semantic-release';",
            `const semanticRelease = async () => (${JSON.stringify(result)});`,
          ),
        ],
        { env: { ...process.env, GITHUB_OUTPUT: outputFile } },
      );
      expect(await readFile(outputFile, 'utf8')).toBe(output);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform !== 'linux')('release video webhook (local HTTPS)', () => {
  const release = {
    tag: 'v1.2.3',
    release_name: 'Pocket 1.2.3',
    release_url: 'https://github.com/BOTOOM/devin-pocket/releases/tag/v1.2.3',
    release_notes: 'Notas con "comillas"\ny otra línea.',
  };
  let workspace: string;
  let server: Server | undefined;
  let status: number;
  let requests: Array<{ secret: string | string[] | undefined; bearer?: string; body: unknown }>;
  let env: NodeJS.ProcessEnv;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'release-video-hook-'));
    const cert = join(workspace, 'cert.pem');
    const key = join(workspace, 'key.pem');
    await exec('openssl', [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      '-nodes',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert,
    ]);
    requests = [];
    status = 202;
    server = createServer({ cert: await readFile(cert), key: await readFile(key) }, (req, res) => {
      let body = '';
      req.setEncoding('utf8').on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        requests.push({
          secret: req.headers['x-webhook-secret'],
          bearer: req.headers.authorization,
          body: JSON.parse(body),
        });
        res.writeHead(status).end();
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No local webhook address');

    const eventPath = join(workspace, 'event.json');
    await writeFile(
      eventPath,
      JSON.stringify({
        release: {
          tag_name: release.tag,
          name: null,
          html_url: release.release_url,
          body: null,
        },
      }),
    );
    const ghResponse = join(workspace, 'gh-response.json');
    await writeFile(
      ghResponse,
      JSON.stringify({
        tagName: release.tag,
        name: release.release_name,
        url: release.release_url,
        body: release.release_notes,
        isDraft: false,
      }),
    );
    await writeFile(
      join(workspace, 'gh'),
      [
        '#!/bin/bash',
        'set -eu',
        '[[ "$1 $2 $3 $4 $5 $6 $7" == "release view --repo BOTOOM/devin-pocket --json tagName,name,url,body,isDraft --" ]]',
        `[[ "\${8:-}" == "$EXPECTED_LOOKUP_TAG" ]]`,
        'cat "$GH_RESPONSE"',
      ].join('\n'),
      { mode: 0o700 },
    );
    env = {
      ...process.env,
      PATH: [workspace, process.env.PATH].join(delimiter),
      CURL_CA_BUNDLE: cert,
      NO_PROXY: '127.0.0.1',
      GITHUB_REPOSITORY: 'BOTOOM/devin-pocket',
      GITHUB_EVENT_PATH: eventPath,
      DEVIN_RELEASE_WEBHOOK_URL: `https://127.0.0.1:${address.port}/incoming`,
      DEVIN_RELEASE_WEBHOOK_SECRET: 'local-fixture-secret',
      GH_RESPONSE: ghResponse,
      GH_TOKEN: '',
      PUBLISHED_TAG: '',
      RELEASE_TAG: '',
      EXPECTED_LOOKUP_TAG: '',
    };
  });

  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
    await rm(workspace, { recursive: true, force: true });
  });

  async function notify(event: string, overrides: NodeJS.ProcessEnv = {}) {
    const workflow = await readFile(
      new URL('../.github/workflows/release-video.yml', import.meta.url),
      'utf8',
    );
    const script = workflow.split('        run: |\n')[1];
    if (!script) throw new Error('Missing webhook workflow step');
    return exec('bash', ['-c', script.replace(/^ {10}/gm, '')], {
      env: { ...env, GITHUB_EVENT_NAME: event, ...overrides },
      timeout: 5000,
    });
  }

  it.each([
    ['release', 'release', {}],
    ['workflow_dispatch', 'workflow_dispatch', {}],
    [
      'manual tag',
      'workflow_dispatch',
      { RELEASE_TAG: release.tag, EXPECTED_LOOKUP_TAG: release.tag },
    ],
    ['workflow_call', 'push', { PUBLISHED_TAG: release.tag, EXPECTED_LOOKUP_TAG: release.tag }],
    [
      'workflow_call from manual publisher',
      'workflow_dispatch',
      {
        PUBLISHED_TAG: release.tag,
        EXPECTED_LOOKUP_TAG: release.tag,
      },
    ],
  ])('sends the authenticated JSON on %s', async (path, event, overrides) => {
    const result = await notify(event, overrides);
    expect(result.stdout).toContain('Release video request accepted (HTTP 202).');
    expect(requests).toEqual([
      {
        secret: 'local-fixture-secret',
        bearer: undefined,
        body: {
          ...release,
          ...(path === 'release' ? { release_name: release.tag, release_notes: '' } : {}),
          event: path.startsWith('workflow_call') ? 'workflow_call' : event,
          repo: 'BOTOOM/devin-pocket',
          config_path: '.release-video.yml',
        },
      },
    ]);
  });

  it.each(['DEVIN_RELEASE_WEBHOOK_URL', 'DEVIN_RELEASE_WEBHOOK_SECRET'])(
    'skips without %s',
    async (secret) => {
      const result = await notify('workflow_dispatch', { [secret]: '' });
      expect(result.stdout).toContain(
        'Release video skipped. Set DEVIN_RELEASE_WEBHOOK_URL and DEVIN_RELEASE_WEBHOOK_SECRET',
      );
      expect(requests).toEqual([]);
    },
  );

  it('fails on a non-2xx response without reporting acceptance', async () => {
    status = 403;
    await expect(notify('release')).rejects.toMatchObject({
      code: 1,
      stdout: '::error::Release video webhook returned HTTP 403.\n',
    });
    expect(requests).toHaveLength(1);
  });
});
