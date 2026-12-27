import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  mkdir,
  symlink,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { DraftStore, limits } from "../dist/store.js";
const fields = {
  title: "A real draft",
  task: "Investigate this change",
  workflow: "debug",
};
const rejects = (promise, status) =>
  assert.rejects(promise, (e) => e.status === status);

test("saved values, lists and retry receipts cannot be mutated by callers", async () => {
  const store = await DraftStore.create(null),
    id = randomUUID();
  const first = await store.save(id, 0, fields);
  assert.equal(first.revision, 1);
  first.task = "mutated";
  const replay = await store.save(id, 0, fields);
  assert.equal(replay.revision, 1);
  assert.equal(replay.task, fields.task);
  replay.task = "mutated twice";
  store.list()[0].title = "mutated list";
  assert.equal(store.get(id).task, fields.task);
  assert.equal(store.get(id).title, fields.title);
  assert.equal("task" in store.list()[0], false);
});
test("concurrent edits serialize and stale changes cannot overwrite accepted content", async () => {
  const store = await DraftStore.create(null),
    id = randomUUID();
  await store.save(id, 0, fields);
  const results = await Promise.allSettled([
    store.save(id, 1, { ...fields, task: "first winner" }),
    store.save(id, 1, { ...fields, task: "stale loser" }),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
  assert.equal(results[1].reason.status, 409);
  assert.equal(store.get(id).task, "first winner");
  assert.equal(
    (await store.save(id, 1, { ...fields, task: "first winner" })).revision,
    2,
  );
  await rejects(store.remove(id, 1), 409);
  await store.remove(id, 2);
  assert.throws(
    () => store.get(id),
    (e) => e.status === 404,
  );
  await rejects(store.save(id, 2, fields), 409);
});
test("invalid fields, identifiers, revisions and capacity are bounded", async () => {
  const store = await DraftStore.create(null),
    id = randomUUID();
  for (const input of [
    null,
    [],
    {},
    { ...fields, title: "" },
    { ...fields, task: "\0" },
    { ...fields, workflow: "run-shell" },
    { ...fields, task: "x".repeat(limits.max_task + 1) },
  ])
    await rejects(store.save(id, 0, input), 400);
  await rejects(store.save("../outside", 0, fields), 400);
  for (const revision of [-1, 0.5, NaN, Infinity, "0", false])
    await rejects(store.save(id, revision, fields), 400);
  for (let i = 0; i < limits.max_drafts; i++)
    await store.save(randomUUID(), 0, fields);
  await rejects(store.save(randomUUID(), 0, fields), 409);
});
test("Unicode drafts persist and reopen from the same private store", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "omm-node-store-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "drafts.json"),
    id = randomUUID();
  const store = await DraftStore.create(file);
  await store.save(id, 0, { ...fields, task: "Vật lý · giao thoa sóng ∿" });
  assert.equal(
    (await DraftStore.create(file)).get(id).task,
    "Vật lý · giao thoa sóng ∿",
  );
  const source = await readFile(file, "utf8");
  assert.ok(source.includes("giao thoa"));
});
test("corrupt or future-version stores fail closed without overwriting data", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "omm-node-corrupt-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "drafts.json");
  for (const text of [
    "{",
    "null",
    "[]",
    '{"schema_version":2,"drafts":[]}',
    '{"schema_version":1,"drafts":[{}]}',
  ]) {
    await writeFile(file, text);
    await assert.rejects(DraftStore.create(file));
    assert.equal(await readFile(file, "utf8"), text);
  }
});
test("failed atomic replacement does not publish a successful in-memory revision", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "omm-node-failure-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "drafts.json"),
    id = randomUUID();
  const store = await DraftStore.create(file);
  await store.save(id, 0, fields);
  await rm(file);
  await mkdir(file);
  await assert.rejects(store.save(id, 1, { ...fields, task: "not committed" }));
  assert.equal(store.get(id).revision, 1);
  assert.equal(store.get(id).task, fields.task);
  await rm(file, { recursive: true });
  assert.equal(
    (await store.save(id, 1, { ...fields, task: "recovered" })).revision,
    2,
  );
});
test(
  "existing symlink stores are refused on systems with no-follow support",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "omm-node-link-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const file = join(dir, "drafts.json"),
      target = join(dir, "target.json");
    await writeFile(target, '{"schema_version":1,"drafts":[]}');
    await symlink(target, file);
    await assert.rejects(DraftStore.create(file));
    assert.equal(
      await readFile(target, "utf8"),
      '{"schema_version":1,"drafts":[]}',
    );
  },
);

test("a burst cannot build an unbounded mutation queue", async () => {
  const store = await DraftStore.create(null);
  const results = await Promise.allSettled(
    Array.from({ length: 100 }, () => store.save(randomUUID(), 0, fields)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 32);
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(rejected.length, 68);
  assert.ok(rejected.every((r) => r.reason.status === 503));
  assert.equal(store.list().length, 32);
  await store.flush();
});
