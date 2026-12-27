import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DraftStore } from "../dist/store.js";
const fields = {
  title: "Vật lý ∿",
  task: "Wave interference",
  workflow: "code",
};
const envelope = (drafts) => ({
  format: "omm.draft-backup",
  schema_version: 1,
  exported_at: new Date().toISOString(),
  drafts,
});

test("portable backups exclude store identity and restore Unicode with new identifiers", async () => {
  const source = await DraftStore.create(null),
    original = randomUUID();
  await source.save(original, 0, fields);
  const backup = source.backup();
  assert.deepEqual(backup.drafts, [fields]);
  assert.ok(!JSON.stringify(backup).includes(original));
  backup.drafts[0].task = "caller mutation";
  assert.equal(source.get(original).task, fields.task);
  const target = await DraftStore.create(null);
  const imported = await target.restore(source.backup());
  assert.equal(imported.length, 1);
  assert.notEqual(imported[0].id, original);
  assert.equal(imported[0].revision, 1);
  await assert.rejects(
    target.save(original, 1, fields),
    (error) => error.status === 409,
  );
  assert.equal(target.get(imported[0].id).task, fields.task);
  imported[0].title = "changed";
  assert.equal(target.list()[0].title, fields.title);
});

test("all entries and envelopes validate before any restored data is published", async () => {
  for (const invalid of [
    null,
    [],
    {},
    envelope([]),
    { ...envelope([fields]), schema_version: 2 },
    { ...envelope([fields]), exported_at: "never" },
    { ...envelope([fields]), token: "not-allowed" },
    envelope([fields, { ...fields, workflow: "execute-shell" }]),
    envelope([fields, { ...fields, token: "not-allowed" }]),
    envelope(Array(33).fill(fields)),
    envelope([{ ...fields, task: "x".repeat(16001) }]),
  ]) {
    const store = await DraftStore.create(null);
    await assert.rejects(
      store.restore(invalid),
      (error) => error.status === 400,
    );
    assert.deepEqual(store.list(), []);
  }
});

test("restore never overwrites existing drafts or duplicates an uncertain successful import", async () => {
  const store = await DraftStore.create(null),
    id = randomUUID();
  await store.save(id, 0, fields);
  await assert.rejects(
    store.restore(envelope([fields])),
    (error) => error.status === 409,
  );
  assert.equal(store.get(id).revision, 1);
  await store.remove(id, 1);
  await store.restore(envelope([fields]));
  const before = store.list();
  await assert.rejects(
    store.restore(envelope([fields])),
    (error) => error.status === 409,
  );
  assert.deepEqual(store.list(), before);
});

test("two concurrent restores serialize: only one can import into an empty store", async () => {
  const store = await DraftStore.create(null);
  const results = await Promise.allSettled([
    store.restore(envelope([fields])),
    store.restore(envelope([fields])),
  ]);
  assert.equal(
    results.filter((value) => value.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.find((value) => value.status === "rejected").reason.status,
    409,
  );
  assert.equal(store.list().length, 1);
});

test("restore is one persistent commit and a failed replacement cannot publish partial data", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "omm-restore-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "drafts.json"),
    store = await DraftStore.create(file);
  await mkdir(file);
  await assert.rejects(store.restore(envelope([fields, fields])));
  assert.deepEqual(store.list(), []);
  await rm(file, { recursive: true });
  await store.restore(envelope([fields, fields]));
  const reopened = await DraftStore.create(file);
  assert.equal(reopened.list().length, 2);
  for (const row of reopened.list())
    assert.equal(reopened.get(row.id).task, fields.task);
  assert.equal(JSON.parse(await readFile(file, "utf8")).drafts.length, 2);
});
