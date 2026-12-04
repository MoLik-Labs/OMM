// ASCII STUDIO — view switching + engine lifecycle + the chrome around the
// engine: boot sequence, HUD (backend · grid · fps), keyboard shortcuts and
// pause-on-hidden. Scenes get a live WebGPU (fallback Canvas2D) glyph
// engine; tools are DOM-driven except the shader playground.

import { AsciiEngine, REDUCED_MOTION } from './core/engine.js';
import { abyssFrame } from './scenes/abyss.js';
import { reignFrame } from './scenes/reign.js';
import { halftoneFrame, halftoneControls } from './scenes/halftone.js';
import { mountImage2Ascii } from './tools/image2ascii.js';
import { mountPfp } from './tools/pfp.js';
import { mountBanner } from './tools/textbanner.js';
import { mountShaderPlay } from './tools/shaderplay.js';

const VIEWS = ['abyss', 'reign', 'halftone', 'image', 'pfp', 'banner', 'shader'];
const SCENES = { abyss: abyssFrame, reign: reignFrame, halftone: halftoneFrame };

const state = new Map(); // view -> {engine?, stop?, mounted?, resume?}
let activeView = null;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function section(id) {
  return $(`section[data-view="${id}"]`);
}

async function ensureEngine(id, canvas, fontSize = 15) {
  const entry = state.get(id);
  if (entry.engine) {
    if (!section(id).hidden) entry.engine.resize();
    return entry.engine;
  }
  const engine = new AsciiEngine(canvas, { fontSize });
  await engine.init();
  engine.attachPointer();
  entry.engine = engine;
  const badge = $('#backend-badge');
  if (badge) badge.textContent = `renderer: ${engine.backendName}`;
  window.addEventListener('resize', () => {
    if (!section(id).hidden) engine.resize();
  });
  return engine;
}

function startScene(id) {
  const entry = state.get(id);
  if (!entry.engine || entry.stop) return;
  const { engine } = entry;
  entry.stop = engine.start((g, t) => SCENES[id](engine, g, t));
}

function stopScene(id) {
  const entry = state.get(id);
  if (entry?.stop) {
    entry.stop();
    entry.stop = null;
  }
}

async function activate(id) {
  for (const v of VIEWS) {
    section(v).hidden = v !== id;
  }
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === id));

  const entry = state.get(id) ?? {};
  state.set(id, entry);
  activeView = id;

  if (SCENES[id]) {
    const canvas = section(id).querySelector('canvas');
    await ensureEngine(id, canvas, id === 'abyss' ? 16 : 15);
    startScene(id);
    return;
  }
  if (id === 'shader') {
    const canvas = section(id).querySelector('canvas');
    const engine = await ensureEngine(id, canvas, 15);
    if (!entry.mounted) {
      const originalStart = engine.start.bind(engine);
      mountShaderPlay(engine, canvas, section(id).querySelector('.shader-mount'), (cb) => {
        const resume = () => {
          entry.stop = originalStart((g, t) => cb(g, t));
        };
        resume();
        entry.resume = resume;
      });
      entry.mounted = true;
    } else if (entry.resume && !entry.stop) {
      entry.resume();
    }
    return;
  }
  if (!entry.mounted) {
    if (id === 'image') mountImage2Ascii(section(id));
    if (id === 'pfp') mountPfp(section(id));
    if (id === 'banner') mountBanner(section(id));
    entry.mounted = true;
  }
}

// ── boot sequence ────────────────────────────────────────────
const BOOT_FRAMES = ['▖▘▝▗', '▘▝▗▖', '▝▗▖▘', '▗▖▘▝'];

function runBoot() {
  const boot = $('#boot');
  if (!boot) return;
  const art = $('#boot-art');
  let timer = 0;
  if (!REDUCED_MOTION && art) {
    let i = 0;
    timer = setInterval(() => {
      art.textContent = BOOT_FRAMES[++i % BOOT_FRAMES.length];
    }, 110);
  }
  const finish = () => {
    clearInterval(timer);
    boot.classList.add('done');
    setTimeout(() => boot.remove(), 700);
  };
  // safety net: never trap the user behind the curtain
  setTimeout(finish, 6000);
  return finish;
}

// ── HUD ──────────────────────────────────────────────────────
function runHud() {
  const hud = $('#hud');
  if (!hud) return;
  const paint = () => {
    const entry = state.get(activeView);
    const e = entry?.engine;
    if (e && (SCENES[activeView] !== undefined || activeView === 'shader')) {
      hud.textContent =
        `${e.backendName} · ${e.cols}×${e.rows} cells · ${Math.round(e.fps)} fps`;
      hud.classList.add('on');
    } else {
      hud.classList.remove('on');
    }
  };
  setInterval(paint, 500);
}

// ── wiring ───────────────────────────────────────────────────
async function boot() {
  const finishBoot = runBoot();
  $$('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (activeView && activeView !== btn.dataset.view) stopScene(activeView);
      activate(btn.dataset.view);
    });
  });
  $('#halftone-swap')?.addEventListener('click', () => {
    halftoneControls().swapped = !halftoneControls().swapped;
  });
  $('#halftone-density')?.addEventListener('input', (e) => {
    halftoneControls().density = +e.target.value / 100;
  });
  // keyboard: 1..7 switch views (ignored while typing in tool inputs)
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= VIEWS.length) {
      if (activeView && activeView !== VIEWS[n - 1]) stopScene(activeView);
      activate(VIEWS[n - 1]);
    }
  });
  // pause the loops while the tab is hidden
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (activeView) stopScene(activeView);
    } else if (activeView) {
      activate(activeView);
    }
  });
  await activate('abyss');
  // let the first frames land, then lift the curtain
  requestAnimationFrame(() => setTimeout(finishBoot, 350));
  runHud();
}

boot();
