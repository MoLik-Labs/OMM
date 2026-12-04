// Tool: ASCII SHADER — the ascii-shader-tsx idea on the studio engine:
// a generative scalar field sampled per cell, brightness → glyph, with FX
// layers (scanlines, beam sweep, glitch bands) and pointer push.

import { FIELDS, fieldNames } from '../core/fields.js';
import { CHARSETS, charsetList } from '../core/charsets.js';
import { pointerBoost, hash, clamp01 } from '../core/util.js';

const MODES = {
  mono: (b) => [40 + b * 200, 40 + b * 200, 52 + b * 195],
  neon: (b) => [b * 120 + 40, 90 + b * 165, 180 + b * 75],
  matrix: (b) => [b * 40, 60 + b * 195, b * 60],
  amber: (b) => [80 + b * 175, 50 + b * 141, b * 70],
  rainbow: (b, t) => hsl(b, t),
};

function hsl(b, t) {
  const hue = (b * 0.9 + t * 0.06) % 1;
  const i = Math.floor(hue * 6);
  const f = hue * 6 - i;
  const q = 1 - b * 0.7;
  const table = [
    [b, f * b + q * b, q],
    [f, b, q],
    [q, b, f * b],
    [q, f, b],
    [f * b, q, b],
    [b, q, f * b],
  ][i % 6];
  return [table[0] * 255, table[1] * 255, table[2] * 255];
}

export function mountShaderPlay(engine, canvas, panel, startLoop) {
  panel.innerHTML = `
    <div class="tool-controls shader-controls">
      <label>Field
        <select id="sp-field">${fieldNames().map((f) => `<option ${f === 'plasma' ? 'selected' : ''}>${f}</option>`).join('')}</select>
      </label>
      <label>Charset
        <select id="sp-charset">${charsetList().filter((c) => c !== 'detailed').map((c) => `<option value="${c}" ${c === 'standard' ? 'selected' : ''}>${c}</option>`).join('')}</select>
      </label>
      <label>Color
        <select id="sp-color">${Object.keys(MODES).map((m) => `<option value="${m}" ${m === 'neon' ? 'selected' : ''}>${m}</option>`).join('')}</select>
      </label>
      <label>FX
        <select id="sp-fx"><option value="none">none</option><option value="scanlines">scanlines</option><option value="beam">beam sweep</option><option value="glitch">glitch</option></select>
      </label>
      <label>Speed <input type="range" id="sp-speed" min="10" max="250" value="100"></label>
    </div>`;

  const $ = (id) => panel.querySelector('#' + id);
  const RAMP = () => CHARSETS[$('sp-charset').value] ?? CHARSETS.standard;

  const stop = startLoop((g, t) => {
    const { cols, rows } = engine;
    const speed = +$('sp-speed').value / 100;
    const field = FIELDS[$('sp-field').value] ?? FIELDS.plasma;
    const fx = $('sp-fx').value;
    const colorize = MODES[$('sp-color').value] ?? MODES.neon;
    const ramp = RAMP();
    const beamRow = (t * speed * 0.35 * rows) % (rows + 8) - 4;
    const glitchBand = fx === 'glitch' ? Math.floor(hash(Math.floor(t * 9), 7) * rows) : -1;
    const glitchShift = glitchBand >= 0 ? (hash(Math.floor(t * 30), 3) - 0.5) * 6 : 0;
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const i = cy * cols + cx;
        let sx = (cx + glitchShift) / cols;
        let sy = cy / rows;
        const boost = pointerBoost(engine, cx, cy, 10);
        let b = field(clamp01(sx), clamp01(sy), t * speed);
        b = clamp01(b * 0.92 + boost * 0.6);
        if (fx === 'scanlines' && cy % 2 === 1) b *= 0.45;
        if (fx === 'beam') {
          const d = Math.abs(cy - beamRow);
          if (d < 3) b = clamp01(b + (1 - d / 3) * 0.7);
        }
        const bi = Math.min(ramp.length - 1, Math.floor(b * (ramp.length - 1)));
        const ch = ramp[bi];
        if (b < 0.045) continue;
        const rgb = colorize(b, t);
        g.color[i] = engine.packColor(rgb[0], rgb[1], rgb[2]);
        g.char[i] = engine.atlas.index.get(ch);
        g.glow[i] = b * b * 0.7 + boost * 0.5;
      }
    }
  });

  for (const id of ['sp-field', 'sp-charset', 'sp-color', 'sp-fx', 'sp-speed']) {
    $(id).addEventListener('input', () => {});
  }
  return stop;
}
