// Tool: ASCII PFP — profile-picture studio. Two engines:
//   photo mode: circle-masked portrait → ASCII (corner-sampled background
//     removal + head-biased crop, the pfp2ascii pipeline ideas);
//   glyph mode: seeded symmetric identicon of ASCII glyphs.
// Exports SVG + PNG.

import { CHARSETS, charsetList } from '../core/charsets.js';
import {
  buildAsciiGrid,
  cellsToSVG,
  cellsToCanvas,
} from './common.js';
import { mulberry32, downloadText, downloadBlob } from '../core/util.js';

const GLYPHS = ' !@#$%^&*+=?/\\|<>{}[]~';
const PFP_PALETTES = ['abyss', 'ice', 'matrix', 'amber', 'coral', 'mono'];

export function mountPfp(panel) {
  panel.innerHTML = `
    <div class="tool-grid">
      <div class="tool-controls">
        <label>Mode
          <select id="pfp-mode"><option value="glyph">glyph identicon</option><option value="photo">photo portrait</option></select>
        </label>
        <label class="file-label" id="pfp-file-wrap" hidden>Photo
          <input type="file" id="pfp-file" accept="image/*">
        </label>
        <div id="pfp-glyph-ctl">
          <label>Seed <span class="val" id="pfp-seed-v">1337</span>
            <input type="range" id="pfp-seed" min="1" max="9999" value="1337">
          </label>
          <div class="btn-row"><button class="ghost" id="pfp-shuffle" type="button">shuffle</button></div>
        </div>
        <label>Charset
          <select id="pfp-charset">${charsetList().filter((c) => !['katakana', 'runes', 'letters'].includes(c)).map((c) => `<option value="${c}" ${c === 'symbols' ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </label>
        <label>Palette
          <select id="pfp-palette">${PFP_PALETTES.map((p) => `<option>${p}</option>`).join('')}</select>
        </label>
        <label>Frame
          <select id="pfp-frame"><option value="circle">circle</option><option value="hex">hexagon</option><option value="square">square</option></select>
        </label>
        <label>Size <span class="val" id="pfp-size-v">56</span> cols
          <input type="range" id="pfp-size" min="24" max="96" value="56">
        </label>
        <label class="check"><input type="checkbox" id="pfp-bg" checked> dark background</label>
        <div class="btn-row">
          <button id="pfp-svg" type="button">.svg</button>
          <button id="pfp-png" type="button">.png</button>
        </div>
        <p class="hint">Photo mode keeps everything on-device: corner-sampled background removal, head-biased crop, glyph mapping.</p>
      </div>
      <div class="tool-stage">
        <pre id="pfp-out" class="ascii-out"></pre>
      </div>
    </div>`;

  const $ = (id) => panel.querySelector('#' + id);
  const out = $('pfp-out');
  let photo = null;
  let current = null;

  function inside(frame, nx, ny) {
    const cx = nx - 0.5;
    const cy = ny - 0.5;
    if (frame === 'circle') return Math.hypot(cx, cy) <= 0.5;
    if (frame === 'square') return true;
    // regular hexagon
    const a = Math.atan2(cy, cx);
    const r = Math.hypot(cx, cy);
    const sides = Math.max(
      Math.abs(cx / 0.5),
      Math.abs(cy / 0.433),
      Math.abs(cx * 0.5 + cy * 0.866) / 0.433,
      Math.abs(cx * 0.5 - cy * 0.866) / 0.433,
    );
    return r <= 0.5 && sides <= 1.02;
  }

  function glyphAvatar(seed, cols) {
    const rnd = mulberry32(seed);
    const rows = Math.round(cols * 0.55);
    const half = Math.ceil(cols / 2);
    const field = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < half; x++) {
        const nx = x / cols;
        const ny = (y + 0.5) / rows;
        const ring = 1 - Math.abs(Math.hypot(nx - 0.5, ny - 0.5) - 0.28) * 3.2;
        const density = Math.max(0.12, Math.min(0.92, ring));
        field.push(rnd() < density ? rnd() : -1);
      }
    }
    const cells = new Array(cols * rows).fill(null);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < half; x++) {
        const v = field[y * half + x];
        for (const mx of [x, cols - 1 - x]) {
          if (v < 0 || !inside($('pfp-frame').value, (mx + 0.5) / cols, (y + 0.5) / rows)) continue;
          const bi = Math.max(0, Math.min(GLYPHS.length - 1, Math.floor(v * GLYPHS.length)));
          cells[y * cols + mx] = { ch: GLYPHS[bi], bright: 0.35 + v * 0.65 };
        }
      }
    }
    return { cells, cols, rows };
  }

  function photoAvatar(img, cols) {
    const rows = Math.round(cols * 0.55);
    // head-biased square crop: favor the upper 80% of the image
    const side = Math.min(img.width, img.height * 0.8);
    const cx0 = (img.width - side) / 2;
    const cy0 = Math.max(0, (img.height - side) / 2 - side * 0.08);
    const c = document.createElement('canvas');
    c.width = cols;
    c.height = rows;
    const ctx = c.getContext('2d');
    ctx.drawImage(
      img instanceof ImageData ? canvasOf(img) : img,
      cx0, cy0, side, side,
      0, 0, cols, rows,
    );
    const data = ctx.getImageData(0, 0, cols, rows);
    // background removal: sample the 4 corners, blank near-matches
    const corners = [0, cols - 1].flatMap((x) => [0, rows - 1].map((y) => {
      const p = (y * cols + x) * 4;
      return [data.data[p], data.data[p + 1], data.data[p + 2]];
    }));
    for (let i = 0; i < cols * rows; i++) {
      const p = i * 4;
      for (const [r, g, b] of corners) {
        if (Math.abs(data.data[p] - r) + Math.abs(data.data[p + 1] - g) + Math.abs(data.data[p + 2] - b) < 60) {
          data.data[p + 3] = 0;
          break;
        }
      }
    }
    const cells = buildAsciiGrid(data, cols, rows, {
      charset: CHARSETS[$('pfp-charset').value] ?? CHARSETS.standard,
      colorMode: 'palette',
      palette: $('pfp-palette').value,
      contrast: 1.25,
      ditherName: 'none',
    });
    const frame = $('pfp-frame').value;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (data.data[i * 4 + 3] === 0 || !inside(frame, (x + 0.5) / cols, (y + 0.5) / rows)) {
          cells[i] = null;
        }
      }
    }
    return { cells, cols, rows };
  }

  function canvasOf(imageData) {
    const c = document.createElement('canvas');
    c.width = imageData.width;
    c.height = imageData.height;
    c.getContext('2d').putImageData(imageData, 0, 0);
    return c;
  }

  function render() {
    const cols = +$('pfp-size').value;
    let av;
    if ($('pfp-mode').value === 'photo' && photo) av = photoAvatar(photo, cols);
    else if ($('pfp-mode').value === 'photo') return;
    else av = glyphAvatar(+$('pfp-seed').value, cols);
    // fill gaps
    const cells = av.cells.map((c) => c ?? { ch: ' ', bright: 0, color: [0, 0, 0] });
    const pal = $('pfp-palette').value;
    const dark = $('pfp-bg').checked;
    const P = { abyss: [173, 224, 255], ice: [190, 235, 255], matrix: [92, 255, 128], amber: [255, 191, 92], coral: [255, 140, 150], mono: [235, 235, 235] }[pal];
    for (const c of cells) {
      if (c.ch === ' ') continue;
      const t = c.bright;
      c.color = [P[0] * (0.35 + t * 0.65), P[1] * (0.35 + t * 0.65), P[2] * (0.35 + t * 0.65)];
    }
    out.textContent = cells.map((c) => c.ch).reduce((acc, ch, i) => {
      acc.txt += ch;
      if ((i + 1) % av.cols === 0) acc.txt += '\n';
      return acc;
    }, { txt: '' }).txt.trimEnd();
    out.style.color = dark ? '#bcd6f5' : '#dce6f5';
    current = { cells, cols: av.cols, rows: av.rows, dark };
  }

  const loadPhoto = (file) => {
    createImageBitmap(file).then((bm) => {
      const scale = Math.min(1, 480 / Math.max(bm.width, bm.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bm.width * scale);
      c.height = Math.round(bm.height * scale);
      c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
      photo = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      render();
    });
  };

  $('pfp-file').addEventListener('change', (e) => e.target.files[0] && loadPhoto(e.target.files[0]));
  $('pfp-mode').addEventListener('change', () => {
    $('pfp-file-wrap').hidden = $('pfp-mode').value !== 'photo';
    $('pfp-glyph-ctl').hidden = $('pfp-mode').value === 'photo';
    render();
  });
  $('pfp-shuffle').addEventListener('click', () => {
    $('pfp-seed').value = Math.floor(Math.random() * 9999) + 1;
    $('pfp-seed-v').textContent = $('pfp-seed').value;
    render();
  });
  for (const id of ['pfp-seed', 'pfp-size', 'pfp-frame', 'pfp-charset', 'pfp-palette', 'pfp-bg']) {
    $(id).addEventListener('input', () => {
      $('pfp-seed-v').textContent = $('pfp-seed').value;
      $('pfp-size-v').textContent = $('pfp-size').value;
      render();
    });
  }
  $('pfp-svg').addEventListener('click', () => {
    if (!current) return;
    const svg = cellsToSVG(current.cells, current.cols, current.rows, {
      fontSize: 12,
      background: current.dark ? '#04080f' : '#f4f6fa',
    });
    downloadText(svg, 'ascii-pfp.svg', 'image/svg+xml');
  });
  $('pfp-png').addEventListener('click', () => {
    if (!current) return;
    cellsToCanvas(current.cells, current.cols, current.rows, {
      fontSize: 11,
      cellW: 7,
      cellH: 8.6,
      background: current.dark ? '#04080f' : null,
    }).toBlob((b) => b && downloadBlob(b, 'ascii-pfp.png'));
  });

  render();
}
