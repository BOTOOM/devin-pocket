import { execFileSync } from 'node:child_process';
import { access, copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const palette = {
  background: '#0b1017',
  surface: '#131d28',
  foreground: '#f4f8fc',
  muted: '#adbfce',
  accent: '#aafb85',
};
const duration = 25;
const fps = 30;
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
    mode: visual,
    refs: changes.map(({ ref }) => ref.replaceAll('-', '&#45;')).join(' · '),
  };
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

  const effects = [
    [0.2, 'air'],
    [3.35, 'tap'],
    [3.55, 'air'],
    [5.05, 'tap'],
    [5.4, 'chime'],
    [7.05, 'tap'],
    [7.55, 'chime'],
    [12, 'air'],
    [15.3, 'tap'],
    [17.4, 'tap'],
    [19, 'air'],
  ];
  const chords = [
    [73.42, 146.83, 220, 293.66],
    [65.41, 130.81, 196, 261.63],
    [55, 110, 164.81, 220],
    [49, 98, 146.83, 196],
  ];
  const tau = Math.PI * 2;
  const sine = (cycles) => Math.sin(tau * cycles);
  let seed = 7391;
  let previous = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    const t = frame / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    const noise = white - previous;
    previous = white;
    const step = Math.floor(t / 0.25);
    const beat = t % 0.5;
    const eighth = t % 0.25;
    const chord = chords[Math.floor(step / 16) % chords.length];
    const pluck =
      sine(chord[(step * 3) % chord.length] * eighth) *
      Math.exp(-eighth * 16) *
      Math.min(1, eighth * 150);
    const kick = sine(46 * beat + 0.85 * (1 - Math.exp(-beat * 36))) * Math.exp(-beat * 18);
    const hat = noise * Math.exp(-eighth * 48) * Math.min(1, eighth * 230);
    const bass = sine(chord[0] * t) * (0.58 - 0.28 * sine(2 * t));
    const bed = 0.142 * kick + 0.08 * bass + 0.057 * pluck + 0.035 * hat;
    let fx = 0;
    for (const [start, kind] of effects) {
      const age = t - start;
      if (age < 0 || age >= 0.75) continue;
      if (kind === 'air') {
        fx +=
          (noise * 0.06 + sine(140 * age + 215 * age * age) * 0.082) *
          Math.sin((Math.PI * age) / 0.75) ** 2;
      } else if (kind === 'tap') {
        fx +=
          (sine(950 * age - 1300 * age * age) * 0.21 + noise * 0.095) *
          Math.exp(-age * 64) *
          Math.min(1, age * 450);
      } else {
        fx += sine(783.99 * age) * 0.13 * Math.exp(-age * 9) * Math.min(1, age * 145);
        const tail = age - 0.085;
        if (tail > 0)
          fx += sine(1174.66 * tail) * 0.1 * Math.exp(-tail * 7) * Math.min(1, tail * 145);
      }
    }
    const fade = Math.min(1, t * 12, (duration - t) * 2);
    pcm.writeInt16LE(Math.round((bed + fx) * fade * 32767), 44 + frame * 2);
  }
  return pcm;
}

async function generatePocket(spec, { format = 'landing', output, 'promo-root': root }) {
  if (spec.tag !== 'v0.25.0') {
    throw new Error('El anuncio de dictado está preparado únicamente para v0.25.0.');
  }
  if (format !== 'landing' && format !== 'vertical') {
    throw new Error('--format: elige landing o vertical.');
  }
  const checkout = root ? resolve(root) : fileURLToPath(new URL('../', import.meta.url));
  const cwd = join(checkout, 'promo', 'dictation');
  for (const entry of ['capture.mjs', 'build.mjs']) {
    try {
      await access(join(cwd, entry));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new Error(
        'No se encontró promo/dictation. Usa --promo-root con el checkout del PR #46.',
      );
    }
  }
  const { version } = JSON.parse(await readFile(join(checkout, 'package.json'), 'utf8'));
  if (`v${version}` !== spec.tag) {
    throw new Error(`La app del checkout de promo debe ser ${spec.tag}; se encontró v${version}.`);
  }
  for (const entry of ['capture.mjs', 'build.mjs']) {
    execFileSync(process.execPath, [entry], { cwd, stdio: 'inherit' });
  }
  await cp(join(cwd, 'dist', format), resolve(output), { recursive: true });
  console.log(`Proyecto HyperFrames generado: ${output}`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' },
      output: { type: 'string' },
      format: { type: 'string' },
      'promo-root': { type: 'string' },
    },
  });
  if (!values.input || !values.output) {
    throw new Error(
      'Uso: node release-video/generate.mjs --input <release.json> --output <directorio> [--promo-root <checkout>] [--format landing|vertical]',
    );
  }

  const spec = prepareRelease(JSON.parse(await readFile(values.input, 'utf8')));
  if (spec.mode === 'waveform') return generatePocket(spec, values);
  if (values.format !== undefined || values['promo-root'] !== undefined) {
    throw new Error('--promo-root y --format solo aplican al anuncio de Devin Pocket.');
  }
  const template = await readFile(new URL('index.html', import.meta.url), 'utf8');
  const visual = await readFile(new URL('compositions/opencode.html', import.meta.url), 'utf8');
  const slots = { ...spec, visual };
  const html = template.replace(
    /\/\*\s*\{\{(palette)\}\}\s*\*\/|\{\{(\w+)\}\}/g,
    (_, css, slot) => {
      const key = css ?? slot;
      if (!Object.hasOwn(slots, key)) throw new Error(`Campo de plantilla desconocido: ${key}`);
      return slots[key];
    },
  );
  const config = {
    $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
    paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' },
  };
  const project = {
    private: true,
    scripts: { render: `npx --yes hyperframes@0.10.73 render --fps ${fps}` },
  };
  await mkdir(join(values.output, 'assets'), { recursive: true });
  await Promise.all([
    writeFile(join(values.output, 'index.html'), html),
    copyFile(new URL('look.css', import.meta.url), join(values.output, 'look.css')),
    writeFile(join(values.output, 'soundtrack.wav'), soundtrack()),
    writeFile(
      join(values.output, 'soundtrack.vtt'),
      'WEBVTT\n\n00:00:00.000 --> 00:00:25.000\n[Música instrumental y sonidos de interfaz]\n',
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
