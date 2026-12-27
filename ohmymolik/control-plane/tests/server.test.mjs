import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import {
  buildServer,
  MAX_BODY_BYTES,
  MAX_BACKUP_BYTES,
} from "../dist/server.js";
import { DraftStore } from "../dist/store.js";
const fields = {
  expected_revision: 0,
  title: "Test task",
  task: "TypeScript native",
  workflow: "code",
};
async function fixture(t, readOnly = false) {
  const token = randomBytes(48).toString("base64url");
  const store = await DraftStore.create(null);
  const server = await buildServer({ token, readOnly, store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  return {
    token,
    server,
    store,
    base,
    headers,
    get: (path, options) =>
      fetch(base + path, {
        ...options,
        headers: { ...headers, ...options?.headers },
      }),
  };
}
test("authentication covers API and assets; only minimal liveness is public", async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await (await fetch(f.base + "/health")).json(), {
    status: "ok",
  });
  for (const path of [
    "/",
    "/app.js",
    "/style.css",
    "/api/bootstrap",
    "/api/drafts",
  ]) {
    const response = await fetch(f.base + path);
    assert.equal(response.status, 401);
    assert.ok(!JSON.stringify(await response.json()).includes(f.token));
  }
  const response = await f.get("/");
  assert.equal(response.status, 200);
  assert.ok(
    response.headers
      .get("content-security-policy")
      .includes("frame-ancestors 'none'"),
  );
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const basic = `Basic ${Buffer.from(`omm:${f.token}`).toString("base64")}`;
  assert.equal(
    (await f.get("/", { headers: { Authorization: basic } })).status,
    200,
  );
  assert.equal(
    (await f.get("/", { headers: { Authorization: "Bearer wrong" } })).status,
    401,
  );
});
test("native draft CRUD uses revisions, replays safely, and does not expose task text in lists", async (t) => {
  const f = await fixture(t),
    id = randomUUID();
  const save = (data) =>
    f.get(`/api/drafts/${id}`, { method: "PUT", body: JSON.stringify(data) });
  assert.equal((await save(fields)).status, 200);
  assert.equal((await (await save(fields)).json()).revision, 1);
  const draft = await (await f.get(`/api/drafts/${id}`)).json();
  assert.equal(draft.task, fields.task);
  assert.equal(draft.revision, 1);
  assert.ok(Number.isFinite(Date.parse(draft.updated_at)));
  const list = await (await f.get("/api/drafts")).json();
  assert.equal(list.drafts.length, 1);
  assert.equal("task" in list.drafts[0], false);
  assert.equal((await save({ ...fields, task: "stale" })).status, 409);
  assert.equal(
    (await save({ ...fields, expected_revision: 1, task: "updated" })).status,
    200,
  );
  assert.equal(
    (await f.get(`/api/drafts/${id}?revision=1`, { method: "DELETE" })).status,
    409,
  );
  assert.equal(
    (await f.get(`/api/drafts/${id}?revision=2`, { method: "DELETE" })).status,
    200,
  );
  assert.equal((await f.get(`/api/drafts/${id}`)).status, 404);
});
test("same-origin protection rejects cross-site writes and missing Basic origins", async (t) => {
  const f = await fixture(t),
    path = `/api/drafts/${randomUUID()}`;
  const request = { method: "PUT", body: JSON.stringify(fields) };
  assert.equal(
    (
      await f.get(path, {
        ...request,
        headers: { Origin: "https://attacker.invalid" },
      })
    ).status,
    403,
  );
  const Authorization = `Basic ${Buffer.from(`omm:${f.token}`).toString("base64")}`;
  assert.equal(
    (await f.get(path, { ...request, headers: { Authorization } })).status,
    403,
  );
  assert.equal(
    (
      await f.get(path, {
        ...request,
        headers: { Authorization, Origin: f.base },
      })
    ).status,
    200,
  );
});
test("bounded parser and strict draft contracts reject malformed requests", async (t) => {
  const f = await fixture(t),
    path = `/api/drafts/${randomUUID()}`;
  assert.equal((await f.get(path, { method: "PUT", body: "{" })).status, 400);
  assert.equal(
    (
      await f.get(path, {
        method: "PUT",
        body: JSON.stringify(fields),
        headers: { "Content-Type": "text/plain" },
      })
    ).status,
    415,
  );
  assert.equal(
    (
      await f.get(path, {
        method: "PUT",
        body: JSON.stringify({ ...fields, shell: "unexpected" }),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.get(path, {
        method: "PUT",
        body: JSON.stringify({ ...fields, task: "x".repeat(MAX_BODY_BYTES) }),
      })
    ).status,
    413,
  );
  assert.equal(
    (await f.get("/api/execute", { method: "POST", body: "{}" })).status,
    405,
  );
  assert.equal((await f.get("/../../etc/passwd")).status, 404);
  assert.equal(f.store.list().length, 0);
});
test("public design preview is explicitly read-only and never persists data", async (t) => {
  const f = await fixture(t, true);
  const boot = await (await fetch(f.base + "/api/bootstrap")).json();
  assert.equal(boot.read_only, true);
  assert.equal(boot.persistent, false);
  assert.equal(boot.execution_enabled, false);
  assert.equal(boot.catalog.workflows.length, 10);
  assert.equal(
    (
      await fetch(f.base + `/api/drafts/${randomUUID()}`, {
        method: "PUT",
        body: JSON.stringify(fields),
      })
    ).status,
    403,
  );
  assert.equal(f.store.list().length, 0);
});
test("production configuration cannot silently start without a valid credential", async () => {
  const store = await DraftStore.create(null);
  for (const token of [null, "", "short", " ".repeat(48)])
    await assert.rejects(buildServer({ token, readOnly: false, store }));
});

test("backup API is authenticated, plaintext data only, and restore cannot overwrite existing drafts", async (t) => {
  const f = await fixture(t),
    id = randomUUID();
  assert.equal((await fetch(f.base + "/api/drafts/backup")).status, 401);
  await f.store.save(id, 0, fields);
  const exported = await f.get("/api/drafts/backup");
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /attachment/);
  assert.equal(exported.headers.get("cache-control"), "no-store");
  const backup = await exported.json();
  assert.deepEqual(backup.drafts, [
    { title: fields.title, task: fields.task, workflow: fields.workflow },
  ]);
  assert.ok(!JSON.stringify(backup).includes(f.token));
  assert.ok(!JSON.stringify(backup).includes(id));
  const blocked = await f.get("/api/drafts/restore", {
    method: "POST",
    body: JSON.stringify(backup),
  });
  assert.equal(blocked.status, 409);
  assert.equal(f.store.get(id).task, fields.task);
  await f.store.remove(id, 1);
  const restored = await f.get("/api/drafts/restore", {
    method: "POST",
    body: JSON.stringify(backup),
  });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).imported, 1);
  assert.notEqual(f.store.list()[0].id, id);
});

