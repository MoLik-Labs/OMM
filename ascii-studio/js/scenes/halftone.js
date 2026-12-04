// Scene "HALFTONE" — homage to reference images 3 and 4. Left panel: animated
// fBm clouds rendered as Bayer-ordered halftone dots (dark field, white
// dots). Right panel: a suspension bridge in fog, error-diffused (Atkinson)
// into black-on-paper dots. The two halves swap with the swap button.

import { FIELDS, fbm } from '../core/fields.js';
import { luminanceField, tone } from '../core/luminance.js';
import { dither } from '../core/dither.js';
import { pointerBoost, hash, clamp01 } from '../core/util.js';

const state = { swapped: false, density: 1 };

export function halftoneControls() {
  return state;
}

export function halftoneFrame(engine, g, t) {
  const { cols, rows, cellW, cellH } = engine;
  const split = Math.floor(cols * 0.52);
  const clouds = drawClouds(engine, 0, split, rows, t);
  const bridge = drawBridge(engine, split, cols - split, rows, t);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx;
      const boost = pointerBoost(engine, cx, cy, 8);
      const pick = (cx < split) !== state.swapped
        ? clouds[cy * split + cx]
        : bridge[cy * (cols - split) + (cx - split)];
      if (pick === undefined) continue;
      g.char[i] = pick.char;
      g.color[i] = pick.color;
      g.glow[i] = pick.glow + boost * 0.35;
      if (boost > 0.3 && pick.char === 0) {
        g.char[i] = engine.atlas.index.get('·');
        g.color[i] = engine.packColor(90, 110, 140);
      }
    }
  }
}

// ---- left: ordered Bayer dots over animated fBm clouds -----------------
function drawClouds(engine, c0, width, rows, t) {
  const out = new Array(width * rows);
  const rampDots = ['·', '•', '●'];
  const field = FIELDS.clouds;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < width; cx++) {
      const nx = cx / width;
      const ny = cy / rows;
      let b = field(nx, ny, t * 0.7) * state.density;
      b = clamp01((b - 0.28) * 1.7);
      const quant = b > 0.66 ? 2 : b > 0.36 ? 1 : 0;
      const i = cy * width + cx;
      const on = b > 0.16;
      out[i] = {
        char: on ? engine.atlas.index.get(rampDots[quant]) : 0,
        color: engine.packColor(150 + quant * 35, 185 + quant * 25, 230 + quant * 10),
        glow: quant === 2 ? 0.3 : 0,
      };
      // dim grid dots keep the panel readable against the page
      if (!on) {
        out[i].char = engine.atlas.index.get(hash(cx, cy) > 0.82 ? '·' : ' ');
        out[i].color = engine.packColor(20, 34, 62);
      }
    }
  }
  return out;
}

// ---- right: bridge-in-fog rendered offscreen, Atkinson-diffused ---------
let bridgeCache = null;
function bridgeSource() {
  if (bridgeCache) return bridgeCache;
  const w = 220;
  const h = 150;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  // fog gradient sky
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#f4f4f2');
  sky.addColorStop(0.62, '#dcdee0');
  sky.addColorStop(1, '#c9ccd2');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // far bridge hint
  ctx.strokeStyle = 'rgba(90,95,105,0.5)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.66);
  ctx.lineTo(w, h * 0.66);
  ctx.stroke();
  // towers
  ctx.fillStyle = '#2a2d33';
  for (const tx of [w * 0.3, w * 0.72]) {
    ctx.beginPath();
    ctx.moveTo(tx - 5, h * 0.66);
    ctx.lineTo(tx - 3, h * 0.18);
    ctx.lineTo(tx + 3, h * 0.18);
    ctx.lineTo(tx + 5, h * 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(tx - 8, h * 0.18, 16, 3);
    ctx.fillRect(tx - 7, h * 0.32, 14, 2);
  }
  // catenary cables
  ctx.strokeStyle = '#33363c';
  ctx.lineWidth = 1.1;
  for (const [x0, x1] of [[w * 0.3, w * 0.72], [0, w * 0.3], [w * 0.72, w]]) {
    const yTop = h * 0.19;
    const yDeck = h * 0.65;
    ctx.beginPath();
    for (let s = 0; s <= 24; s++) {
      const u = s / 24;
      const x = x0 + (x1 - x0) * u;
      const y = yTop + (yDeck - yTop) * Math.sin(u * Math.PI) * 0.62 + u * (yDeck - yTop) * 0.12;
      s === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // vertical suspenders
  ctx.lineWidth = 0.6;
  for (let x = 6; x < w; x += 7) {
    const yTop = h * 0.19;
    const yDeck = h * 0.65;
    const near = Math.min(Math.abs(x - w * 0.3), Math.abs(x - w * 0.72));
    const mid = 1 - near / (w * 0.22);
    if (mid > 0) {
      const sag = Math.sin(clamp01(((x - Math.min(w * 0.3, w * 0.72)) / (w * 0.42))) * Math.PI);
      const y = yTop + (yDeck - yTop) * Math.min(1, sag * 0.62 + 0.12);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, yDeck);
      ctx.stroke();
    }
  }
  // water + boat speck
  ctx.fillStyle = '#b7bcc6';
  ctx.fillRect(0, h * 0.78, w, h * 0.22);
  ctx.fillStyle = '#3a3f4a';
  ctx.fillRect(w * 0.42, h * 0.86, w * 0.05, 2);
  bridgeCache = ctx.getImageData(0, 0, w, h);
  return bridgeCache;
}

function drawBridge(engine, c0, width, rows, t) {
  const src = bridgeSource();
  const lum = luminanceField(src);
  // Drifting fog bands multiply into the source before diffusion.
  const w = src.width;
  const h = src.height;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fog = fbm(x * 0.05 + t * 0.55, y * 0.09, 3);
      lum[y * w + x] = tone(lum[y * w + x], 1.18, (fog - 0.5) * 0.16);
    }
  }
  const diff = dither(lum, w, h, 'atkinson', 0.9);
  const out = new Array(width * rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < width; cx++) {
      const sx = Math.floor((cx / width) * w);
      const sy = Math.floor((cy / rows) * h);
      const ink = 1 - diff[sy * w + sx]; // 0 = fog, 1 = dark ink
      const i = cy * width + cx;
      let char = ' ';
      let color = [18, 30, 56];
      if (ink > 0.72) {
        char = '●';
        color = [208, 214, 224];
      } else if (ink > 0.5) {
        char = '•';
        color = [168, 180, 200];
      } else if (ink > 0.32) {
        char = '∙';
        color = [120, 138, 168];
      } else if (ink > 0.22 || hash(cx, cy) > 0.9) {
        char = '·';
        color = [64, 84, 120];
      }
      out[i] = {
        char: engine.atlas.index.get(char),
        color: engine.packColor(color[0], color[1], color[2]),
        glow: ink > 0.72 ? 0.22 : 0,
      };
    }
  }
  return out;
}
