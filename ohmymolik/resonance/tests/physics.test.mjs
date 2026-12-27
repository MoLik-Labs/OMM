import test from "node:test";
import assert from "node:assert/strict";
import {
  amplitude,
  interference,
  parameters,
  pathFor,
  sample,
  TAU,
} from "../dist/physics.js";
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-10);
test("in-phase waves reinforce and opposite waves cancel across space and time", () => {
  for (let i = 0; i < 100; i++) {
    const x = i / 99;
    const t = i * 0.17;
    const inPhase = sample(x, t, parameters(0, 2));
    close(inPhase.sum, inPhase.a * 2);
    close(sample(x, t, parameters(Math.PI, 2)).sum, 0);
    close(sample(x, t, parameters(TAU, 2)).sum, inPhase.sum);
  }
});
test("amplitude follows the superposition identity, not summed intensities", () => {
  close(amplitude(0), 1);
  close(amplitude(Math.PI / 2), Math.SQRT1_2);
  close(amplitude(Math.PI), 0);
  close(amplitude(TAU), 1);
  for (let i = 0; i <= 360; i++) {
    const wave = parameters((i * Math.PI) / 180, 3);
    const x = 0.27;
    const t = 1.9;
    close(
      sample(x, t, wave).sum,
      Math.cos(wave.phase / 2) *
        Math.sin(TAU * (wave.cycles * x - t * 0.22) + wave.phase / 2),
    );
  }
});
test("UI parameters are finite and bounded", () => {
  assert.deepEqual(parameters(NaN, Infinity), { phase: 0, cycles: 2 });
  assert.deepEqual(parameters(-99, -1), { phase: 0, cycles: 1 });
  assert.deepEqual(parameters(999, 999), { phase: TAU, cycles: 4 });
});
test("paths stay bounded, finite and fixed-size", () => {
  for (const phase of [0, Math.PI, TAU]) {
    for (const channel of ["a", "b", "sum"]) {
      const path = pathFor(channel, 10000, parameters(phase, 4));
      assert.equal(path.split(" ").length, 193);
      assert.ok(!/NaN|Infinity/.test(path));
      for (const point of path.split(" ")) {
        const [x, y] = point.slice(1).split(",").map(Number);
        assert.ok(x >= 0 && x <= 960 && y >= 28 && y <= 172);
      }
    }
  }
});
test("plain-language interference states match physics", () => {
  assert.equal(interference(0), "Constructive interference");
  assert.equal(interference(Math.PI), "Destructive interference");
  assert.equal(interference(Math.PI / 2), "Partial interference");
});

test("standalone favicon stays synchronized with the original vector mark", async () => {
  const { readFile } = await import("node:fs/promises");
  const standalone = await readFile(
    new URL("../mark.svg", import.meta.url),
    "utf8",
  );
  const canonical = await readFile(
    new URL("../../brand/resonance-mark.svg", import.meta.url),
    "utf8",
  );
  assert.equal(standalone, canonical);
});
