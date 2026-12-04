// Shared pipeline for image-based tools: sample an ImageData-like source
// into a cell grid (BT.709 luminance, tone, optional dithering), colorize
// per palette, and export text/SVG/PNG. Techniques follow the two converter
// skills this studio credits (neethanwu/ascii-art, ascii-image-converter):
// dark→bright ramps, error diffusion and ordered dithering, per-cell RGB.

import { tone } from '../core/luminance.js';
import { dither } from '../core/dither.js';
import { rampIndex } from '../core/charsets.js';
import { PALETTES } from '../core/util.js';

// Sample `image` into cols×rows cells with box averaging.
export function sampleGrid(image, cols, rows) {
  const { data, width: w, height: h } = image;
  const rgb = new Float32Array(cols * rows * 3);
  const lum = new Float32Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) {
    const y0 = Math.floor((cy / rows) * h);
    const y1 = Math.max(y0 + 1, Math.floor(((cy + 1) / rows) * h));
    for (let cx = 0; cx < cols; cx++) {
      const x0 = Math.floor((cx / cols) * w);
      const x1 = Math.max(x0 + 1, Math.floor(((cx + 1) / cols) * w));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = (y * w + x) * 4;
          r += data[p];
          g += data[p + 1];
          b += data[p + 2];
          n++;
        }
      }
      r /= n;
      g /= n;
      b /= n;
      const i = cy * cols + cx;
      rgb[i * 3] = r / 255;
      rgb[i * 3 + 1] = g / 255;
      rgb[i * 3 + 2] = b / 255;
      lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
  }
  return { rgb, lum };
}

export const COLOR_MODES = ['mono', 'palette', 'original'];

export function buildAsciiGrid(image, cols, rows, opts = {}) {
  const {
    charset = ' .:-=+*#%@',
    colorMode = 'mono',
    palette = 'abyss',
    contrast = 1,
    brightness = 0,
    invert = false,
    ditherName = 'none',
    ditherStrength = 1,
    invertColors = false,
  } = opts;
  const { rgb, lum } = sampleGrid(image, cols, rows);
  let field = lum.map ? lum.slice() : Float32Array.from(lum);
  for (let i = 0; i < field.length; i++) {
    field[i] = tone(field[i] / 255, contrast, brightness, invert);
  }
  field = dither(field, cols, rows, ditherName, ditherStrength);
  const pal = PALETTES[palette] ?? PALETTES.abyss;
  const cells = new Array(cols * rows);
  for (let i = 0; i < cells.length; i++) {
    const ci = rampIndex(field[i], charset.length);
    cells[i] = {
      ch: charset[ci],
      bright: field[i],
      rgb: [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]],
    };
  }
  colorize(cells, colorMode, pal, invertColors);
  return cells;
}

export function colorize(cells, mode, pal, invertColors = false) {
  for (const c of cells) {
    let rgb;
    if (mode === 'original') {
      rgb = [c.rgb[0] * 255, c.rgb[1] * 255, c.rgb[2] * 255];
    } else if (mode === 'palette') {
      const t = c.bright;
      rgb = [
        pal.from[0] + (pal.to[0] - pal.from[0]) * t,
        pal.from[1] + (pal.to[1] - pal.from[1]) * t,
        pal.from[2] + (pal.to[2] - pal.from[2]) * t,
      ];
    } else {
      const v = 34 + c.bright * 210;
      rgb = [v, v + 8, v + 18];
    }
    if (invertColors) rgb = rgb.map((v) => 255 - v);
    c.color = rgb;
  }
  return cells;
}

export function cellsToText(cells, cols, rows, { transparentChar = ' ' } = {}) {
  const lines = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const c = cells[y * cols + x];
      line += c.ch === ' ' && transparentChar !== ' ' ? transparentChar : c.ch;
    }
    lines.push(line.trimEnd());
  }
  return lines.join('\n');
}

// Draw cells to a 2D canvas (used by tools for PNG export).
export function cellsToCanvas(cells, cols, rows, { cellW = 9, cellH = 11, fontSize = 12, background = null, light = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = cells[y * cols + x];
      if (!c.ch || c.ch === ' ') continue;
      ctx.fillStyle = `rgb(${c.color[0] | 0},${c.color[1] | 0},${c.color[2] | 0})`;
      ctx.fillText(c.ch, x * cellW + cellW / 2, y * cellH + cellH / 2);
    }
  }
  return canvas;
}

// Text-based SVG: one <text> per row when mono, per-cell tspans in color.
export function cellsToSVG(cells, cols, rows, { fontSize = 12, background = '#04080f', mono = false } = {}) {
  const cellW = fontSize * 0.62;
  const cellH = fontSize * 0.8;
  const W = Math.round(cols * cellW);
  const H = Math.round(rows * cellH);
  const parts = [];
  for (let y = 0; y < rows; y++) {
    const rowParts = [];
    for (let x = 0; x < cols; x++) {
      const c = cells[y * cols + x];
      if (!c.ch || c.ch === ' ') continue;
      rowParts.push(
        `<tspan x="${(x * cellW + cellW / 2).toFixed(1)}" fill="rgb(${c.color[0] | 0},${c.color[1] | 0},${c.color[2] | 0})">${escapeXML(c.ch)}</tspan>`,
      );
    }
    if (rowParts.length) {
      parts.push(
        `<text y="${(y * cellH + cellH * 0.62).toFixed(1)}" font-size="${fontSize}" xml:space="preserve">${rowParts.join('')}</text>`,
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${background}"/><g font-family="ui-monospace, Menlo, Consolas, monospace" text-anchor="middle">${parts.join('')}</g></svg>`;
}

function escapeXML(s) {
  return s.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]));
}

// Built-in demo image: the studio shark rendered with a fake-light gradient,
// so the tools have something to chew on without an upload.
export function demoImage(width = 520, height = 330) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0a1424');
  bg.addColorStop(1, '#101f3c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  // soft glow blob behind the subject
  const glow = ctx.createRadialGradient(width * 0.42, height * 0.42, 10, width * 0.42, height * 0.42, width * 0.4);
  glow.addColorStop(0, 'rgba(90,150,220,0.35)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#cfe4ff';
  const k = Math.min(width * 0.82, height * 1.15);
  drawPoly(ctx, 'shark', width / 2 - k * 0.475, height / 2 - k * 0.35, k * 0.95, k * 0.7);
  ctx.fill();
  return ctx.getImageData(0, 0, width, height);
}

function drawPoly(ctx, name, dx, dy, w, h) {
  // inlined tiny copy of the shark polygon to avoid circular imports in tools
  const pts = [
    0.02, 0.3, 0.12, 0.22, 0.34, 0.16, 0.44, 0.02, 0.5, 0.17, 0.62, 0.22,
    0.82, 0.38, 0.97, 0.3, 0.86, 0.46, 0.97, 0.6, 0.8, 0.48, 0.58, 0.52,
    0.48, 0.56, 0.4, 0.72, 0.34, 0.54, 0.22, 0.48, 0.08, 0.4,
  ];
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    const x = dx + pts[i] * w;
    const y = dy + pts[i + 1] * h;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
}
