import test from "node:test";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRenderEnvironment, freeSettings } from "./setup.mjs";

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), "omm-render-setup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
function run(root, args = []) {
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./setup.mjs", import.meta.url)), ...args],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 10000,
    },
  );
}
function parse(text) {
  return Object.fromEntries(
    text
      .split("\n")
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index), line.slice(index + 1)];
      }),
  );
}

test("explicit local setup creates distinct strong credentials without displaying them", async (t) => {
  const root = await temporary(t);
  const result = run(root);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  const file = join(root, ".env.render.local");
  const values = parse(await readFile(file, "utf8"));
  const tokens = [
    values.OMM_ADMIN_TOKEN,
    values.ANTHROPIC_AUTH_TOKEN,
    values.OMM_READ_TOKEN,
  ];
  assert.equal(new Set(tokens).size, 3);
  for (const token of tokens) {
    assert.match(token, /^[A-Za-z0-9_-]{64}$/);
    assert.ok(!result.stdout.includes(token));
    assert.ok(!result.stderr.includes(token));
  }
  for (const [key, value] of Object.entries(freeSettings))
    assert.equal(values[key], value);
  assert.equal(values.OPENAI_API_KEY, undefined);
  assert.equal(values.PORT, undefined);
  if (process.platform !== "win32")
    assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test("setup does not overwrite existing credentials", async (t) => {
  const root = await temporary(t),
    file = join(root, ".env.render.local");
  await writeFile(file, "keep existing private data");
  const result = run(root);
  assert.equal(result.status, 1);
  assert.equal(await readFile(file, "utf8"), "keep existing private data");
  assert.ok(!result.stdout.includes("keep existing private data"));
  assert.ok(!result.stderr.includes("keep existing private data"));
});

test("explicit output location works and does not create files in the caller directory", async (t) => {
  const caller = await temporary(t),
    destination = await temporary(t);
  const output = join(destination, ".env.render.local");
  const result = run(caller, ["--output", output]);
  assert.equal(result.status, 0);
  assert.ok((await stat(output)).isFile());
  await assert.rejects(
    createRenderEnvironment(join(destination, "source.mjs")),
  );
  assert.deepEqual(await readdir(caller), []);
  assert.deepEqual(await readdir(destination), [".env.render.local"]);
});

test("help and invalid arguments have no secret-generation side effects", async (t) => {
  const root = await temporary(t);
  assert.equal(run(root, ["--help"]).status, 0);
  assert.equal(run(root, ["--force"]).status, 1);
  assert.equal(run(root, ["--output", "not-a-private-file"]).status, 1);
  assert.deepEqual(await readdir(root), []);
});

test(
  "an existing symlink is never followed or overwritten",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await temporary(t),
      file = join(root, ".env.render.local"),
      target = join(root, "target");
    await writeFile(target, "unchanged");
    await symlink(target, file);
    await assert.rejects(createRenderEnvironment(file));
    assert.equal(await readFile(target, "utf8"), "unchanged");
  },
);

test("local credentials are excluded from Git and Docker build contexts", async () => {
  const gitignore = await readFile(
    new URL("../../.gitignore", import.meta.url),
    "utf8",
  );
  const dockerignore = await readFile(
    new URL("../../.dockerignore", import.meta.url),
    "utf8",
  );
  assert.ok(gitignore.split(/\r?\n/).includes(".env.render.local"));
  assert.ok(dockerignore.split(/\r?\n/).includes(".env.*"));
});

test("local free settings match the Blueprint defaults", async () => {
  const blueprint = (
    await readFile(new URL("../../render.yaml", import.meta.url), "utf8")
  ).replace(/\r\n/g, "\n");
  for (const [key, value] of Object.entries(freeSettings)) {
    assert.ok(
      blueprint.includes(`- key: ${key}\n        value: "${value}"`),
      `Blueprint drift for ${key}`,
    );
  }
});
