/** Explicit local setup only: no network, no deploy, no provider key and no secret stdout. */
import { randomBytes } from "node:crypto";
import { open, unlink } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const freeSettings = Object.freeze({
  PROXY_AUTH_ENABLED: "true",
  HOST: "0.0.0.0",
  FCC_OPEN_BROWSER: "false",
  PROVIDER_MAX_CONCURRENCY: "1",
  PROVIDER_MAX_ATTEMPTS: "3",
  PYTHONUNBUFFERED: "1",
});

export async function createRenderEnvironment(destination) {
  // Use a single filename covered by Git/Docker ignore rules, even in another directory.
  const path = resolve(destination);
  if (basename(path) !== ".env.render.local")
    throw new Error(
      "Use the private filename .env.render.local in an existing directory.",
    );
  const keys = ["OMM_ADMIN_TOKEN", "ANTHROPIC_AUTH_TOKEN", "OMM_READ_TOKEN"];
  const issued = new Set();
  const lines = keys.map((key) => {
    let token;
    do {
      token = randomBytes(48).toString("base64url");
    } while (issued.has(token));
    issued.add(token);
    return `${key}=${token}`;
  });
  const text = [
    "# PRIVATE: import in Render Environment; never commit, upload or share this file.",
    "# Replaces all three OMM credentials. Update clients; no provider key is included.",
    "# If OMM_API_TOKEN already exists in Render, remove it before importing this file.",
    ...lines,
    ...Object.entries(freeSettings).map(([key, value]) => `${key}=${value}`),
    "",
  ].join("\n");
  const handle = await open(path, "wx", 0o600);
  try {
    await handle.writeFile(text, "utf8");
    await handle.sync();
  } catch (error) {
    await handle.close();
    await unlink(path).catch(() => {});
    throw error;
  }
  await handle.close();
}

export async function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(
      "Usage: node deploy/render/setup.mjs [--output /private/directory/.env.render.local]",
    );
    console.log(
      "Creates a new private local file; never overwrites, deploys or prints tokens.",
    );
    return 0;
  }
  if (args.length !== 0 && !(args.length === 2 && args[0] === "--output")) {
    console.error(
      "Invalid arguments. Use --help. No environment file was created.",
    );
    return 1;
  }
  try {
    await createRenderEnvironment(args[1] ?? ".env.render.local");
    console.log(
      "Created .env.render.local privately. Import it in Render Environment, then save/redeploy.",
    );
    console.log(
      "This replaces OMM credentials. Remove any existing OMM_API_TOKEN first; update clients afterward.",
    );
    console.log(
      "Keep the file private; remove it when no longer needed. No cloud resource was changed.",
    );
    return 0;
  } catch {
    console.error(
      "Setup failed. Use a writable existing directory and an absent .env.render.local file. Existing files are never overwritten.",
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = await main(process.argv.slice(2));
