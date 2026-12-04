// AsciiEngine — a shared grid renderer. Scenes and tools write per-cell
// {char, color, glow} into a grid; a backend (WebGPU first, Canvas2D
// fallback) draws it. Cell layout, DPR handling, pointer tracking and the
// RAF loop live here. Architecture inspired by the canvas-hook conventions
// documented in Codeptor/ascii-shader-tsx (ResizeObserver, devicePixelRatio,
// prefers-reduced-motion, mouse falloff).

import { buildAtlas } from './atlas.js';
import { CHARSETS } from './charsets.js';
import { WebGPUBackend } from './webgpu.js';

export const REDUCED_MOTION =
  typeof matchMedia !== 'undefined' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches;

export class AsciiEngine {
  constructor(canvas, { cellW = 14, cellH = 17, fontSize = 15, background = '#04080f' } = {}) {
    this.canvas = canvas;
    this.cellW = cellW;
    this.cellH = cellH;
    this.fontSize = fontSize;
    this.background = background;
    this.cols = 0;
    this.rows = 0;
    this.dpr = 1;
    this.pointer = { x: -1, y: -1, down: false, downT: -1, ox: -1, oy: -1 };
    this.fps = 0;
    this.frame = 0;
    this.backend = null;
    this.backendName = 'none';
    this._raf = 0;
    this._last = 0;
    this.grid = { char: null, color: null, glow: null };
  }

  async init() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.atlas = buildAtlas(
      Math.max(10, Math.round(this.fontSize * this.dpr)),
      Object.values(CHARSETS),
    );
    this.resize();
    try {
      this.backend = new WebGPUBackend(this.canvas, this.atlas);
      await this.backend.init();
      this.backendName = 'webgpu';
    } catch (error) {
      if (this.backend && this.backend.destroy) this.backend.destroy();
      this.backend = null;
    }
    if (!this.backend) {
      const { Canvas2DBackend } = await import('./canvas2d.js');
      this.backend = new Canvas2DBackend(this.canvas, this.atlas);
      this.backendName = 'canvas2d';
    }
    this.backend.resize(this.cols, this.rows, this.cellW, this.cellH, this.dpr);
    return this;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(64, rect.width);
    const cssH = Math.max(64, rect.height);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    // Cell aspect: terminal cells are taller than wide (0.55 correction
    // factor, same rule the ascii-art-cli reference documents).
    const pxW = cssW * this.dpr;
    const pxH = cssH * this.dpr;
    this.cellW = Math.max(6, this.fontSize * this.dpr * 0.62);
    this.cellH = Math.max(8, this.fontSize * this.dpr * 0.8);
    this.cols = Math.max(1, Math.floor(pxW / this.cellW));
    this.rows = Math.max(1, Math.floor(pxH / this.cellH));
    const n = this.cols * this.rows;
    this.grid = {
      char: new Int16Array(n),
      color: new Uint32Array(n),
      glow: new Float32Array(n),
    };
    if (this.backend) {
      this.backend.resize(this.cols, this.rows, this.cellW, this.cellH, this.dpr);
    }
  }

  // Loop: callback(grid, timeSeconds, dt) fills the arrays.
  start(callback) {
    const tick = (ms) => {
      const t = ms / 1000;
      const dt = Math.min(0.05, this._last ? t - this._last : 0.016);
      this._last = t;
      if (dt > 0) this.fps = this.fps ? this.fps * 0.92 + (1 / dt) * 0.08 : 1 / dt;
      this.frame++;
      const g = this.grid;
      g.char.fill(0);
      g.glow.fill(0);
      g.color.fill(0);
      callback(g, REDUCED_MOTION ? Math.floor(t * 2) / 2 : t, dt);
      this.backend.render(g, this.cols, this.rows, this.cellW, this.cellH);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(this._raf);
  }

  attachPointer() {
    const el = this.canvas;
    const toCell = (e) => {
      const r = el.getBoundingClientRect();
      const dpr = this.dpr;
      return {
        x: ((e.clientX - r.left) * dpr) / this.cellW,
        y: ((e.clientY - r.top) * dpr) / this.cellH,
      };
    };
    el.addEventListener('pointermove', (e) => {
      Object.assign(this.pointer, toCell(e), { down: this.pointer.down });
    });
    el.addEventListener('pointerdown', (e) => {
      const c = toCell(e);
      Object.assign(this.pointer, c, {
        down: true,
        downT: performance.now() / 1000,
        ox: c.x,
        oy: c.y,
      });
    });
    el.addEventListener('pointerup', () => {
      this.pointer.down = false;
    });
    el.addEventListener('pointerleave', () => {
      this.pointer.x = -1;
      this.pointer.y = -1;
      this.pointer.down = false;
    });
  }

  packColor(r, g, b) {
    const R = Math.max(0, Math.min(255, r | 0));
    const G = Math.max(0, Math.min(255, g | 0));
    const B = Math.max(0, Math.min(255, b | 0));
    return ((255 << 24) | (B << 16) | (G << 8) | R) >>> 0;
  }
}
