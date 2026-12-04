// Scene "ABYSS" — the hero homage to reference image 1: a glowing neon
// ASCII shark drifting over a dim dot-matrix ocean, mixed ramps with
// scattered coral accents, shimmer and pointer push.

import { polygonSDF, SHAPES } from '../core/sdf.js';
import { valueNoise } from '../core/fields.js';
import { pointerBoost, pointerPulse, mixRGB, hash, clamp01 } from '../core/util.js';
import { CHARSETS } from '../core/charsets.js';

const RAMP = CHARSETS.standard;
const CORAL = [255, 122, 89];
const DEEP = [30, 72, 168];
const MID = [86, 158, 255];
const BRIGHT = [205, 240, 255];
const DIMDOT = [26, 48, 92];
const DOT2 = [16, 30, 60];

export function abyssFrame(engine, g, t) {
  const { cols, rows, cellW, cellH } = engine;
  const pxW = cols * cellW;
  const pxH = rows * cellH;
  const drift = Math.sin(t * 0.5) * pxW * 0.018;
  const bob = Math.cos(t * 0.7) * pxH * 0.02;
  const rot = Math.sin(t * 0.4) * 0.05;
  // Fit the unit-square shark into ~78% of the panel width.
  const k = Math.min(pxW * 0.8, pxH * 1.1);
  const shapeW = k * 0.95;
  const shapeH = k * 0.7;
  const offX = pxW / 2 - shapeW / 2;
  const offY = pxH / 2 - shapeH / 2 + bob;
  const pts = shape('shark', offX + drift, offY, 1, rot, shapeW, shapeH);
  // Drifting school of small fish behind the hero.
  const fishes = [];
  for (let i = 0; i < 3; i++) {
    const fx = ((t * (0.04 + i * 0.02) + i * 0.4) % 1.25 - 0.2) * pxW;
    const fy = pxH * (0.12 + i * 0.24) + Math.sin(t + i * 2) * pxH * 0.02;
    fishes.push(shape('fish', fx, fy, 1, 0, pxW * 0.1, pxH * 0.05));
  }
  const groups = [pts, ...fishes];
  const lightX = pts[0] + shapeW * 0.1;
  const lightY = pts[1] + shapeH * 0.12;
  const lightR = shapeW * 0.85;
  const pulse = pointerPulse(engine, t);

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx;
      const px = (cx + 0.5) * cellW;
      const py = (cy + 0.5) * cellH;
      // Hold-to-pulse: an expanding shockwave ring through the water.
      let pb = 0;
      if (pulse) {
        const pd = Math.hypot(cx + 0.5 - pulse.x, cy + 0.5 - pulse.y);
        pb = Math.exp(-((pd - pulse.r) * (pd - pulse.r)) / 14) * pulse.fade;
        pb *= pulse.strong ? 1.15 : 0.8;
      }
      // Dot-matrix ocean floor: dim, breathing background glyphs.
      const n = valueNoise(cx * 0.12, cy * 0.12 + t * 0.35);
      const dim = mixRGB(DOT2, DIMDOT, n);
      const boost = pointerBoost(engine, cx, cy, 9);
      g.color[i] = engine.packColor(
        dim[0] + boost * 60 + pb * 120,
        dim[1] + boost * 80 + pb * 140,
        dim[2] + boost * 90 + pb * 150,
      );
      g.char[i] = engine.atlas.index.get(n > 0.62 ? ':' : '·') ?? 0;
      g.glow[i] = Math.max(boost > 0.25 ? boost * 0.35 : 0, pb * 0.5);

      // Silhouette sampling: closest SDF across the hero + school.
      let d = Infinity;
      for (const pset of groups) {
        const sd = polygonSDF(px, py, pset);
        if (sd < d) d = sd;
      }
      if (d < 0) {
        const edge = clamp01(1 + d / (cellW * 1.5));
        const light = clamp01(1.2 - Math.hypot(px - lightX, py - lightY) / lightR);
        let b = clamp01(
          0.12 + light * light * 0.85 + edge * 0.2 +
          valueNoise(cx * 0.5, cy * 0.5 + t) * 0.16,
        );
        b = clamp01(b + boost * 0.5 + pb * 0.55);
        const h = hash(cx, cy);
        const shimmer = h < 0.045 ? valueNoise(cx * 2.1, cy * 2.1 - t * 3) : 0.5;
        const bi = Math.min(RAMP.length - 1, Math.floor(b * (RAMP.length - shimmer * 1.2)));
        const ch = RAMP[Math.max(0, bi)];
        let color;
        if (b > 0.62) color = mixRGB(MID, BRIGHT, (b - 0.62) / 0.38);
        else color = mixRGB(DEEP, MID, b / 0.62);
        if (h > 0.965 && b > 0.4) color = CORAL; // scattered coral glyphs
        g.color[i] = engine.packColor(color[0], color[1], color[2]);
        g.char[i] = engine.atlas.index.get(ch);
        g.glow[i] = b * b * 0.9 + boost * 0.4;
      }
    }
  }
}

// shape(): absolute-pixel polygon = source points mapped through a rect.
function shape(name, dx, dy, _s, rot, w, h) {
  const pts = shapeSource(name);
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const out = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i] * w;
    const y = pts[i + 1] * h;
    out[i] = x * cos - y * sin + dx;
    out[i + 1] = x * sin + y * cos + dy;
  }
  return out;
}

function shapeSource(name) {
  return SHAPES.find((s) => s.name === name)?.points ?? SHAPES[0].points;
}
