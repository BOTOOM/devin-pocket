const v = document.getElementById('root').classList.contains('vertical');
const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
window.__timelines = window.__timelines || {};
window.__timelines.pocket = tl;

function write(selector, start) {
  tl.fromTo(
    selector,
    { strokeDasharray: '1', strokeDashoffset: 1 },
    { strokeDashoffset: 0, duration: 0.43, ease: 'power1.inOut' },
    start,
  );
}
function line(selector, start, stagger = 0.087) {
  tl.fromTo(
    selector,
    { y: 63, rotation: 2, opacity: 0 },
    { y: 0, rotation: 0, opacity: 1, stagger, duration: 0.415 },
    start,
  );
}
function leave(selector, start) {
  tl.to(selector, { x: -98, opacity: 0, ease: 'power2.in', duration: 0.23 }, start);
}
function tap(selector, time) {
  tl.fromTo(
    selector,
    { opacity: 0, scale: 1.7 },
    { scale: 0.85, opacity: 1, duration: 0.16, ease: 'power2.in' },
    time - 0.16,
  ).to(selector, { scale: 1.85, opacity: 0, duration: 0.35 }, time);
}
tl.fromTo('#light', { x: -93 }, { x: 160, duration: 20, ease: 'none' }, 0);
tl.fromTo(
  '#latte',
  { rotation: -48, scale: v ? 1.39 : 1.58, x: v ? 0 : -140, y: -84 },
  { scale: 1, rotation: 5, x: 0, y: 0, duration: 0.82 },
  0,
).to('#latte', { rotation: 12, duration: 1.6, ease: 'sine.inOut' }, 0.82);
for (const [bill, start, angle] of [
  ['#bill1', 0.29, -12],
  ['#bill2', 0.83, 9],
]) {
  tl.fromTo(
    bill,
    { scale: 1.6, y: 485, rotation: angle * 3, opacity: 0 },
    { opacity: 1, scale: 1, y: 0, rotation: angle, duration: 0.43, ease: 'back.out(1.14)' },
    start,
  ).to(bill, { y: -25, rotation: angle * 1.18, duration: 1.4, ease: 'sine.inOut' }, start + 0.43);
}
tl.fromTo('#hook>div:first-child', { scale: 0.89, x: -46 }, { x: 0, scale: 1, duration: 0.55 }, 0);
line('#hook .blue', 0.75);
write('.underline path', 1.18);
if (!v) line('#identity', 0.09);
leave('#hook,#identity', 2.57);
tl.to(
  '.paper',
  { y: 1800, x: 520, stagger: 0.065, rotation: 34, duration: 0.53, ease: 'power3.in' },
  2.43,
).to(
  '#latte',
  {
    x: v ? 430 : 97,
    y: v ? 1390 : 794,
    scale: 0.84,
    rotation: 70,
    duration: 0.86,
    ease: 'power3.inOut',
  },
  2.42,
);

function pose(x, bottom, scale, rotation = 0) {
  return { x: x - 207, y: bottom - 881, scale, rotation };
}
const middle = v ? 494 : 1344;
const bottom = v ? 724 : 753;
const rest = pose(middle, bottom, v ? 2.28 : 2.43);
tl.fromTo(
  '#phone',
  pose(v ? -700 : 2910, bottom - 240, 2, -22),
  { ...rest, duration: 0.87, ease: 'power4.out' },
  2.64,
)
  .to(
    '#phone',
    { ...pose(middle, bottom + 8, v ? 2.35 : 2.48, -1), duration: 1.36, ease: 'sine.inOut' },
    3.51,
  )
  .to(
    '#phone',
    { ...pose(v ? 805 : 1645, bottom + 16, 3.99), duration: 0.56, ease: 'power3.inOut' },
    4.87,
  )
  .to('#phone', { ...rest, duration: 0.62, ease: 'power3.inOut' }, 5.52);
