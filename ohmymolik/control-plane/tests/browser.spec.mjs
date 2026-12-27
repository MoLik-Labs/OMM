import { test as base, expect } from "@playwright/test";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DraftStore } from "../dist/store.js";
import { buildServer } from "../dist/server.js";

const test = base.extend({
  workspace: async ({ browser }, use) => {
    const directory = await mkdtemp(join(tmpdir(), "omm-ts-browser-"));
    const token = randomBytes(48).toString("base64url");
    const store = await DraftStore.create(join(directory, "drafts.json"));
    const server = await buildServer({ token, readOnly: false, store });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = `http://127.0.0.1:${server.address().port}`;
    const context = await browser.newContext({
      httpCredentials: { username: "omm", password: token },
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    try {
      await use({ page, context, store, url });
    } finally {
      await context.close();
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      await rm(directory, { recursive: true, force: true });
    }
  },
});
async function ready(page, url) {
  await page.goto(url);
  await expect(page.locator("#status")).toContainText("Draft list refreshed");
}
test("real native draft save, reload, Unicode text, export and confirmed removal", async ({
  workspace: { page, url, store },
}) => {
  await ready(page, url);
  await page.locator("#title").fill("Vật lý ∿");
  await page.locator("#task").fill("Investigate wave interference.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#save-state")).toHaveText("Saved · revision 1");
  const id = store.list()[0].id;
  await page.reload();
  await expect(page.locator("#saved-choice option")).toHaveCount(2);
  await page.locator("#saved-choice").selectOption(id);
  await expect(page.locator("#task")).toHaveValue(
    "Investigate wave interference.",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export text", exact: false }).click();
  expect((await download).suggestedFilename()).toBe("omm-task-draft.txt");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Saved draft removed");
  expect(store.list()).toEqual([]);
});
test("a late saved-draft read cannot overwrite newer typing", async ({
  workspace: { page, url, store },
}) => {
  const id = randomUUID();
  const saved = await store.save(id, 0, {
    title: "Earlier",
    task: "old text",
    workflow: "code",
  });
  await ready(page, url);
  let held;
  await page.route(`**/api/drafts/${id}`, (route) => {
    held = route;
  });
  await page.locator("#saved-choice").selectOption(id);
  await expect(page.locator("#status")).toContainText("Loading saved draft");
  await expect.poll(() => !!held).toBe(true);
  await page.locator("#task").fill("New local text");
  await held.fulfill({ json: saved });
  await expect(page.locator("#task")).toHaveValue("New local text");
  await expect(page.locator("#status")).toContainText("Unsaved local changes");
});
test("typing during an accepted but delayed save keeps newer edits dirty", async ({
  workspace: { page, url, store },
}) => {
  await ready(page, url);
  await page.locator("#task").fill("Sent snapshot");
  let held, receipt;
  await page.route("**/api/drafts/*", async (route) => {
    receipt = await route.fetch();
    held = route;
  });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect.poll(() => !!held).toBe(true);
  expect(store.list()).toHaveLength(1);
  await page.locator("#task").fill("Newer local edits");
  await held.fulfill({ response: receipt });
  await expect(page.locator("#status")).toContainText(
    "Newer edits remain unsaved",
    { ignoreCase: true },
  );
  await expect(page.locator("#task")).toHaveValue("Newer local edits");
  await expect(page.locator("#save-state")).toHaveText(
    "Unsaved changes · base r1",
  );
  page.once("dialog", (dialog) => dialog.accept());
});
test("revision conflict keeps local text, and refresh never silently reconciles it", async ({
  workspace: { page, url, store },
}) => {
  const id = randomUUID();
  await store.save(id, 0, {
    title: "Shared draft",
    task: "base",
    workflow: "debug",
  });
  await ready(page, url);
  await page.locator("#saved-choice").selectOption(id);
  await expect(page.locator("#task")).toHaveValue("base");
  await store.save(id, 1, {
    title: "Shared draft",
    task: "remote edits",
    workflow: "debug",
  });
  await page.locator("#task").fill("local edits");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#status")).toContainText(
    "Draft changed elsewhere",
  );
  await expect(page.locator("#task")).toHaveValue("local edits");
  await page.getByRole("button", { name: "Refresh list", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Draft list refreshed");
  await expect(page.locator("#task")).toHaveValue("local edits");
  expect(store.get(id).task).toBe("remote edits");
  page.once("dialog", (dialog) => dialog.accept());
});
test("navigation, checklist consent, themes, mobile layout and HTML-looking input remain safe", async ({
  workspace: { page, url },
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await ready(page, url);
  await page.locator("#task").fill("<img src=x onerror=alert(1)>");
  await page
    .getByRole("button", { name: "Append checklist", exact: true })
    .click();
  await expect(page.locator("#task")).toHaveValue(
    /<img src=x onerror=alert\(1\)>\n\nOMM \/ Code/,
  );
  expect(await page.locator("main img").count()).toBe(0);
  await page.getByRole("link", { name: "Workflows", exact: true }).click();
  await expect(page.locator(".recipe-row")).toHaveCount(10);
  await page
    .locator(".recipe-row")
    .filter({ has: page.getByRole("heading", { name: "Debug", exact: true }) })
    .getByRole("button")
    .click();
  await expect(page.locator("#workflow")).toHaveValue("debug");
  await expect(page.locator("#task")).toHaveValue(/<img/);
  await page
    .getByRole("link", { name: "Runtime & limits", exact: true })
    .click();
  await expect(page.locator("#view-runtime")).toContainText("Not migrated");
  await page.getByRole("link", { name: "Task drafts", exact: true }).click();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Light theme", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(errors).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
});
test("public design preview cannot save, remove, or issue model requests", async ({
  browser,
}) => {
  const store = await DraftStore.create(null),
    server = await buildServer({ token: null, readOnly: true, store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const writes = [];
    page.on("request", (request) => {
      if (!["GET", "HEAD"].includes(request.method()))
        writes.push(request.url());
    });
    await ready(page, `http://127.0.0.1:${server.address().port}`);
    await expect(page.locator("#preview-banner")).toBeVisible();
    await page.locator("#task").fill("Keep this local");
    await page
      .getByRole("button", { name: "Append checklist", exact: true })
      .click();
    await expect(page.locator("#save")).toBeDisabled();
    await expect(page.locator("#remove")).toBeDisabled();
    await page.locator('nav [data-view="runtime"]').click();
    await expect(page.locator("#backup-file")).toBeDisabled();
    await expect(page.locator("#backup-consent")).toBeDisabled();
    await expect(page.locator("#backup-restore")).toBeDisabled();
    await expect(page.locator("#backup-download")).toBeDisabled();
    expect(writes).toEqual([]);
    expect(store.list()).toEqual([]);
    page.once("dialog", (dialog) => dialog.accept());
  } finally {
    await context.close();
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
});

function portableBackup(task = "Portable work") {
  return {
    format: "omm.draft-backup",
    schema_version: 1,
    exported_at: new Date().toISOString(),
    drafts: [{ title: "Recovered ∿", task, workflow: "code" }],
  };
}
async function selectBackup(page, value) {
  await page.locator("#backup-file").setInputFiles({
    name: "omm-drafts-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
  });
}

test("private backup downloads and explicit empty-list restore preserve unsaved editor text", async ({
  workspace: { page, url, store },
}) => {
  const originals = [randomUUID(), randomUUID()];
  await store.save(originals[0], 0, {
    title: "Vật lý ∿",
    task: "Wave interference",
    workflow: "code",
  });
  await store.save(originals[1], 0, {
    title: "<img src=x onerror=alert(1)>",
    task: "Literal markup",
    workflow: "debug",
  });
  await ready(page, url);
  await page.locator("#task").fill("Keep my current unsaved text");
  await page.locator('nav [data-view="runtime"]').click();
  const pendingDownload = page.waitForEvent("download");
  await page.locator("#backup-download").click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe("omm-drafts-backup.json");
  const backup = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(backup.drafts).toHaveLength(2);
  for (const id of originals) {
    expect(JSON.stringify(backup)).not.toContain(id);
    await store.remove(id, 1);
  }
  await page.locator("#reload").click();
  await expect(page.locator("#draft-count")).toHaveText("0");
  const uploads = [];
  page.on("request", (request) => {
    if (request.method() === "POST") uploads.push(request.url());
  });
  await selectBackup(page, backup);
  await expect(page.locator("#backup-preview li")).toHaveCount(2);
  await expect(page.locator("#backup-preview img")).toHaveCount(0);
  await expect(page.locator("#backup-restore")).toBeDisabled();
  expect(uploads).toEqual([]);
  await page.locator("#backup-consent").check();
  await page.locator("#backup-restore").click();
  await expect(page.locator("#status")).toContainText(
    "Restored 2 draft copies",
  );
  await expect(page.locator("#task")).toHaveValue(
    "Keep my current unsaved text",
  );
  expect(store.list()).toHaveLength(2);
  expect(
    store
      .list()
      .every((row) => !originals.includes(row.id) && row.revision === 1),
  ).toBe(true);
  expect(uploads).toHaveLength(1);
  await expect(page.locator("#backup-consent")).not.toBeChecked();
  page.once("dialog", (dialog) => dialog.accept());
});

test("restore conflicts preserve local work and malformed files never upload", async ({
  workspace: { page, url, store },
}) => {
  await ready(page, url);
  await page.locator("#task").fill("Do not replace this editor");
  await page.locator('nav [data-view="runtime"]').click();
  const uploads = [];
  page.on("request", (request) => {
    if (request.method() === "POST") uploads.push(request.url());
  });
  await selectBackup(page, portableBackup());
  await expect(page.locator("#backup-preview li")).toHaveCount(1);
  const remote = randomUUID();
  await store.save(remote, 0, {
    title: "Remote save",
    task: "Accepted elsewhere",
    workflow: "code",
  });
  await page.locator("#backup-consent").check();
  await page.locator("#backup-restore").click();
  await expect(page.locator("#status")).toContainText(
    "requires an empty server draft list",
  );
  await expect(page.locator("#task")).toHaveValue("Do not replace this editor");
  expect(store.list()).toHaveLength(1);
  expect(store.get(remote).task).toBe("Accepted elsewhere");
  await selectBackup(page, {
    ...portableBackup(),
    provider_key: "unrecognized field",
  });
  await expect(page.locator("#backup-file-status")).toContainText(
    "Nothing was uploaded",
  );
  await expect(page.locator("#backup-restore")).toBeDisabled();
  await page.locator("#backup-file").setInputFiles({
    name: "large.json",
    mimeType: "application/json",
    buffer: Buffer.alloc(4 * 1024 * 1024 + 1),
  });
  await expect(page.locator("#backup-file-status")).toContainText(
    "exceeds 4 MiB",
  );
  expect(uploads).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
});

test("typing during a delayed restore receipt remains an unsaved local draft", async ({
  workspace: { page, url, store },
}) => {
  await ready(page, url);
  await page.locator('nav [data-view="runtime"]').click();
  await selectBackup(page, portableBackup());
  await expect(page.locator("#backup-preview li")).toHaveCount(1);
  let release;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  let accepted;
  const received = new Promise((resolve) => {
    accepted = resolve;
  });
  await page.route("**/api/drafts/restore", async (route) => {
    const response = await route.fetch();
    accepted();
    await hold;
    await route.fulfill({ response });
  });
  await page.locator("#backup-consent").check();
  await page.locator("#backup-restore").click();
  await received;
  expect(store.list()).toHaveLength(1);
  await page.locator('nav [data-view="drafts"]').click();
  await page.locator("#task").fill("New typing while response is pending");
  release();
  await expect(page.locator("#status")).toContainText("Restored 1 draft copy");
  await expect(page.locator("#task")).toHaveValue(
    "New typing while response is pending",
  );
  await expect(page.locator("#save-state")).toHaveText("Unsaved draft");
  await page.locator("#save").click();
  await expect(page.locator("#save-state")).toHaveText("Saved · revision 1");
  expect(store.list()).toHaveLength(2);
});
