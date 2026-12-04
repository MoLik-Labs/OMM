// Signed-distance helpers for procedural silhouettes. Everything runs on pure
// math so the same shapes work in the browser and in Node (the README preview
// is generated with these exact functions — see scripts/make-readme-preview.mjs).

export function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy || 1)));
  const dx = px - (ax + vx * t);
  const dy = py - (ay + vy * t);
  return Math.hypot(dx, dy);
}

// Winding-number fill test for a closed polygon: positive = inside.
export function insidePolygon(px, py, pts) {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2];
    const yi = pts[i * 2 + 1];
    const xj = pts[j * 2];
    const yj = pts[j * 2 + 1];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// Approx signed distance: negative inside, positive outside.
export function polygonSDF(px, py, pts) {
  const n = pts.length / 2;
  let d = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    d = Math.min(
      d,
      segDist(px, py, pts[j * 2], pts[j * 2 + 1], pts[i * 2], pts[i * 2 + 1]),
    );
  }
  return insidePolygon(px, py, pts) ? -d : d;
}

function transform(pts, dx, dy, scale, rot) {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const out = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i] * scale;
    const y = pts[i + 1] * scale;
    out[i] = x * cos - y * sin + dx;
    out[i + 1] = x * sin + y * cos + dy;
  }
  return out;
}

// Great-white-ish shark, nose to the upper-left, tail sweeping lower-right —
// an homage to the neon ASCII shark hero (reference image 1).
const SHARK = [
  0.02, 0.3, 0.12, 0.22, 0.34, 0.16, 0.44, 0.02, 0.5, 0.17, 0.62, 0.22,
  0.82, 0.38, 0.97, 0.3, 0.86, 0.46, 0.97, 0.6, 0.8, 0.48, 0.58, 0.52,
  0.48, 0.56, 0.4, 0.72, 0.34, 0.54, 0.22, 0.48, 0.08, 0.4,
];

// Hammerhead with the classic T-head, for the "TO REIGN" scene (reference
// image 2).
const HAMMERHEAD = [
  0.5, 0.16, 0.34, 0.12, 0.24, 0.05, 0.2, 0.14, 0.26, 0.24, 0.36, 0.26,
  0.42, 0.34, 0.38, 0.52, 0.46, 0.74, 0.52, 0.94, 0.58, 0.72, 0.6, 0.5,
  0.58, 0.34, 0.66, 0.26, 0.76, 0.24, 0.82, 0.14, 0.78, 0.05, 0.66, 0.12,
];

// Small schooling fish — drifting accents around the hero.
const FISH = [
  0.05, 0.5, 0.25, 0.35, 0.55, 0.35, 0.75, 0.5, 0.55, 0.65, 0.25, 0.65,
  0.28, 0.3, 0.28, 0.7,
];

function pad(pts, name) {
  // Normalize to the unit square with a margin so transforms stay in range.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i]);
    maxX = Math.max(maxX, pts[i]);
    minY = Math.min(minY, pts[i + 1]);
    maxY = Math.max(maxY, pts[i + 1]);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const out = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    out[i] = (pts[i] - minX) / w;
    out[i + 1] = (pts[i + 1] - minY) / h;
  }
  return { points: out, name };
}

export function shape(name, dx = 0, dy = 0, scale = 1, rot = 0) {
  const src = { shark: SHARK, hammerhead: HAMMERHEAD, fish: FISH }[name];
  if (!src) throw new Error(`unknown shape ${name}`);
  return transform(src, dx, dy, scale, rot);
}

export function shapesSDF(px, py, list) {
  let d = Infinity;
  for (const { points, dx, dy, scale, rot } of list) {
    const [tx, ty] = toLocal(px, py, dx, dy, scale, rot);
    const sd = polygonSDF(tx, ty, points);
    d = Math.min(d, sd * scale);
  }
  return d;
}

function toLocal(px, py, dx, dy, scale, rot) {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const x = px - dx;
  const y = py - dy;
  return [(x * cos - y * sin) / scale, (x * sin + y * cos) / scale];
}

export const SHAPES = ['shark', 'hammerhead', 'fish'].map((n) => pad(
  { shark: SHARK, hammerhead: HAMMERHEAD, fish: FISH }[n],
  n,
));
