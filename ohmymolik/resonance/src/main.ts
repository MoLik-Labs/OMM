import {
  amplitude,
  interference,
  parameters,
  pathFor,
  TAU,
} from "./physics.js";

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Resonance element missing: ${selector}`);
  return element;
}
const phase = required<HTMLInputElement>("#phase");
const cycles = required<HTMLInputElement>("#cycles");
const play = required<HTMLButtonElement>("#play");
const phaseLabel = required<HTMLOutputElement>("#phase-value");
const cyclesLabel = required<HTMLOutputElement>("#cycles-value");
const gain = required<HTMLElement>("#gain");
const state = required<HTMLElement>("#state");
const paths = {
  a: required<SVGPathElement>("#wave-a"),
  b: required<SVGPathElement>("#wave-b"),
  sum: required<SVGPathElement>("#wave-sum"),
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let playing = false;
let time = 0;
let frame: number | null = null;
let previous: number | null = null;
let lastPaint = 0;
let wave = parameters(0, 2);
function draw(): void {
  for (const channel of ["a", "b", "sum"] as const)
    paths[channel].setAttribute("d", pathFor(channel, time, wave));
}
function cancel(): void {
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  previous = null;
}
function tick(now: number): void {
  frame = null;
  if (!playing || document.hidden) return;
  if (previous !== null) time += Math.min((now - previous) / 1000, 0.1);
  previous = now;
  if (now - lastPaint >= 1000 / 30) {
    draw();
    lastPaint = now;
  }
  frame = requestAnimationFrame(tick);
}
function schedule(): void {
  if (playing && !document.hidden && frame === null)
    frame = requestAnimationFrame(tick);
}
function setPlaying(value: boolean): void {
  playing = value;
  play.textContent = playing ? "Pause waves" : "Play waves";
  play.setAttribute("aria-pressed", String(playing));
  if (playing) schedule();
  else cancel();
}
function update(): void {
  wave = parameters((Number(phase.value) * TAU) / 360, Number(cycles.value));
  phaseLabel.value = `${Math.round((wave.phase / Math.PI) * 100) / 100}π`;
  cyclesLabel.value = wave.cycles.toFixed(1);
  phase.setAttribute("aria-valuetext", `${phase.value} degrees`);
  gain.textContent = `${Math.round(amplitude(wave.phase) * 100)}%`;
  state.textContent = interference(wave.phase);
  draw();
}
phase.addEventListener("input", update);
cycles.addEventListener("input", update);
play.addEventListener("click", () => setPlaying(!playing));
for (const preset of document.querySelectorAll<HTMLButtonElement>(
  "[data-phase]",
))
  preset.addEventListener("click", () => {
    phase.value = preset.dataset.phase ?? "0";
    update();
  });
required<HTMLButtonElement>("#reset").addEventListener("click", () => {
  phase.value = "0";
  cycles.value = "2";
  time = 0;
  setPlaying(false);
  update();
});
reduced.addEventListener("change", () => {
  if (reduced.matches) setPlaying(false);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancel();
  else schedule();
});
window.addEventListener("pagehide", cancel);
window.addEventListener("pageshow", schedule);
// Static by default, even without a reduced-motion preference. Animation is opt-in.
setPlaying(false);
update();
