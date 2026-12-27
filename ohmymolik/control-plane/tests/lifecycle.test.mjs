import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, stat, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const repository = new URL("../../../", import.meta.url);
const command = "ohmymolik/control-plane/dist/main.js";

async function availablePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function launch(t, { directory, token, readOnly = false }) {
  const port = await availablePort();
  // Deliberately do not inherit provider/model/API credentials from the test host.
  const env = {
    PATH: process.env.PATH ?? "",
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    HOST: "0.0.0.0",
    PORT: String(port),
    OMM_DATA_DIR: directory,
    OMM_DESIGN_PREVIEW: readOnly ? "1" : "0",
    ...(token ? { OMM_ADMIN_TOKEN: token } : {}),
  };
  const child = spawn(process.execPath, [command], {
    cwd: repository,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let errors = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (value) => {
    output = (output + value).slice(-8192);
  });
  child.stderr.on("data", (value) => {
    errors = (errors + value).slice(-8192);
  });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return exited;
    child.kill("SIGTERM");
    let timer;
    try {
      return await Promise.race([
        exited,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            child.kill("SIGKILL");
            reject(
              new Error(
                "Node process did not stop within its shutdown deadline",
              ),
            );
          }, 7000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  t.after(stop);
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => finish(new Error("Node process did not become ready")),
      10000,
    );
    function finish(error) {
      clearTimeout(timeout);
      child.stdout.off("data", ready);
      child.off("exit", earlyExit);
      child.off("error", finish);
      error ? reject(error) : resolve();
    }
    function ready() {
      if (output.includes(`listening on port ${port}`)) finish();
    }
    function earlyExit() {
      finish(new Error("Node process exited before readiness"));
    }
    child.stdout.on("data", ready);
    child.once("exit", earlyExit);
    child.once("error", finish);
    ready();
  });
  return {
    base: `http://127.0.0.1:${port}`,
    stop,
    logs: () => ({ output, errors }),
    request: (path, options = {}) =>
      fetch(`http://127.0.0.1:${port}${path}`, {
        ...options,
        signal: AbortSignal.timeout(5000),
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...options.headers,
        },
      }),
  };
}

test(
  "Render-style Node startup requires no Anthropic/provider token and recovers accepted drafts after restart",
  { timeout: 30000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "omm-native-lifecycle-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const directory = join(root, "private-data"),
      token = randomBytes(48).toString("base64url");
    const first = await launch(t, { directory, token });
    assert.equal(
      (
        await fetch(`${first.base}/health`, {
          signal: AbortSignal.timeout(5000),
        })
      ).status,
      200,
    );
    assert.equal(
      (await fetch(`${first.base}/`, { signal: AbortSignal.timeout(5000) }))
        .status,
      401,
    );
    assert.equal(
      (
        await fetch(`${first.base}/api/bootstrap`, {
          signal: AbortSignal.timeout(5000),
        })
      ).status,
      401,
    );
    assert.equal((await first.request("/")).status, 200);
    assert.equal((await first.request("/api/bootstrap")).status, 200);
    const id = randomUUID(),
      task = "Wave interference · Vật lý ∿";
    const response = await first.request(`/api/drafts/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Restart contract",
        task,
        workflow: "code",
        expected_revision: 0,
      }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).revision, 1);
    const stopped = await first.stop();
    // Windows terminates processes rather than delivering a POSIX SIGTERM handler.
    if (process.platform !== "win32")
      assert.deepEqual(stopped, { code: 0, signal: null });
    const second = await launch(t, { directory, token });
    const recovered = await (await second.request(`/api/drafts/${id}`)).json();
    assert.equal(recovered.task, task);
    assert.equal(recovered.revision, 1);
    await second.stop();
    for (const child of [first, second]) {
      const logs = child.logs();
      assert.equal(logs.errors, "");
      assert.ok(!logs.output.includes(token));
      assert.ok(!logs.output.includes(task));
    }
  },
);

test(
  "public Node preview opens no existing store and rejects writes without any credential",
  { timeout: 20000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "omm-native-public-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    // Even a corrupt store must be untouched in design mode.
    const file = join(root, "drafts.json");
    await writeFile(file, "private invalid store");
    const app = await launch(t, { directory: root, readOnly: true });
    const bootstrap = await (await app.request("/api/bootstrap")).json();
    assert.equal(bootstrap.read_only, true);
    assert.equal(bootstrap.persistent, false);
    assert.deepEqual(await (await app.request("/api/drafts")).json(), {
      drafts: [],
    });
    assert.equal(
      (await app.request(`/api/drafts/${randomUUID()}`, { method: "PUT" }))
        .status,
      403,
    );
    await app.stop();
    assert.equal(await readFile(file, "utf8"), "private invalid store");
    assert.ok((await stat(file)).isFile());
  },
);
