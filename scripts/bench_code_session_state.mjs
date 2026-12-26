// Reproducible, dependency-free state-access microbenchmark. No network/providers.
// Usage: node scripts/bench_code_session_state.mjs BEFORE_FILE [AFTER_FILE]
// Measures five read-only control/receipt checks per simulated cycle, not DOM,
// inference latency, uploads, persistence writes, or end-to-end throughput.
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import os from "node:os";
import vm from "node:vm";
const [
  beforePath,
  afterPath = "src/oh_my_molik/api/admin_static/code_session_state.js",
] = process.argv.slice(2);
if (!beforePath)
  throw new Error("Pass the baseline source file as the first argument.");
function load(source) {
  const context = vm.createContext({ window: {} });
  vm.runInContext(source, context);
  return context.window.OmmCodeSessionState.create(() => ({
    getItem: () => null,
    setItem() {},
    removeItem() {},
  }));
}
const before = load(await readFile(beforePath, "utf8")),
  after = load(await readFile(afterPath, "utf8"));
const rounds = 7,
  cycles = 200,
  checks = 5;
console.log(
  JSON.stringify({
    node: process.version,
    platform: process.platform,
    cpu: os.cpus()[0]?.model,
    rounds,
    cycles,
    checks,
    note: "Serial synthetic state-access measurements only. No DOM, model, disk or service-load claim.",
  }),
);
for (const characters of [8192, 65536, 800000]) {
  const value = {
    draft: "x".repeat(characters),
    pending: { operation_id: "bench-operation", text: "held command" },
  };
  before.write("a", value);
  after.write("a", value);
  let checksum = 0;
  function baseline() {
    for (let i = 0; i < cycles; i++)
      for (let j = 0; j < checks; j++) {
        const state = before.read("a");
        checksum +=
          Number(!!state.pending) +
          Number(state.pending?.operation_id === "bench-operation");
      }
  }
  function optimized() {
    for (let i = 0; i < cycles; i++)
      for (let j = 0; j < checks; j++) {
        const state = after.summary("a");
        checksum +=
          Number(state.hasPending) +
          Number(state.operationId === "bench-operation");
      }
  }
  baseline();
  optimized();
  const old = [],
    fresh = [];
  for (let round = 0; round < rounds; round++) {
    let started = performance.now();
    baseline();
    old.push(performance.now() - started);
    started = performance.now();
    optimized();
    fresh.push(performance.now() - started);
  }
  const median = (list) =>
    [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const range = (list) => ({
    median_ms: +median(list).toFixed(3),
    min_ms: +Math.min(...list).toFixed(3),
    max_ms: +Math.max(...list).toFixed(3),
  });
  console.log(
    JSON.stringify({
      draft_characters: characters,
      baseline: range(old),
      cached_metadata: range(fresh),
      ratio: +(median(old) / median(fresh)).toFixed(1),
      checksum,
    }),
  );
}
