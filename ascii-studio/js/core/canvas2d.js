// Canvas2D fallback backend. Glyphs are drawn with fillText, batched into
// color buckets (5-bit quantization) so a frame costs a handful of state
// changes plus one fillText per non-space cell. Glow stays a sprite pass in
// 'lighter' mode — same visual contract as the WebGPU path.

function makeGlowSprite(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.35, 'rgba(160,210,255,0.35)');
  g.addColorStop(1, 'rgba(120,180,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export class Canvas2DBackend {
  constructor(canvas, atlas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.atlas = atlas;
    this.glow = makeGlowSprite(64);
    this._buckets = new Map();
  }

  resize(cols, rows, cellW, cellH, dpr) {
    this.cols = cols;
    this.rows = rows;
    this.cellW = cellW;
    this.cellH = cellH;
    this.dpr = dpr;
    this.ctx.imageSmoothingEnabled = true;
  }

  render(grid, cols, rows, cellW, cellH) {
    const { ctx, atlas, glow } = this;
    const { char, color, glow: glowArr } = grid;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#04080f';
    ctx.fillRect(0, 0, W, H);

    // 1) glow sprites, additive
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < cols * rows; i++) {
      const g = glowArr[i];
      if (g > 0.22) {
        const x = (i % cols) * cellW;
        const y = Math.floor(i / cols) * cellH;
        const s = cellW * 6 * (0.55 + g * 0.8);
        ctx.globalAlpha = Math.min(0.8, g * 0.75);
        ctx.drawImage(glow, x + cellW / 2 - s / 2, y + cellH / 2 - s / 2, s, s);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // 2) glyphs, fillText batched by quantized color
    ctx.font = atlas.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const buckets = this._buckets;
    buckets.clear();
    for (let i = 0; i < cols * rows; i++) {
      const ci = char[i];
      if (ci <= 0) continue;
      const key = color[i] & 0x00f8f8f8;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(i);
    }
    const cw2 = cellW / 2;
    const ch2 = cellH / 2;
    for (const [key, list] of buckets) {
      ctx.fillStyle = `rgb(${key & 0xf8},${(key >>> 8) & 0xf8},${(key >>> 16) & 0xf8})`;
      for (const i of list) {
        ctx.fillText(atlas.chars[char[i]], (i % cols) * cellW + cw2, Math.floor(i / cols) * cellH + ch2 + 1);
      }
    }
  }
}
