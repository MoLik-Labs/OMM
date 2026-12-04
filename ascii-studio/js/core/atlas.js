// Glyph atlas: render every charset glyph once into an offscreen canvas.
// WebGPU uploads it as a texture; the Canvas2D backend draws from the same
// source canvas. Chars live in a row-major grid of ATLAS_COLS columns.

const ATLAS_COLS = 16;
const FONT_STACK =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const _cache = new Map();

export function buildAtlas(fontSizePx, ramps) {
  const key = ramps.map((r) => r.length + ':' + r).join('\u0001');
  const cacheKey = fontSizePx + '|' + key;
  if (_cache.has(cacheKey)) return _cache.get(cacheKey);

  const seen = new Set([' ']);
  for (const ramp of ramps) for (const ch of ramp) seen.add(ch);
  const chars = [...seen];
  const rows = Math.ceil(chars.length / ATLAS_COLS);
  const cell = Math.ceil(fontSizePx * 1.5);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = `${fontSizePx}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  chars.forEach((ch, i) => {
    const cx = (i % ATLAS_COLS) * cell + cell / 2;
    const cy = Math.floor(i / ATLAS_COLS) * cell + cell / 2;
    ctx.fillText(ch, cx, cy);
  });
  const atlas = {
    canvas,
    chars,
    cols: ATLAS_COLS,
    rows,
    cell,
    font: `${fontSizePx}px ${FONT_STACK}`,
    fontSizePx,
    index: new Map(chars.map((c, i) => [c, i])),
  };
  _cache.set(cacheKey, atlas);
  return atlas;
}

export function atlasIndex(atlas, char) {
  return atlas.index.get(char) ?? atlas.index.get(' ') ?? 0;
}

export { ATLAS_COLS };
