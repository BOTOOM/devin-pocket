import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const palette = {
  background: '#0b1017',
  surface: '#131d28',
  foreground: '#f4f8fc',
  muted: '#adbfce',
  accent: '#aafb85',
};
const duration = 22;
const fps = 30;
const scenes = ['hero', 'spotlight', 'changelog', 'outro'];
const dateFormat = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeZone: 'UTC' });

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

function text(value, field, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new Error(`${field}: se requiere texto de 1 a ${max} caracteres.`);
  }
  return value.trim();
}

function object(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field}: se requiere un objeto.`);
  }
  return value;
}

function list(value, field, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new Error(`${field}: se requieren entre ${min} y ${max} elementos.`);
  }
  return value;
}

function prepareRelease(value) {
  const spec = object(value, 'Release');
  const feature = object(spec.feature, 'feature');
  const { visual } = feature;
  if (visual !== 'waveform' && visual !== 'terminal') {
    throw new Error('feature.visual: elige waveform o terminal.');
  }

  const date = text(spec.date, 'date', 10);
  const timestamp = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(timestamp.getTime()) ||
    timestamp.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('date: se requiere una fecha válida con formato AAAA-MM-DD.');
  }

  const releaseUrl = text(spec.releaseUrl, 'releaseUrl', 160);
  const url = URL.parse(releaseUrl);
  if (
    url?.origin !== 'https://github.com' ||
    url.username ||
    url.password ||
    !/^\/[^/]+\/[^/]+\/releases\/tag\/.+/.test(url.pathname) ||
    url.search ||
    url.hash
  ) {
    throw new Error('releaseUrl: se requiere la URL HTTPS de una versión de GitHub.');
  }

  const colors = spec.palette === undefined ? {} : object(spec.palette, 'palette');
  const brand = Object.fromEntries(
    Object.entries(palette).map(([key, fallback]) => {
      const color = Object.hasOwn(colors, key) ? colors[key] : fallback;
      if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) {
        throw new Error(`palette.${key}: se requiere un color hexadecimal de seis dígitos.`);
      }
      return [key, color];
    }),
  );

  const bullets = list(feature.bullets, 'feature.bullets', 2, 3).map((line, index) =>
    escapeHtml(text(line, `feature.bullets[${index}]`, 77)),
  );
  const preview = list(feature.preview, 'feature.preview', 3, 3).map((line, index) =>
    escapeHtml(text(line, `feature.preview[${index}]`, 44)),
  );
  const changes = list(spec.changes, 'changes', 1, 3).map((entry, index) => {
    const field = `changes[${index}]`;
    const change = object(entry, field);
    const read = (key, max) => escapeHtml(text(change[key], `${field}.${key}`, max));
    return {
      kind: read('kind', 20),
      title: read('title', 38),
      description: read('description', 95),
      ref: read('ref', 24),
    };
  });

  const installCommand = escapeHtml(text(spec.installCommand, 'installCommand', 56));
  return {
    palette: Object.entries(brand)
      .map(([key, color]) => `--${key === 'foreground' ? 'text' : key}: ${color};`)
      .join('\n      '),
    project: escapeHtml(text(spec.project, 'project', 23)),
    initials: escapeHtml(text(spec.initials, 'initials', 3)),
    tag: escapeHtml(text(spec.tag, 'tag', 26)),
    date,
    dateLabel: escapeHtml(dateFormat.format(timestamp)),
    subtitle: escapeHtml(text(spec.subtitle, 'subtitle', 75)),
    hook: escapeHtml(text(spec.hook, 'hook', 55)),
    releaseUrl: escapeHtml(url.href),
    releaseUrlLabel: escapeHtml(`${url.host}${url.pathname}`),
    installCommand,
    featureLabel: escapeHtml(text(feature.label, 'feature.label', 25)),
    headline: escapeHtml(text(feature.headline, 'feature.headline', 45)),
    bullets: bullets
      .map(
        (line, index) =>
          `<li class="reveal" style="--t: ${(0.38 + index * 0.16).toFixed(2)}s">${line}</li>`,
      )
      .join(''),
    visual: visual === 'waveform' ? waveform(preview) : terminal(preview, installCommand),
    changes: changes
      .map(
        ({ kind, title, description, ref }, index) =>
          `<article class="change-card reveal" style="--t: ${(0.3 + index * 0.18).toFixed(2)}s">
        <span class="eyebrow">${kind}</span><h3>${title}</h3><p>${description}</p><span class="chip">${ref}</span>
      </article>`,
      )
      .join(''),
  };
}

function waveform(preview) {
  const bars = Array.from({ length: 38 }, (_, index) => {
    const height = 20 + ((index * 47 + index * index * 13) % 96);
    const time = (0.05 + ((index * 7) % 11) * 0.033).toFixed(3);
    return `<span class="bar" style="--bar: ${height}px; --t: ${time}s"></span>`;
  }).join('');
  const lines = preview
    .map(
      (line, index) =>
        `<p class="preview-line reveal" style="--t: ${(1.05 + index * 1.65).toFixed(2)}s">${line}</p>`,
    )
    .join('');
  return `<div class="demo-body">
    <div class="waveform" aria-hidden="true">${bars}</div>
    <p class="demo-label">● ESCUCHANDO</p>
    <div class="preview-bubble" data-layout-allow-overflow><div class="preview-scroll">${lines}</div></div>
  </div>`;
}

function terminal(preview, command) {
  const icons = ['↗', '{}', '&lt;/&gt;'];
  return `<div class="demo-body terminal-body">
    <p class="terminal-prompt">$ ${command}</p>
    ${preview
      .map(
        (line, index) =>
          `<div class="terminal-row reveal" style="--t: ${(1.22 + index * 0.91).toFixed(2)}s">
        <span class="terminal-icon" aria-hidden="true" data-layout-ignore>${icons[index]}</span><span>${line}</span>
      </div>`,
      )
      .join('')}
  </div>`;
}

function soundtrack() {
  const rate = 44100;
  const frames = rate * duration;
  const pcm = Buffer.alloc(44 + frames * 2);
  pcm.write('RIFF', 0);
  pcm.writeUInt32LE(pcm.length - 8, 4);
  pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(rate, 24);
  pcm.writeUInt32LE(rate * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36);
  pcm.writeUInt32LE(frames * 2, 40);

  const chords = [
    [110, 164.81, 220, 261.63],
    [98, 146.83, 196, 246.94],
    [87.31, 130.81, 174.61, 220],
    [82.41, 123.47, 164.81, 207.65],
  ];
  const boundaries = [0, 4.5, 11.5, 17.5];
  const tau = Math.PI * 2;
  for (let frame = 0; frame < frames; frame += 1) {
    const time = frame / rate;
    const section = time < 4.5 ? 0 : time < 11.5 ? 1 : time < 17.5 ? 2 : 3;
    const age = time - boundaries[section];
    const end = (boundaries[section + 1] ?? duration) - time;
    const fade = Math.min(1, age * 5, end * 4);
    const chord = chords[section];
    const bed =
      Math.sin(tau * chord[0] * time) * 0.105 +
      Math.sin(tau * chord[1] * time) * 0.052 +
      Math.sin(tau * chord[2] * time) * 0.038;
    const beat = age % 0.375;
    const step = Math.floor(age / 0.375) % chord.length;
    const note =
      Math.sin(tau * 2 * chord[step] * beat) *
      Math.min(1, beat * 100) *
      Math.exp(-beat * 12) *
      0.095;
    pcm.writeInt16LE(Math.round((bed + note) * fade * 32767), 44 + frame * 2);
  }
  return pcm;
}

async function main() {
  const { values } = parseArgs({
    options: { input: { type: 'string' }, output: { type: 'string' } },
  });
  if (!values.input || !values.output) {
    throw new Error(
      'Uso: node release-video/generate.mjs --input <release.json> --output <directorio>',
    );
  }

  const spec = prepareRelease(JSON.parse(await readFile(values.input, 'utf8')));
  const templates = ['index.html', ...scenes.map((scene) => `compositions/${scene}.html`)];
  const html = await Promise.all(
    templates.map(async (path) => {
      const template = await readFile(new URL(path, import.meta.url), 'utf8');
      const content = template.replace(
        /\/\*\s*\{\{(palette)\}\}\s*\*\/|\{\{(\w+)\}\}/g,
        (_, css, slot) => {
          const key = css ?? slot;
          if (!Object.hasOwn(spec, key)) throw new Error(`Campo de plantilla desconocido: ${key}`);
          return spec[key];
        },
      );
      return { path, content };
    }),
  );
  const config = {
    $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
    paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' },
  };
  const project = {
    private: true,
    scripts: { render: `npx --yes hyperframes@0.10.73 render --fps ${fps}` },
  };
  await mkdir(join(values.output, 'compositions'), { recursive: true });
  await Promise.all([
    ...html.map(({ path, content }) => writeFile(join(values.output, path), content)),
    writeFile(join(values.output, 'soundtrack.wav'), soundtrack()),
    writeFile(
      join(values.output, 'soundtrack.vtt'),
      'WEBVTT\n\n00:00:00.000 --> 00:00:22.000\n[Música instrumental]\n',
    ),
    writeFile(join(values.output, 'hyperframes.json'), `${JSON.stringify(config, null, 2)}\n`),
    writeFile(join(values.output, 'package.json'), `${JSON.stringify(project, null, 2)}\n`),
  ]);
  console.log(`Proyecto HyperFrames generado: ${values.output}`);
}

main().catch((error) => {
  console.error(`No se pudo generar el video: ${error.message}`);
  process.exitCode = 1;
});