test("restore retains CSRF, read-only, UTF-8 and body-size boundaries", async (t) => {
  const f = await fixture(t);
  const backup = {
    format: "omm.draft-backup",
    schema_version: 1,
    exported_at: new Date().toISOString(),
    drafts: [
      { title: fields.title, task: fields.task, workflow: fields.workflow },
    ],
  };
  assert.equal(
    (
      await f.get("/api/drafts/restore", {
        method: "POST",
        headers: { Origin: "https://outside.invalid" },
        body: JSON.stringify(backup),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.get("/api/drafts/restore", {
        method: "POST",
        body: Buffer.from([0xc3, 0x28]),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.get("/api/drafts/restore", {
        method: "POST",
        body: " ".repeat(MAX_BACKUP_BYTES + 1),
      })
    ).status,
    413,
  );
  assert.equal(
    (
      await f.get("/api/drafts/restore", {
        method: "POST",
        body: JSON.stringify(backup),
      })
    ).status,
    200,
  );
  const preview = await fixture(t, true);
  assert.equal(
    (
      await preview.get("/api/drafts/restore", {
        method: "POST",
        body: JSON.stringify(backup),
      })
    ).status,
    403,
  );
  assert.deepEqual(
    (await (await preview.get("/api/drafts/backup")).json()).drafts,
    [],
  );
});

test("only one large restore body is admitted and disconnect releases its slot", async (t) => {
  const f = await fixture(t);
  const incoming = once(f.server, "request");
  const client = httpRequest(f.base + "/api/drafts/restore", {
    method: "POST",
    headers: { ...f.headers, "Content-Length": "100" },
  });
  client.on("error", () => {});
  client.write("{");
  const [request] = await incoming;
  const aborted = once(request, "aborted");
  const second = await f.get("/api/drafts/restore", {
    method: "POST",
    body: "{}",
  });
  assert.equal(second.status, 503);
  client.destroy();
  await aborted;
  const retry = await f.get("/api/drafts/restore", {
    method: "POST",
    body: "{}",
  });
  assert.equal(retry.status, 400);
  assert.deepEqual(f.store.list(), []);
});

test("a full 32-draft backup above the ordinary request cap restores atomically", async (t) => {
  const f = await fixture(t);
  const backup = {
    format: "omm.draft-backup",
    schema_version: 1,
    exported_at: new Date().toISOString(),
    drafts: Array.from({ length: 32 }, (_, i) => ({
      title: `Recovered ${i}`,
      task: "\u0001".repeat(16000),
      workflow: "code",
    })),
  };
  const body = JSON.stringify(backup);
  assert.ok(Buffer.byteLength(body) > MAX_BODY_BYTES);
  assert.ok(Buffer.byteLength(body) < MAX_BACKUP_BYTES);
  const response = await f.get("/api/drafts/restore", { method: "POST", body });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).imported, 32);
  const exported = await (await f.get("/api/drafts/backup")).json();
  assert.deepEqual(exported.drafts, backup.drafts);
});
