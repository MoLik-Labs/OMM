// Generates the README preview by running the studio's own pipeline in
// Node: polygon-SDF shark → BT-style shading → dark→bright ramp. This file
// is the proof that the core (charset/SDF) modules are renderer-agnostic.
//   node scripts/make-readme-preview.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { polygonSDF, SHAPES } from '../js/core/sdf.js';
import { rampChar, CHARSETS } from '../js/core/charsets.js';
import { textBitmap } from '../js/data/font5x7.js';

const shark = SHAPES.find((s) => s.name === 'shark').points;
const ramp = CHARSETS.standard;
const W = 72;
const H = 26;

let hero = '';
for (let y = 0; y < H; y++) {
  let line = '';
  for (let x = 0; x < W; x++) {
    const px = ((x + 0.5) / W) * 0.95;
    const py = ((y + 0.5) / H) * 0.72 + 0.12;
    const d = polygonSDF(px, py, shark);
    if (d < 0) {
      const edge = Math.max(0, Math.min(1, 1 + d / 0.035));
      const light = Math.max(
        0,
        Math.min(1, 1.2 - Math.hypot(px - 0.06, py - 0.28) / 0.85),
      );
      const b = Math.max(0, Math.min(1, 0.12 + light * light * 0.85 + edge * 0.2));
      line += rampChar(b, ramp);
    } else if ((x * 7 + y * 13) % 29 === 0) {
      line += '·'; // the dot-matrix ocean
    } else {
      line += ' ';
    }
  }
  hero += line.replace(/\s+$/, '') + '\n';
}

const banner = textBitmap('ASCII STUDIO')
  .map((r) => r.map((v) => (v ? '█' : ' ')).join('').replace(/\s+$/, ''))
  .join('\n');

const preview = [
  '```text',
  '            ·  ·        ·          ·      ·    ·         ·',
  '          ·      THE ABYSS RENDERS IN TEXT ·        ·   ·',
  '    ·         ·        ·          ·          ·        ·',
  '',
  hero,
  '',
  banner,
  '',
  '  ◇ abyss   ◈ reign   ◉ halftone   ≡ image→ascii   ☺ pfp   ▤ banner   ✦ shader',
  '```',
].join('\n');

const readme = new URL('../README.md', import.meta.url).pathname;
const src = readFileSync(readme, 'utf8');
const START = '<!-- preview:start -->';
const END = '<!-- preview:end -->';
const a = src.indexOf(START);
const b = src.indexOf(END);
if (a < 0 || b < 0) throw new Error('preview markers missing in README');
writeFileSync(readme, src.slice(0, a + START.length) + '\n' + preview + '\n' + src.slice(b));
console.log('README preview regenerated');
