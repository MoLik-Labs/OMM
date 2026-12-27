/** Two ideal, equal-amplitude traveling waves in a linear medium. Not quantum physics. */
export interface WaveParameters {
  readonly phase: number;
  readonly cycles: number;
}
export interface Sample {
  readonly a: number;
  readonly b: number;
  readonly sum: number;
}
export const TAU = 2 * Math.PI;
export function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
export function parameters(phase: number, cycles: number): WaveParameters {
  return {
    phase: Math.max(0, Math.min(TAU, finite(phase, 0))),
    cycles: Math.max(1, Math.min(4, finite(cycles, 2))),
  };
}
/** Each input has amplitude 0.5; the largest possible resultant amplitude is 1. */
export function sample(x: number, time: number, wave: WaveParameters): Sample {
  const angle = TAU * (wave.cycles * x - time * 0.22);
  const a = 0.5 * Math.sin(angle);
  const b = 0.5 * Math.sin(angle + wave.phase);
  return { a, b, sum: a + b };
}
export function amplitude(phase: number): number {
  return Math.abs(Math.cos(phase / 2));
}
export function interference(phase: number): string {
  const value = amplitude(phase);
  if (value > 0.999) return "Constructive interference";
  if (value < 0.001) return "Destructive interference";
  return "Partial interference";
}
export function pathFor(
  channel: keyof Sample,
  time: number,
  wave: WaveParameters,
): string {
  const points: string[] = [];
  // Fixed sample count bounds DOM work independently of screen size and time.
  for (let index = 0; index <= 192; index++) {
    const x = index / 192;
    const y = 100 - sample(x, time, wave)[channel] * 72;
    points.push(`${index ? "L" : "M"}${(x * 960).toFixed(2)},${y.toFixed(2)}`);
  }
  return points.join(" ");
}
