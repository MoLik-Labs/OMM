// Procedural scalar fields for the shader playground and the halftone clouds:
// value-noise fBm, plasma, rings, vortex, tunnel, ripple — the generative
// toolbox described in Codeptor/ascii-shader-tsx (references/generative.md).

function hash2(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

function fade(t) {
  return t * t * (3 - 2 * t);
}

export function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = fade(x - xi);
  const yf = fade(y - yi);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

export function fbm(x, y, octaves = 4, t = 0) {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    v += amp * valueNoise(x * freq + t * (o + 1) * 0.35, y * freq);
    freq *= 2;
    amp *= 0.5;
  }
  return v;
}

// name → (nx, ny normalized 0..1 aspect-corrected, time) → brightness 0..1
export const FIELDS = {
  plasma(nx, ny, t) {
    const x = nx * 6.28;
    const y = ny * 6.28;
    return (
      (Math.sin(x + t * 1.1) +
        Math.sin(y - t * 0.8) +
        Math.sin((x + y) / 2 + t * 0.6) +
        Math.sin(Math.hypot(x - 3.14, y - 3.14) + t * 1.4)) /
        4 *
        0.5 +
      0.5
    );
  },
  clouds(nx, ny, t) {
    return fbm(nx * 3.4, ny * 3.4, 5, t * 0.5);
  },
  rings(nx, ny, t) {
    const d = Math.hypot(nx - 0.5, ny - 0.5);
    return 0.5 + 0.5 * Math.sin(d * 26 - t * 2.4);
  },
  vortex(nx, ny, t) {
    const x = nx - 0.5;
    const y = ny - 0.5;
    const d = Math.hypot(x, y);
    const a = Math.atan2(y, x) + t * 0.9 + d * 9;
    return 0.5 + 0.5 * Math.sin(a * 3 - d * 22 + t);
  },
  tunnel(nx, ny, t) {
    const x = nx - 0.5;
    const y = ny - 0.5;
    const d = Math.hypot(x, y) + 1e-4;
    return (
      (0.5 + 0.5 * Math.sin(Math.atan2(y, x) * 8 + 1 / d * 1.6 - t * 2)) *
      Math.min(1, d * 2.6)
    );
  },
  ripple(nx, ny, t) {
    const d = Math.hypot(nx - 0.5, ny - 0.5);
    const v = 0.5 + 0.5 * Math.sin(d * 34 - t * 3.2);
    return v * Math.exp(-d * 2.2);
  },
  waves(nx, ny, t) {
    return (
      0.5 +
      0.5 *
        Math.sin(nx * 9 + Math.sin(ny * 7 + t * 1.3) * 1.8 + t * 1.6) *
        Math.cos(ny * 5 - t * 0.7)
    );
  },
};

export function fieldNames() {
  return Object.keys(FIELDS);
}
