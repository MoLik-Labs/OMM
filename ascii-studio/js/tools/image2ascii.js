// Tool: IMAGE → ASCII — the classic converter (upload or the built-in demo
// subject), live preview, color modes, dithering, text/PNG/SVG export.

import { CHARSETS, charsetList } from '../core/charsets.js';
import { ditherNames } from '../core/dither.js';
import {
  buildAsciiGrid,
  cellsToText,
  cellsToCanvas,
  cellsToSVG,
  demoImage,
  COLOR_MODES,
} from './common.js';
import { downloadText, downloadBlob } from '../core/util.js';

export function mountImage2Ascii(panel) {
  panel.innerHTML = `
    <div class="tool-grid">
      <div class="tool-controls">
        <label class="file-label">Source
          <input type="file" id="i2a-file" accept="image/*">
        </label>
        <button class="ghost" id="i2a-demo" type="button">use demo subject</button>
        <label>Width <span class="val" id="i2a-cols-v">120</span> cols
          <input type="range" id="i2a-cols" min="40" max="200" value="120">
        </label>
        <label>Charset
          <select id="i2a-charset">${charsetList().map((c) => `<option value="${c}" ${c === 'standard' ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </label>
        <label>Dither
          <select id="i2a-dither">${ditherNames().map((d) => `<option value="${d}" ${d === 'none' ? 'selected' : ''}>${d}</option>`).join('')}</select>
        </label>
        <label>Color
          <select id="i2a-color">${COLOR_MODES.map((c) => `<option value="${c}" ${c === 'palette' ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </label>
        <label>Palette
          <select id="i2a-palette">${['abyss', 'ice', 'matrix', 'amber', 'coral', 'mono'].map((p) => `<option>${p}</option>`).join('')}</select>
        </label>
        <label>Contrast <input type="range" id="i2a-contrast" min="30" max="220" value="100"></label>
        <label class="check"><input type="checkbox" id="i2a-invert"> invert ramp</label>
        <div class="btn-row">
          <button id="i2a-copy" type="button">copy text</button>
          <button id="i2a-txt" type="button">.txt</button>
          <button id="i2a-svg" type="button">.svg</button>
          <button id="i2a-png" type="button">.png</button>
        </div>
        <p class="hint">Drop an image anywhere on the panel. Everything runs locally in your browser.</p>
      </div>
      <div class="tool-stage" id="i2a-stage">
        <pre id="i2a-out" class="ascii-out">loading…</pre>
      </div>
    </div>`;

  const $ = (id) => panel.querySelector('#' + id);
  const out = $('i2a-out');
  let image = null;

  function render() {
    if (!image) return;
    const cols = +$('i2a-cols').value;
    const rows = Math.round((image.height / image.width) * cols * 0.5);
    const cells = buildAsciiGrid(image, cols, rows, {
      charset: CHARSETS[$('i2a-charset').value] ?? CHARSETS.standard,
      ditherName: $('i2a-dither').value,
      colorMode: $('i2a-color').value,
      palette: $('i2a-palette').value,
      contrast: +$('i2a-contrast').value / 100,
      invert: $('i2a-invert').checked,
    });
    const mode = $('i2a-color').value;
    if (mode === 'mono') {
      out.textContent = cellsToText(cells, cols, rows);
      out.style.color = '#9fb8d8';
    } else {
      // per-cell colored preview (palette / original RGB)
      let html = '';
      for (let y = 0; y < rows; y++) {
        let line = '';
        for (let x = 0; x < cols; x++) {
          const c = cells[y * cols + x];
          if (c.ch === ' ') { line += ' '; continue; }
          line += `<span style="color:rgb(${c.color[0] | 0},${c.color[1] | 0},${c.color[2] | 0})">${escGlyph(c.ch)}</span>`;
        }
        html += line.replace(/\s+$/, '') + '\n';
      }
      out.innerHTML = html;
      out.style.color = '';
    }
    current = { cells, cols, rows };
  }
  let current = null;

  function escGlyph(ch) {
    return ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : ch;
  }

  const loadFile = (file) => {
    const bitmap = createImageBitmap(file);
    bitmap.then((bm) => {
      const c = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(bm.width, bm.height));
      c.width = Math.max(1, Math.round(bm.width * scale));
      c.height = Math.max(1, Math.round(bm.height * scale));
      c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
      image = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      render();
    });
  };

  $('i2a-file').addEventListener('change', (e) => e.target.files[0] && loadFile(e.target.files[0]));
  $('i2a-demo').addEventListener('click', () => {
    image = demoImage();
    render();
  });
  panel.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
    if (f) loadFile(f);
  });
  panel.addEventListener('dragover', (e) => e.preventDefault());
  for (const id of ['i2a-cols', 'i2a-charset', 'i2a-dither', 'i2a-color', 'i2a-palette', 'i2a-contrast', 'i2a-invert']) {
    $(id).addEventListener('input', () => {
      $('i2a-cols-v').textContent = $('i2a-cols').value;
      render();
    });
  }
  $('i2a-copy').addEventListener('click', () => current && navigator.clipboard.writeText(out.textContent));
  $('i2a-txt').addEventListener('click', () => current && downloadText(out.textContent, 'ascii.txt'));
  $('i2a-svg').addEventListener('click', () => {
    if (!current) return;
    const svg = cellsToSVG(current.cells, current.cols, current.rows, { fontSize: 10 });
    downloadText(svg, 'ascii.svg', 'image/svg+xml');
  });
  $('i2a-png').addEventListener('click', () => {
    if (!current) return;
    cellsToCanvas(current.cells, current.cols, current.rows, { fontSize: 9, cellW: 6, cellH: 11.4 }).toBlob((b) =>
      b && downloadBlob(b, 'ascii.png'),
    );
  });

  image = demoImage();
  render();
}
