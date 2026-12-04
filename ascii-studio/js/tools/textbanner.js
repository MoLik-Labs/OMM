// Tool: TEXT → BANNER — FIGlet-style banners from the embedded 5x5 pixel
// font (same layout idea as figlet/TAAG; the ascii-skills FIGfont skill
// covers the full FIGfont spec, this ships a compact built-in).

import { textBitmap } from '../data/font5x7.js';
import { downloadText } from '../core/util.js';

const STYLES = {
  solid: { on: '█', off: ' ' },
  shade: { on: '▓', off: '░' },
  outline: { on: '#', off: ' ' },
  retro: { on: '▛', off: ' ', alt: '▜' },
  dots: { on: '●', off: '·' },
};

export function mountBanner(panel) {
  panel.innerHTML = `
    <div class="tool-grid">
      <div class="tool-controls">
        <label>Text
          <input id="bn-text" type="text" value="MOLIK" maxlength="18">
        </label>
        <label>Style
          <select id="bn-style">${Object.keys(STYLES).map((s) => `<option ${s === 'solid' ? 'selected' : ''}>${s}</option>`).join('')}</select>
        </label>
        <label class="check"><input type="checkbox" id="bn-grad" checked> gradient tint (HTML)</label>
        <div class="btn-row">
          <button id="bn-copy" type="button">copy</button>
          <button id="bn-dl" type="button">.txt</button>
        </div>
        <p class="hint">A-Z 0-9 and common punctuation. Multi-line: use multiple inputs later — this one is one line per banner.</p>
      </div>
      <div class="tool-stage">
        <pre id="bn-out" class="ascii-out"></pre>
      </div>
    </div>`;

  const $ = (id) => panel.querySelector('#' + id);
  const out = $('bn-out');

  function render() {
    const bitmap = textBitmap($('bn-text').value);
    const style = STYLES[$('bn-style').value];
    const lines = bitmap.map((row) =>
      row
        .map((v, x) => {
          if (v) return style.alt ? (x % 2 ? style.alt : style.on) : style.on;
          return style.off;
        })
        .join('')
        .trimEnd(),
    );
    const text = lines.join('\n');
    if ($('bn-grad').checked) {
      const rgb = (i) => {
        const t = i / lines.length;
        return `rgb(${Math.round(120 + 60 * t)},${Math.round(190 + 40 * t)},255)`;
      };
      out.innerHTML = lines
        .map((l, i) => `<span style="color:${rgb(i)}">${esc(l) || ' '}</span>`)
        .join('\n');
    } else {
      out.textContent = text;
    }
    current = text;
  }
  let current = '';

  function esc(s) {
    return s.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]));
  }

  $('bn-text').addEventListener('input', render);
  $('bn-style').addEventListener('change', render);
  $('bn-grad').addEventListener('change', render);
  $('bn-copy').addEventListener('click', () => navigator.clipboard.writeText(current));
  $('bn-dl').addEventListener('click', () => downloadText(current, 'banner.txt'));

  render();
}
