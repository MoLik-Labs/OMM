import test from "node:test";
import assert from "node:assert/strict";

test("controller renders on input, owns one animation, and stops work when hidden or paused", async () => {
  class Element extends EventTarget {
    value = "";
    textContent = "";
    dataset = {};
    attributes = new Map();
    setAttribute(key, value) {
      this.attributes.set(key, value);
    }
    getAttribute(key) {
      return this.attributes.get(key);
    }
  }
  const selectors = [
    "phase",
    "cycles",
    "play",
    "phase-value",
    "cycles-value",
    "gain",
    "state",
    "wave-a",
    "wave-b",
    "wave-sum",
    "reset",
  ];
  const elements = new Map(selectors.map((id) => ["#" + id, new Element()]));
  const phase = elements.get("#phase");
  phase.value = "0";
  const cycles = elements.get("#cycles");
  cycles.value = "2";
  const preset = new Element();
  preset.dataset.phase = "180";
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: (selector) => elements.get(selector) ?? null,
    querySelectorAll: () => [preset],
  });
  const window = new EventTarget();
  const media = Object.assign(new EventTarget(), { matches: true });
  const callbacks = new Map();
  let next = 0;
  const globals = {
    document,
    window,
    matchMedia: () => media,
    requestAnimationFrame: (callback) => {
      callbacks.set(++next, callback);
      return next;
    },
    cancelAnimationFrame: (id) => callbacks.delete(id),
  };
  const previous = new Map(
    Object.keys(globals).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, value });
    await import("../dist/main.js");
    const click = (id) =>
      elements.get("#" + id).dispatchEvent(new Event("click"));
    const paint = (now) => {
      const [id, callback] = callbacks.entries().next().value;
      callbacks.delete(id);
      callback(now);
    };
    assert.equal(
      callbacks.size,
      0,
      "motion must be opt-in, including reduced-motion devices",
    );
    assert.equal(elements.get("#gain").textContent, "100%");
    preset.dispatchEvent(new Event("click"));
    assert.equal(elements.get("#gain").textContent, "0%");
    assert.equal(phase.value, "180");
    phase.value = "90";
    phase.dispatchEvent(new Event("input"));
    assert.equal(elements.get("#gain").textContent, "71%");
    click("play");
    assert.equal(callbacks.size, 1);
    window.dispatchEvent(new Event("pageshow"));
    assert.equal(callbacks.size, 1, "no duplicate frame loops");
    paint(100);
    paint(160);
    assert.equal(callbacks.size, 1);
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(callbacks.size, 0);
    document.hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(callbacks.size, 1);
    media.dispatchEvent(new Event("change"));
    assert.equal(
      callbacks.size,
      0,
      "enabling reduced motion pauses the simulation",
    );
    assert.equal(elements.get("#play").getAttribute("aria-pressed"), "false");
    click("play");
    window.dispatchEvent(new Event("pagehide"));
    assert.equal(callbacks.size, 0);
    window.dispatchEvent(new Event("pageshow"));
    assert.equal(callbacks.size, 1);
    click("play");
    assert.equal(callbacks.size, 0);
    window.dispatchEvent(new Event("pageshow"));
    assert.equal(callbacks.size, 0, "paused work stays paused");
    cycles.value = "4";
    click("reset");
    assert.equal(cycles.value, "2");
    assert.equal(phase.value, "0");
    assert.equal(elements.get("#gain").textContent, "100%");
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