line('#ask>div', 2.97);
line('#strip', 3.04);
write('#arrow path', 3.62);
leave('#arrow', 4.65);
leave('#ask', 5.18);
tap('#mic', 5.5);
tl.set('#listen', { opacity: 1 }, 5.5);
const frames = document.querySelectorAll('#level img');
tl.set('#level', { opacity: 1 }, 5.5);
frames.forEach((frame, i) => {
  const at = 5.5 + i / 15;
  if (i) tl.set(frames[i - 1], { opacity: 0 }, at);
  tl.set(frame, { opacity: 1 }, at);
});
tl.set('#level', { opacity: 0 }, 9.5);
tl.fromTo(
  '#signal',
  { scaleX: 0.05, opacity: 0, transformOrigin: 'left center' },
  { scaleX: 1, opacity: 1, duration: 0.46 },
  5.53,
);
document.querySelectorAll('#signal rect').forEach((bar, i) => {
  const scale = 0.1 + 0.88 * Math.sin(i * 0.21) ** 2;
  tl.fromTo(
    bar,
    { scaleY: 0.065, transformOrigin: 'center center' },
    {
      scaleY: scale,
      duration: 0.105 + 0.036 * (i % 5),
      repeat: 35,
      yoyo: true,
      ease: 'sine.inOut',
    },
    5.53 + i * 0.009,
  );
});
document.querySelectorAll('#voice span').forEach((word, i) => {
  const at = [5.83, 6.25, 6.68, 7.12, 7.32, 7.73, 8.21, 8.56][i];
  tl.fromTo(word, { opacity: 0, y: 29 }, { opacity: 1, y: 0, duration: 0.225 }, at);
});
tl.to(
  '#phone',
  { ...pose(middle, bottom + 25, v ? 2.4 : 2.51, 1), duration: 2.93, ease: 'sine.inOut' },
  6.14,
).to('#phone', { ...rest, duration: 0.52, ease: 'power2.inOut' }, 9.07);
tap('#stop', 9.5);
leave('#voice', 9.23);
tl.set('#draft', { opacity: 1 }, 9.5);
line('#review>div', 9.5);
leave('#review', 11.65);
line('#edit>div', 11.93);
tl.to(
  '#phone',
  { ...pose(middle, bottom + 32, v ? 2.42 : 2.6, -1), duration: 2.51, ease: 'sine.inOut' },
  9.59,
).to('#phone', { ...rest, duration: 1.36, ease: 'sine.inOut' }, 12.1);
[12.06, 12.46, 12.86, 13.23].forEach((at, i) => {
  tl.set(`#edit${i}`, { opacity: 1 }, at);
});
tl.set('#mark', { opacity: 1 }, 13.25);
write('#mark path', 13.26);
leave('#edit', 13.69);
line('#ready>div', 13.95);
tl.to('#mark', { opacity: 0, duration: 0.18 }, 14.12);
tap('#send', 14.75);
tl.set('#sent', { opacity: 1 }, 14.83);
tl.to(
  '#phone',
  {
    ...pose(middle, (v ? 756 : 181) + 881 * (v ? 2.24 : 2.44), v ? 2.24 : 2.44),
    duration: 0.68,
    ease: 'power4.inOut',
  },
  14.75,
).to('#phone', { y: '-=28', duration: 1.23, ease: 'sine.inOut' }, 15.43);
if (v) {
  tl.to('#ready', { y: -560, opacity: 0, ease: 'power3.inOut', duration: 0.23 }, 14.73);
  tl.to('#ready', { opacity: 1, duration: 0.19 }, 15.28);
  tl.to('#strip', { opacity: 0, duration: 0.17 }, 14.7);
} else leave('#strip', 16.54);
leave('#ready', 16.56);
tl.to(
  '#phone',
  {
    ...pose(v ? 662 : 1194, (v ? 936 : 201) + 881 * 2, 2, v ? -6 : 7),
    duration: 0.79,
    ease: 'power3.inOut',
  },
  16.58,
);
tl.to(
  '#latte',
  {
    x: v ? 635 : -412,
    y: v ? 1230 : 704,
    scale: v ? 0.93 : 0.75,
    rotation: 110,
    duration: 0.9,
    ease: 'power3.inOut',
  },
  16.55,
);
tl.fromTo(
  '#seal',
  { scale: 0.1, rotation: -22, opacity: 0 },
  { scale: 1, rotation: 0, opacity: 1, duration: 0.56, ease: 'back.out(1.35)' },
  16.83,
);
line('#outro>div', 17, 0.14);
tl.to('#latte', { rotation: 119, duration: 2.15, ease: 'sine.inOut' }, 17.45);
tl.to('#phone', { y: '-=34', duration: 2.19, ease: 'sine.inOut' }, 17.37);
