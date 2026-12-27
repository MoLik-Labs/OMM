import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("missing credentials fail before creating a persistent data directory", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "omm-ts-startup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "must-not-exist");
  const result = spawnSync(process.execPath, ["dist/main.js"], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
    env: {
      ...process.env,
      OMM_ADMIN_TOKEN: "",
      OMM_DESIGN_PREVIEW: "0",
      OMM_DATA_DIR: directory,
      PORT: "8094",
    },
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("Set a private OMM_ADMIN_TOKEN"));
  await assert.rejects(stat(directory), (error) => error.code === "ENOENT");
});
