import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const rate = 48000,
  duration = 20,
  tau = 2 * Math.PI;
const music = new Float32Array(duration * rate * 2),
  fx = new Float32Array(music.length);
let seed = 27;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
}
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
function sound(track, start, length, gain, pan, fn) {
  const offset = Math.round(start * rate);
  for (let i = 0; i < length * rate && i + offset < rate * duration; i++) {
    const t = i / rate;
    const v = fn(t, t / length) * gain * Math.min(1, i / 48, (length - t) * 110);
    track[(i + offset) * 2] += v * Math.sqrt(1 - pan);
    track[(i + offset) * 2 + 1] += v * Math.sqrt(1 + pan);
  }
}
function pluck(track, start, n, gain, length, pan = 0) {
  const f = tau * hz(n);
  sound(track, start, length, gain, pan, (t, p) => {
    const w = t * f;
    return (
      Math.exp(-4 * p) *
      (Math.sin(w + 1.6 * Math.exp(-t * 23) * Math.sin(w * 2)) +
        0.21 * Math.sin(w * 2.006) +
        0.11 * Math.sin(w * 3.994))
    );
  });
}
function noise(track, time, len, volume, pan, envelope, cutoff = 0.2) {
  let low = 0;
  sound(track, time, len, volume, pan, (t, p) => {
    const n = random();
    low += cutoff * (n - low);
    return low * envelope(t, p);
  });
}
const decay = (_t, p) => Math.exp(-6 * p);
const chords = [
  [55, 59, 62, 66, 69],
  [54, 57, 61, 64, 69],
  [52, 55, 59, 62, 66],
  [52, 57, 61, 66, 71],
];
const bass = [31, 35, 28, 33];
for (let bar = 0; bar < 10; bar++) {
  const start = bar * 2;
  const chord = chords[bar % 4],
    root = bass[bar % 4];
  const pause = bar === 3 || bar === 4;
  for (const beat of bar === 9 ? [0] : [0, 0.765, 1.385]) {
    chord.forEach((n, i) => {
      pluck(
        music,
        start + beat + i * 0.007,
        n,
        (beat === 0 ? 0.075 : 0.042) * (pause ? 0.48 : 1),
        beat === 0 ? 1.48 : 0.55,
        (i - 2) * 0.23,
      );
    });
  }
  for (const [beat, offset] of bar === 9
    ? [[0, 0]]
    : [
        [0, 0],
        [0.635, 12],
        [0.88, 7],
        [1.25, 0],
        [1.76, 12],
      ]) {
    if (pause && beat > 0.5) continue;
    const freq = hz(root + offset);
    sound(music, start + beat, 0.44, 0.24, 0, (t, p) => {
      const w = tau * freq * t + 0.29 * (1 - Math.exp(-60 * t));
      return (Math.sin(w) + 0.32 * Math.sin(w * 2) + 0.14 * Math.sin(w * 3)) * Math.exp(-3.6 * p);
    });
  }
  if (pause || bar === 9) continue;
  for (const beat of [0, 0.878, 1.255]) {
    sound(
      music,
      start + beat,
      0.36,
      0.46,
      0,
      (t) => Math.sin(tau * (50 * t + 2.6 * (1 - Math.exp(-47 * t)))) * Math.exp(-12 * t),
    );
    noise(music, start + beat, 0.027, 0.25, 0, decay, 0.7);
  }
  for (const beat of [0.5, 1.5]) {
    for (let j = 0; j < 3; j++)
      noise(
        music,
        start + beat + 0.012 * j,
        j === 2 ? 0.21 : 0.032,
        0.22,
        j * 0.18 - 0.22,
        decay,
        0.4,
      );
    sound(music, start + beat, 0.13, 0.13, 0, (t) => Math.sin(tau * 189 * t) * Math.exp(-35 * t));
  }
  for (let i = 0; i < 16; i++) {
    if (i % 4 === 1) continue;
    let prev = 0;
    sound(
      music,
      start + i * 0.125 + (i % 2 ? 0.014 : 0),
      i % 4 === 2 ? 0.113 : 0.057,
      i % 4 === 2 ? 0.061 : 0.028,
      i % 2 ? 0.42 : -0.26,
      (t, p) => {
        const n = random(),
          out = (n - prev) * decay(t, p);
        prev = n;
        return out;
      },
    );
  }
}
for (const [t, n] of [
  [2, 78],
  [2.25, 81],
  [2.4, 78],
  [2.75, 76],
  [4.25, 71],
  [4.5, 69],
  [9.5, 76],
  [9.75, 78],
  [10, 79],
  [11, 74],
  [11.25, 71],
  [12, 76],
  [13.25, 78],
  [13.5, 81],
  [15.75, 73],
  [16, 74],
  [16.25, 78],
  [16.88, 81],
  [17.5, 78],
  [17.75, 76],
  [18, 73],
]) {
  pluck(music, t, n, 0.086, 0.68, 0.15);
  pluck(music, t + 0.375, n, 0.025, 0.85, -0.4);
}
// Paper feed, tear, and two payment chimes.
for (const t of [0.29, 0.83]) {
  noise(
    fx,
    t,
    0.32,
    0.37,
    -0.15,
    (s, u) => (0.35 + 0.65 * Math.sin(207 * s) ** 2) * Math.sin(Math.PI * u),
    0.35,
  );
  sound(
    fx,
    t,
    0.21,
    0.095,
    -0.1,
    (s, p) => Math.sin(1690 * s + 4 * Math.sin(s * 155)) * Math.sin(p * Math.PI),
  );
  pluck(fx, t + 0.18, 88, 0.15, 0.61, -0.2);
  pluck(fx, t + 0.27, 95, 0.087, 0.44, 0.22);
}
for (const t of [2.53, 5.06, 9.24, 11.57, 14.52, 16.56, 19.59]) {
  noise(fx, t, 0.39, 0.45, 0.04, (_s, u) => Math.sin(Math.PI * u) ** 4, 0.085);
}
for (const [t, n] of [
  [5.5, 71],
  [5.59, 76],
  [9.5, 76],
  [9.6, 71],
  [14.75, 78],
  [14.86, 83],
  [17, 78],
  [17.18, 81],
  [17.33, 86],
]) {
  pluck(fx, t, n, 0.148, 0.5);
  noise(fx, t, 0.057, 0.135, 0, decay, 0.47);
}
for (const t of [12.06, 12.32, 12.46, 12.66, 12.86, 13.02, 13.23, 13.39]) {
  noise(fx, t, 0.052, 0.21, random() * 0.38, decay, 0.65);
  sound(fx, t, 0.061, 0.085, 0, (s, p) => Math.sin(s * 5000) * decay(s, p));
}
for (let i = 0; i < 16; i++) {
  const t = 5.89 + i * 0.199;
  const n = [69, 71, 74, 78, 76, 74, 71, 69][i % 8];
  pluck(fx, t, n, 0.051, 0.24, Math.sin(i) * 0.5);
}
mkdirSync('dist', { recursive: true });
for (const [name, track] of Object.entries({ music, fx })) {
  for (let i = 0; i < track.length; i++) {
    const t = i / (2 * rate);
    track[i] *= Math.min(1, t * 100, (duration - t) * 4);
  }
  const file = `dist/${name}.wav`;
  writeFileSync(
    file,
    execFileSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-f',
        'f32le',
        '-ar',
        String(rate),
        '-ac',
        '2',
        '-i',
        'pipe:0',
        '-f',
        'wav',
        '-c:a',
        'pcm_s16le',
        'pipe:1',
      ],
      { input: track, maxBuffer: 8e6 },
    ),
  );
}
