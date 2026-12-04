// WebGPU backend — two instanced draw calls per frame over one shared
// per-cell storage buffer (u32 char, u32 rgba color, f32 glow; 12 B/cell):
//   1. glow pass: additive radial sprites behind bright cells
//   2. glyph pass: alpha-blended atlas samples per cell
// Grid data comes straight from AsciiEngine's arrays.

const CELL_WORDS = 3; // u32 units per cell record

const SHADER = /* wgsl */ `
struct Uni {
  cols: u32,
  rows: u32,
  cellW: f32,
  cellH: f32,
  atlasCols: f32,
  atlasRows: f32,
  view: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> uni: Uni;
@group(0) @binding(1) var<storage, read> cells: array<u32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var atlasTex: texture_2d<f32>;
@group(0) @binding(4) var glowTex: texture_2d<f32>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) glow: f32,
};

fn record(i: u32) -> vec3<u32> {
  let base = i * ${CELL_WORDS}u;
  return vec3<u32>(cells[base], cells[base + 1u], cells[base + 2u]);
}

@vertex
fn vsGlow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let rec = record(ii);
  let g = f32(rec.z);
  let cellWH = vec2f(uni.cellW, uni.cellH);
  let grow = 1.0 + g * 5.5;
  let size = cellWH * vec2f(grow);
  let origin = vec2f(f32(ii % uni.cols), f32(ii / uni.cols)) * cellWH - (size - cellWH) * 0.5;
  var quad = array<vec2f, 6>(
    vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
    vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let q = quad[vi % 6u];
  return VOut(project(origin, size, q), q, vec4f(0.0), g);
}

@vertex
fn vsGlyph(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let rec = record(ii);
  let cellWH = vec2f(uni.cellW, uni.cellH);
  let origin = vec2f(f32(ii % uni.cols), f32(ii / uni.cols)) * cellWH;
  var quad = array<vec2f, 6>(
    vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
    vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let q = quad[vi % 6u];
  let ac = vec2f(f32(rec.x % u32(uni.atlasCols)), f32(rec.x / u32(uni.atlasCols)));
  let uv = (ac + vec2f(q.x, 1.0 - q.y)) / vec2f(uni.atlasCols, uni.atlasRows);
  return VOut(project(origin, cellWH, q), uv, unpack4x8unorm(rec.y), 0.0);
}

@fragment
fn fsGlow(in: VOut) -> @location(0) vec4f {
  if (in.glow < 0.18) { return vec4f(0.0); }
  let g = textureSample(glowTex, samp, in.uv);
  let a = g.a * in.glow;
  return vec4f(g.rgb * a, a);
}

@fragment
fn fsGlyph(in: VOut) -> @location(0) vec4f {
  let a = textureSample(atlasTex, samp, in.uv).a;
  if (a < 0.004) { discard; }
  return vec4f(in.color.rgb * a, a);
}
`;

const GLOW_SIZE = 64;

function makeGlowTexture(device) {
  const c = document.createElement('canvas');
  c.width = c.height = GLOW_SIZE;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.35, 'rgba(150,205,255,0.35)');
  g.addColorStop(1, 'rgba(90,150,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  const tex = device.createTexture({
    size: [GLOW_SIZE, GLOW_SIZE, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.copyExternalImageToTexture(
    { source: c },
    { texture: tex },
    [GLOW_SIZE, GLOW_SIZE],
  );
  return tex;
}

const ADD_BLEND = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
};

const MAX_CELLS = 65536;

export class WebGPUBackend {
  constructor(canvas, atlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    this.view = new Float32Array(16);
  }

