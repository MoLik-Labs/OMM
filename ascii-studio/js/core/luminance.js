// Luminance + tone helpers. BT.709 weights on sRGB-linearized channels,
// with a 256-entry linearization LUT (technique shared by the Glyph engine
// reference in Codeptor/ascii-shader-tsx).

const SRGB_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

// ImageData-like {data, width, height} → Float32Array of brightness [0,1].
export function luminanceField(image) {
  const { data, width, height } = image;
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] =
      0.2126 * SRGB_LUT[data[p]] +
      0.7152 * SRGB_LUT[data[p + 1]] +
      0.0722 * SRGB_LUT[data[p + 2]];
  }
  return out;
}

// Per-cell RGB (0..1 floats) for full-color mode.
export function colorField(image) {
  const { data, width, height } = image;
  const out = new Float32Array(width * height * 3);
  for (let i = 0, p = 0, q = 0; i < width * height; i++, p += 4, q += 3) {
    out[q] = data[p] / 255;
    out[q + 1] = data[p + 1] / 255;
    out[q + 2] = data[p + 2] / 255;
  }
  return out;
}

// Contrast/brightness around 0.5 pivot, then clamp.
export function tone(bright, contrast = 1, brightness = 0, invert = false) {
  let v = (bright - 0.5) * contrast + 0.5 + brightness;
  v = v < 0 ? 0 : v > 1 ? 1 : v;
  return invert ? 1 - v : v;
}
