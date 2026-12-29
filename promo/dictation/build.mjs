import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import './score.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');
const gsap = 'dist/gsap.min.js';
if (!fs.existsSync(gsap))
  execFileSync('curl', [
    '-fsSL',
    'https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js',
    '-o',
    gsap,
  ]);
if (
  createHash('sha256').update(fs.readFileSync(gsap)).digest('hex') !==
  'c174bfce53a729418d57a8ad8625e7247c793a22fef8e2851e3cfa3de9cd8280'
)
  throw new Error('Unexpected GSAP build');
const states = ['idle', 'listen', 'draft', 'edit0', 'edit1', 'edit2', 'edit3', 'sent'];
const wave = Array.from({ length: 60 }, (_, i) => `wave${i}`);
const screens = states.map((id) => `<img id="${id}" src="assets/${id}.png" alt="">`).join('');
const bars = Array.from(
  { length: 42 },
  (_, i) => `<rect x="${i * 14}" y="0" width="9" height="110" rx="5"/>`,
).join('');
function receipt(num) {
  return `<div class="paper" id="bill${num}"><div class="slip">
    <div class="shop"><svg viewBox="0 0 70 50" width="60" height="44"><path d="M4 2h48v18c0 30-48 30-48 0zm48 4v6q16 8 0 12v6Q82 18 52 6M0 44h58v5H0Z"/></svg> CAFÉ</div>
    <div class="item">1 × LATTE</div><div class="price">$8.500</div>
    <div class="code"></div>
 </div></div>`;
}
const markup = read('stage.html')
  .replace('<!--bills-->', receipt(1) + receipt(2))
  .replace('<!--screens-->', screens)
  .replace('<!--bars-->', bars)
  .replace('<!--levels-->', wave.map((id) => `<img src="assets/${id}.png" alt="">`).join(''))
  .replace('/*styles*/', read('stage.css'))
  .replace('/*camera*/', read('camera.js'));
for (const [name, w, h] of [
  ['vertical', 1080, 1920],
  ['landing', 1920, 1080],
]) {
  const dir = `dist/${name}`;
  const dest = `${dir}/assets/`;
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync('art', dest, { recursive: true });
  for (const file of [
    gsap,
    'dist/music.wav',
    'dist/fx.wav',
    'dist/capture/icon.svg',
    ...[...states, ...wave].map((id) => `dist/capture/${id}.png`),
  ]) {
    fs.copyFileSync(file, dest + file.split('/').pop());
  }
  fs.writeFileSync(
    `${dir}/hyperframes.json`,
    JSON.stringify({
      authoringSkill: 'motion-graphics',
      paths: { assets: 'assets', blocks: 'compositions', components: 'compositions/components' },
    }),
  );
  fs.writeFileSync(
    `${dir}/index.html`,
    markup.replaceAll('WIDTH', w).replaceAll('HEIGHT', h).replaceAll('FORMAT', name),
  );
}
