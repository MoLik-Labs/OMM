import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const source = await readFile(
  "src/oh_my_molik/api/admin_static/code_session_state.js",
  "utf8",
);
function create(storage, onParse = () => {}) {
  const context = vm.createContext({
    window: {},
    JSON: {
      parse(text) {
        onParse();
        return JSON.parse(text);
      },
      stringify: JSON.stringify,
    },
  });
  vm.runInContext(source, context);
  return context.window.OmmCodeSessionState.create(() => storage());
}
const plain = (value) => JSON.parse(JSON.stringify(value));
function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}
test("blocked storage retains drafts and pending Send commands in this page", () => {
  const store = create(() => {
    throw new Error("blocked");
  });
  assert.deepEqual(plain(store.read("a")), {});
  assert.equal(store.volatile, true);
  store.write("a", {
    draft: "Build this",
    pending: { operation_id: "same-operation", text: "Build this" },
  });
  assert.equal(store.read("a").pending.text, "Build this");
  assert.equal(store.read("a").pending.operation_id, "same-operation");
  const state = store.read("a");
  delete state.pending;
  state.draft = "";
  store.write("a", state);
  assert.deepEqual(plain(store.read("a")), { draft: "" });
});
test("quota failure cannot replace a newer draft or resurrect an accepted command", () => {
  const storage = memoryStorage();
  const store = create(() => storage);
  store.write("a", { draft: "old", pending: { operation_id: "accepted" } });
  storage.setItem = () => {
    throw new Error("quota");
  };
  store.write("a", { draft: "new draft" });
  assert.equal(store.read("a").draft, "new draft");
  assert.equal(store.read("a").pending, undefined);
  assert.equal(storage.getItem("fcc.code.a"), null);
  assert.equal(store.volatile, true);
});
test("healthy storage restores across page instances using existing compatibility keys", () => {
  const storage = memoryStorage(),
    first = create(() => storage);
  first.write("a", { draft: "First", pending: { operation_id: "retry" } });
  const second = create(() => storage);
  assert.equal(second.read("a").draft, "First");
  assert.equal(second.read("a").pending.operation_id, "retry");
  assert.equal(second.volatile, false);
  assert.deepEqual(plain(second.read("b")), {});
  second.write("b", { draft: "Separate" });
  assert.equal(second.read("a").draft, "First");
});
test("read snapshots and writes are isolated from caller mutation", () => {
  const storage = memoryStorage(),
    store = create(() => storage);
  const value = { draft: "Safe", pending: { operation_id: "original" } };
  store.write("a", value);
  value.pending.operation_id = "mutated";
  const read = store.read("a");
  read.pending.operation_id = "also mutated";
  assert.equal(store.read("a").pending.operation_id, "original");
});
test("corrupt and non-object persisted data fail safely without preventing later writes", () => {
  for (const value of ["{", "null", "42", "true", '"text"', "[]"]) {
    const storage = memoryStorage();
    storage.setItem("fcc.code.a", value);
    const store = create(() => storage);
    assert.deepEqual(plain(store.read("a")), {});
    store.write("a", { draft: "Recovered" });
    assert.equal(store.read("a").draft, "Recovered");
  }
});
test("a failed read is not replaced by old storage when access returns", () => {
  const storage = memoryStorage();
  storage.setItem("fcc.code.a", JSON.stringify({ draft: "stale" }));
  let blocked = true;
  const store = create(() => {
    if (blocked) throw new Error("blocked");
    return storage;
  });
  store.read("a");
  store.write("a", { draft: "new" });
  blocked = false;
  assert.equal(store.read("a").draft, "new");
  store.write("a", { draft: "newest" });
  assert.equal(JSON.parse(storage.getItem("fcc.code.a")).draft, "newest");
});

test("metadata is immutable, contains no draft text and invalidates after every write", () => {
  const store = create(() => memoryStorage());
  assert.deepEqual(plain(store.summary("a")), {
    hasPending: false,
    operationId: null,
  });
  store.write("a", {
    draft: "private draft",
    pending: { operation_id: "one", text: "private command" },
  });
  const summary = store.summary("a");
  assert.deepEqual(plain(summary), { hasPending: true, operationId: "one" });
  assert.ok(Object.isFrozen(summary));
  assert.equal(store.summary("a"), summary);
  assert.throws(() => {
    summary.operationId = "changed";
  }, TypeError);
  store.write("a", { draft: "next" });
  assert.deepEqual(plain(store.summary("a")), {
    hasPending: false,
    operationId: null,
  });
  assert.equal(summary.operationId, "one");
});

test("forget removes confirmed-deleted session state without affecting other sessions", () => {
  const storage = memoryStorage(),
    store = create(() => storage);
  store.write("a", {
    draft: "large deleted draft",
    pending: { operation_id: "old" },
  });
  store.write("b", { draft: "other draft" });
  store.summary("a");
  store.forget("a");
  assert.equal(storage.getItem("fcc.code.a"), null);
  assert.deepEqual(plain(store.read("a")), {});
  assert.equal(store.summary("a").hasPending, false);
  assert.equal(create(() => storage).summary("a").hasPending, false);
  assert.equal(store.read("b").draft, "other draft");
});

test("failed deletion keeps a small memory tombstone, never reloads stale pending work", () => {
  const storage = memoryStorage(),
    store = create(() => storage);
  store.write("a", {
    draft: "must not return",
    pending: { operation_id: "stale" },
  });
  storage.removeItem = () => {
    throw new Error("blocked");
  };
  store.forget("a");
  assert.equal(store.volatile, true);
  assert.deepEqual(plain(store.read("a")), {});
  assert.equal(store.summary("a").operationId, null);
  // A stale persisted copy may remain when storage itself rejects removal.
  assert.ok(storage.getItem("fcc.code.a").includes("stale"));
  store.write("a", { draft: "explicit new state" });
  assert.equal(store.read("a").draft, "explicit new state");
});

test("repeated stream/control metadata checks parse each written snapshot at most once", () => {
  let parses = 0;
  const storage = memoryStorage(),
    store = create(
      () => storage,
      () => parses++,
    );
  store.write("a", {
    draft: "x".repeat(800000),
    pending: { operation_id: "current", text: "command" },
  });
  for (let index = 0; index < 1000; index++)
    assert.equal(store.summary("a").operationId, "current");
  assert.equal(parses, 1);
  store.read("a");
  assert.equal(parses, 2);
  store.write("a", { draft: "newer" });
  assert.equal(store.summary("a").hasPending, false);
  assert.equal(parses, 3);
  store.summary("a");
  assert.equal(parses, 3);
});

test("metadata follows serialized state rather than a caller's toJSON or later mutation", () => {
  const storage = memoryStorage(),
    store = create(() => storage);
  store.write("a", {
    pending: { operation_id: "not-saved" },
    toJSON() {
      return { pending: { operation_id: "saved" } };
    },
  });
  assert.equal(store.summary("a").operationId, "saved");
  assert.equal(store.read("a").pending.operation_id, "saved");
});
