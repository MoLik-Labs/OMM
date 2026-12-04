// Small shared helpers: hashing, palettes, pointer falloff, downloads.

export function hash(c, r) {
  let h = Math.imul(c | 0, 0x27d4eb2d) ^ Math.imul(r | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pointer proximity boost — mouse push/attract with distance falloff, the
// interaction convention the Glyph engine documents.
export function pointerBoost(engine, cx, cy, radius = 7) {
  const p = engine.pointer;
  if (p.x < 0) return 0;
  const d = Math.hypot(cx + 0.5 - p.x, cy + 0.5 - p.y);
  const v = Math.exp(-(d * d) / (radius * radius));
  return v + (p.down ? v * 1.6 : 0);
}

// Hold-to-pulse: a shockwave ring expanding from the pointer-down origin.
// Returns null when no pulse is alive; otherwise {x, y, r, fade, strong}.
export function pointerPulse(engine, t, speed = 46, life = 2.6) {
  const p = engine.pointer;
  if (p.downT < 0) return null;
  const age = t - p.downT;
  if (age < 0 || age > life) return null;
  return {
    x: p.ox,
    y: p.oy,
    r: age * speed,
    fade: Math.max(0, 1 - age / life),
    strong: p.down,
  };
}

export function mixRGB(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadText(text, name, type = 'text/plain') {
  downloadBlob(new Blob([text], { type }), name);
}

// Curated duotone/tritone palettes for the tools (neon abyss by default —
// the hero palette from the reference poster).
export const PALETTES = {
  abyss: { from: [18, 42, 96], to: [173, 224, 255], accent: [255, 122, 89] },
  matrix: { from: [6, 32, 12], to: [92, 255, 128], accent: [190, 255, 200] },
  amber: { from: [44, 24, 2], to: [255, 191, 92], accent: [255, 224, 168] },
  coral: { from: [64, 10, 30], to: [255, 140, 150], accent: [255, 214, 170] },
  mono: { from: [16, 16, 16], to: [235, 235, 235], accent: [235, 235, 235] },
  ice: { from: [8, 24, 44], to: [190, 235, 255], accent: [255, 255, 255] },
};