  async init() {
    // Everything that can throw happens BEFORE the canvas is bound to the
    // 'webgpu' context — once bound, a Canvas2D fallback cannot take over.
    if (!navigator.gpu) throw new Error('no webgpu');
    this.adapter = await navigator.gpu.requestAdapter();
    if (!this.adapter) throw new Error('no adapter');
    this.device = await this.adapter.requestDevice();
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.glowTex = makeGlowTexture(this.device);

    this.atlasTex = this.device.createTexture({
      size: [this.atlas.canvas.width, this.atlas.canvas.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.device.queue.copyExternalImageToTexture(
      { source: this.atlas.canvas },
      { texture: this.atlasTex },
      [this.atlas.canvas.width, this.atlas.canvas.height],
    );

    this.sampler = this.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.module = this.device.createShaderModule({ code: SHADER });
    this.module.getCompilationInfo?.().then((info) => {
      for (const msg of info.messages) {
        if (msg.type === 'error') console.error('[webgpu shader]', msg.message, msg.lineNum);
      }
    });
    this.device.addEventListener?.('uncapturederror', (e) => {
      console.error('[webgpu]', e.error?.message ?? e.error);
    });
    this.buffers = {
      uni: this.device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      cells: this.device.createBuffer({
        size: 4 * CELL_WORDS * MAX_CELLS,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    };
    this.bindLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.bindLayout] });
    this.glowPipe = this.device.createRenderPipeline({
      layout,
      vertex: { module: this.module, entryPoint: 'vsGlow' },
      fragment: { module: this.module, entryPoint: 'fsGlow', targets: [{ format: this.format, blend: ADD_BLEND }] },
      primitive: { topology: 'triangle-list' },
    });
    this.glyphPipe = this.device.createRenderPipeline({
      layout,
      vertex: { module: this.module, entryPoint: 'vsGlyph' },
      fragment: { module: this.module, entryPoint: 'fsGlyph', targets: [{ format: this.format, blend: ADD_BLEND }] },
      primitive: { topology: 'triangle-list' },
    });

    // Last step: claim the canvas context now that nothing else can fail.
    this.ctx = this.canvas.getContext('webgpu');
    if (!this.ctx) throw new Error('no webgpu context');
  }

  resize(cols, rows, cellW, cellH, dpr) {
    this.cols = cols;
    this.rows = rows;
    this.cellW = cellW;
    this.cellH = cellH;
    this.dpr = dpr;
    ortho(this.view, this.canvas.width, this.canvas.height);
    this.ctx.configure({
      device: this.device,
      format: this.format,
      alphaMode: 'opaque',
    });
  }

  render(grid, cols, rows, cellW, cellH) {
    const { device } = this;
    const n = cols * rows;
    if (n > MAX_CELLS) return;
    const { char, color, glow } = grid;
    const packed = new Uint32Array(n * CELL_WORDS);
    for (let i = 0, j = 0; i < n; i++, j += CELL_WORDS) {
      packed[j] = char[i];
      packed[j + 1] = color[i];
    }
    {
      const f = new Float32Array(packed.buffer);
      for (let i = 0; i < n; i++) f[i * CELL_WORDS + 2] = glow[i];
    }
    device.queue.writeBuffer(this.buffers.cells, 0, packed.buffer, 0, n * CELL_WORDS * 4);

    const uni = new ArrayBuffer(96);
    new Uint32Array(uni, 0, 2).set([cols, rows]);
    const f = new Float32Array(uni, 8, 22);
    f[0] = cellW;
    f[1] = cellH;
    f[2] = this.atlas.cols;
    f[3] = this.atlas.rows;
    // WGSL struct: the mat4x4 lands at byte 32 (roundUp(16, 24)).
    f.set(this.view, 8);
    device.queue.writeBuffer(this.buffers.uni, 0, uni);

    const bind = device.createBindGroup({
      layout: this.bindLayout,
      entries: [
        { binding: 0, resource: { buffer: this.buffers.uni } },
        { binding: 1, resource: { buffer: this.buffers.cells } },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: this.atlasTex.createView() },
        { binding: 4, resource: this.glowTex.createView() },
      ],
    });

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.ctx.getCurrentTexture().createView(),
        clearValue: { r: 0.012, g: 0.03, b: 0.058, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.setBindGroup(0, bind);
    pass.setPipeline(this.glowPipe);
    pass.draw(6, n);
    pass.setPipeline(this.glyphPipe);
    pass.draw(6, n);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  destroy() {
    try {
      this.device?.destroy?.();
    } catch {
      /* device may already be lost */
    }
  }
}

// Column-major ortho mapping pixels → clip with Y down (canvas convention).
function ortho(m, w, h) {
  m.fill(0);
  m[0] = 2 / w;
  m[5] = -2 / h;
  m[12] = -1;
  m[13] = 1;
  m[15] = 1;
}
