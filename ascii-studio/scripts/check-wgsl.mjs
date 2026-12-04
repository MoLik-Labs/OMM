// Offline WGSL validation for the WebGPU backend's shader. Requires the dev
// parser (kept out of the site's zero-dependency runtime):
//   npm i --no-save wgsl_reflect && node scripts/check-wgsl.mjs
// Verifies the program parses and that the uniform struct layout matches the
// byte offsets the JS side writes (the view matrix must land at byte 32).

import { readFileSync, existsSync } from 'node:fs';

const src = readFileSync(new URL('../js/core/webgpu.js', import.meta.url), 'utf8');
const s = src.indexOf('`', src.indexOf('SHADER'));
const e = src.indexOf('`;', s);
let code = src.slice(s + 1, e);
code = code.replaceAll('${CELL_WORDS}', '3');

let WgslReflect;
if (existsSync(new URL('../node_modules/wgsl_reflect/wgsl_reflect.module.js', import.meta.url))) {
  ({ WgslReflect } = await import(
    '../node_modules/wgsl_reflect/wgsl_reflect.module.js'
  ));
} else {
  console.error('wgsl_reflect not installed: npm i --no-save wgsl_reflect');
  process.exit(2);
}

try {
  const r = new WgslReflect(code);
  const fns = r.functions.map((f) => f.name);
  for (const want of ['vsGlow', 'vsGlyph', 'fsGlow', 'fsGlyph']) {
    if (!fns.includes(want)) throw new Error(`missing entry point ${want}`);
  }
  const uni = r.structs.find((x) => x.name === 'Uni');
  const view = uni.members.find((m) => m.name === 'view');
  if (view.offset !== 32) {
    throw new Error(`Uni.view at byte ${view.offset}, JS writes at 32`);
  }
  console.log('wgsl OK — entries:', fns.join(', '), '· Uni.view @', view.offset);
} catch (err) {
  console.error('WGSL check failed:', err.message);
  process.exit(1);
}
