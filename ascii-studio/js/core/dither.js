// Dithering kernels — the error-diffusion framework mirrors the Glyph engine
// reference (Codeptor/ascii-shader-tsx): offsets are [dx, dy, weight] and the
// kernel sums define the divisor. Bayer 8x8 is ordered (threshold matrix).

export const KERNELS = {
  none: null,
  'floyd-steinberg': {
    offsets: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]],
    divisor: 16,
  },
  atkinson: {
    offsets: [
      [1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1],
    ],
    divisor: 8,
  },
  'jarvis-judice-ninke': {
    offsets: [
      [1, 0, 7], [2, 0, 5], [-2, 1, 3], [-1, 1, 5], [0, 1, 7], [1, 1, 5],
      [2, 1, 3], [-2, 2, 1], [-1, 2, 3], [0, 2, 5], [1, 2, 3], [2, 2, 1],
    ],
    divisor: 48,
  },
  stucki: {
    offsets: [
      [1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4],
      [2, 1, 2], [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1],
    ],
    divisor: 42,
  },
  sierra: {
    offsets: [
      [1, 0, 5], [2, 0, 3], [-2, 1, 2], [-1, 1, 4], [0, 1, 5], [1, 1, 4],
      [2, 1, 2], [-1, 2, 2], [0, 2, 3], [1, 2, 2],
    ],
    divisor: 32,
  },
  'sierra-lite': {
    offsets: [[1, 0, 2], [-1, 1, 1], [0, 1, 2], [1, 1, 1]],
    divisor: 6,
  },
};

export function errorDiffusion(pixels, w, h, kernel, strength = 1) {
  const out = pixels.slice();
  const { offsets, divisor } = kernel;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const oldVal = out[idx];
      const newVal = oldVal < 0.5 ? 0 : 1;
      out[idx] = newVal;
      const error = (oldVal - newVal) * strength;
      for (const [dx, dy, weight] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          out[ny * w + nx] += (error * weight) / divisor;
        }
      }
    }
  }
  return out;
}

// 8x8 Bayer matrix, normalized 0..1.
const BAYER8 = (() => {
  const m = new Uint8Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let v = 0;
      for (let bit = 0, xc = x ^ y, yc = y; bit < 3; bit++) {
        v |= ((yc >> bit) & 1) << (bit * 2 + 1);
        v |= ((xc >> bit) & 1) << (bit * 2);
      }
      m[y * 8 + x] = v;
    }
  }
  const out = new Float32Array(64);
  for (let i = 0; i < 64; i++) out[i] = (m[i] + 0.5) / 64;
  return out;
})();

export function bayer(pixels, w, h) {
  const out = new Float32Array(pixels.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      out[idx] = pixels[idx] < BAYER8[(y & 7) * 8 + (x & 7)] ? 0 : 1;
    }
  }
  return out;
}

export function dither(pixels, w, h, name = 'none', strength = 1) {
  if (name === 'none' || !KERNELS[name]) return pixels;
  if (name === 'bayer') return bayer(pixels, w, h);
  return errorDiffusion(pixels, w, h, KERNELS[name], strength);
}

export function ditherNames() {
  return ['none', 'bayer', ...Object.keys(KERNELS).filter((k) => k !== 'none')];
}
