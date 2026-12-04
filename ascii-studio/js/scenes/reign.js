// Scene "REIGN" — homage to reference image 2: a hammerhead silhouette in a
// deep-sea gradient, lit by ASCII particles along its edge, drifting bubbles
// and god-ray glow. Caption typography lives in the HTML overlay.

import { shape, polygonSDF } from '../core/sdf.js';
import { valueNoise } from '../core/fields.js';
import { pointerBoost, mixRGB, hash, clamp01 } from '../core/util.js';

const SEA_TOP = [24, 74, 132];
const SEA_MID = [10, 38, 84];
const SEA_DEEP = [4, 14, 34];
const SILHOUETTE = [6, 10, 20];
const PARTICLE = [235, 245, 255];
const BUBBLE = [150, 200, 240];

export function reignFrame(engine, g, t) {
  const { cols, rows, cellW, cellH } = engine;
  const pxW = cols * cellW;
  const pxH = rows * cellH;
  const sway = Math.sin(t * 0.6) * pxW * 0.012;
  const rise = Math.sin(t * 0.45) * pxH * 0.03;
  const rot = Math.sin(t * 0.33) * 0.06;
  const k = Math.min(pxW * 0.66, pxH * 1.25);
  const w = k * 0.85;
  const h = k * 1.0;
  const offX = pxW * 0.5 - w / 2 + sway;
  const offY = pxH * 0.47 - h / 2 + rise;
  const pts = mapPoly('hammerhead', offX, offY, w, h, rot);

  // Rising bubbles (point sprites written straight into cells).
  const bubbles = [];
  for (let b = 0; b < 26; b++) {
    const speed = 0.045 + (b % 7) * 0.012;
    const bx = pxW * ((b * 0.618) % 1);
    const by = pxH * (1.1 - ((t * speed + (b % 5) * 0.19) % 1.2));
    bubbles.push([bx + Math.sin(t * 2 + b) * cellW, by]);
  }

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx;
      const px = (cx + 0.5) * cellW;
      const py = (cy + 0.5) * cellH;
      // Water gradient + faint god rays from the top. Every water cell
      // carries a dim dot so the gradient reads as glyphs, not CSS.
      const depth = py / pxH;
      let base = mixRGB(SEA_TOP, SEA_MID, Math.min(1, depth * 1.7));
      base = mixRGB(base, SEA_DEEP, Math.max(0, depth * 1.35 - 0.55));
      const ray = Math.sin((cx / cols) * 7.1 + Math.sin(t * 0.4) * 1.3) * depth;
      const rayGlow = ray > 0.72 ? (ray - 0.72) * 220 : 0;
      const noise = valueNoise(cx * 0.2, cy * 0.2 + t * 0.5);
      const boost = pointerBoost(engine, cx, cy, 8);
      const dotShade = 0.34 + noise * 0.3 + (ray > 0.72 ? 0.5 : 0);
      g.color[i] = engine.packColor(
        (base[0] + rayGlow * 0.9) * dotShade + boost * 50,
        (base[1] + rayGlow) * dotShade + boost * 70,
        (base[2] + rayGlow * 1.4) * dotShade + boost * 80,
      );
      g.char[i] = engine.atlas.index.get(noise > 0.72 ? '∙' : '·') ?? 0;
      g.glow[i] = boost > 0.3 ? boost * 0.3 : ray > 0.82 ? 0.08 : 0;

      const d = polygonSDF(px, py, pts);
      if (d < 0) {
        // Body: near-black silhouette; sparse dim scales inside.
        const hsh = hash(cx + 13, cy);
        if (hsh > 0.94 && d < -cellW * 2.5) {
          g.color[i] = engine.packColor(70, 96, 128);
          g.char[i] = engine.atlas.index.get('∙');
        } else {
          g.color[i] = engine.packColor(SILHOUETTE[0], SILHOUETTE[1], SILHOUETTE[2]);
          g.char[i] = 0;
        }
        continue;
      }
      // Edge particles: white glowing dots hugging the outline.
      const edgeW = cellW * 1.35;
      if (d < edgeW) {
        const hsh = hash(cx * 3, cy * 7);
        const twinkle = 0.55 + 0.45 * Math.sin(t * 3 + hsh * 19);
        const density = 0.34 + 0.3 * (1 - d / edgeW);
        if (hsh < density * twinkle) {
          const inner = clamp01(1 - d / edgeW);
          const ch = hsh < density * 0.4 ? '▪' : inner > 0.7 ? '•' : '∙';
          const col = mixRGB([120, 180, 235], PARTICLE, inner);
          g.color[i] = engine.packColor(col[0], col[1], col[2]);
          g.char[i] = engine.atlas.index.get(ch);
          g.glow[i] = (0.5 + inner * 0.5) * twinkle;
        }
      }
    }
  }

  // Bubbles on top.
  for (const [bx, by] of bubbles) {
    const cx = Math.floor(bx / cellW);
    const cy = Math.floor(by / cellH);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
    const i = cy * cols + cx;
    const ch = hash(cx, cy) > 0.5 ? '°' : '˚';
    g.color[i] = engine.packColor(BUBBLE[0], BUBBLE[1], BUBBLE[2]);
    g.char[i] = engine.atlas.index.get(ch);
    g.glow[i] = 0.35;
  }
}

function mapPoly(name, dx, dy, w, h, rot) {
  const src = SOURCE(name);
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const out = new Array(src.length);
  for (let i = 0; i < src.length; i += 2) {
    const x = (src[i] - 0.5) * w;
    const y = (src[i + 1] - 0.5) * h;
    out[i] = x * cos - y * sin + dx + w / 2;
    out[i + 1] = x * sin + y * cos + dy + h / 2;
  }
  return out;
}

import { SHAPES } from '../core/sdf.js';
function SOURCE(name) {
  return SHAPES.find((s) => s.name === name)?.points ?? SHAPES[0].points;
}
