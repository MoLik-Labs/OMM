import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(
  "src/oh_my_molik/api/admin_static/workflow_preview_client.js",
  "utf8",
);
const { loadWorkflowCatalog, validateWorkflowCatalog, checklistText } =
  await import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  );
const recipe = {
  id: "plan",
  title: "Plan",
  steps: ["Inspect the project."],
  deliverable: "A scoped plan.",
};
const profile = {
  id: "balanced",
  input_tokens: 12000,
  output_tokens: 2048,
  reserve_tokens: 1024,
};
const catalog = () => ({
  schema_version: 1,
  execution_enabled: false,
  workflows: [structuredClone(recipe)],
  profiles: [structuredClone(profile)],
});
test("catalog validates and clones bounded recipe/profile data", () => {
  const input = catalog(),
    result = validateWorkflowCatalog(input);
  result.workflows[0].steps.push("local mutation");
  assert.deepEqual(input.workflows[0].steps, recipe.steps);
  assert.equal(result.profiles[0].id, "balanced");
});
test("unknown schema, execution flags, duplicates and invalid profiles fail closed", () => {
  for (const patch of [
    { schema_version: 2 },
    { execution_enabled: true },
    { workflows: Array(33).fill(recipe) },
    { workflows: [recipe, recipe] },
    { workflows: [{ ...recipe, steps: [] }] },
    { workflows: [{ ...recipe, id: "../execute" }] },
    { profiles: [] },
    { profiles: [profile, profile] },
    { profiles: [{ ...profile, input_tokens: true }] },
    { profiles: [{ ...profile, output_tokens: -1 }] },
    { profiles: [{ ...profile, reserve_tokens: Infinity }] },
  ])
    assert.throws(() => validateWorkflowCatalog({ ...catalog(), ...patch }));
});
test("GET only, fixed same-origin endpoint, no prompt, key or retry", async () => {
  let calls = 0;
  await loadWorkflowCatalog({
    fetcher: async (path, options) => {
      calls++;
      assert.equal(path, "/admin/api/workflows");
      assert.equal(options.method, "GET");
      assert.equal(options.credentials, "same-origin");
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      assert.equal(options.body, undefined);
      assert.equal(options.headers.Authorization, undefined);
      return new Response(JSON.stringify(catalog()));
    },
  });
  assert.equal(calls, 1);
  await assert.rejects(
    loadWorkflowCatalog({
      fetcher: async () => new Response("private error", { status: 403 }),
    }),
    (e) => !e.message.includes("private"),
  );
});
test("bounded response and UTF-8 validation", async () => {
  await assert.rejects(
    loadWorkflowCatalog({
      fetcher: async () => new Response("x".repeat(65537)),
    }),
    /size limit/,
  );
  await assert.rejects(
    loadWorkflowCatalog({
      fetcher: async () => new Response(new Uint8Array([0xc3, 0x28])),
    }),
  );
});
test(
  "stalled reader cancels promptly on abort; pre-aborted calls do not fetch",
  { timeout: 1000 },
  async () => {
    const controller = new AbortController();
    let cancelled = false,
      started;
    const opened = new Promise((resolve) => {
      started = resolve;
    });
    const pending = loadWorkflowCatalog({
      signal: controller.signal,
      fetcher: async () =>
        new Response(
          new ReadableStream({
            start() {
              started();
            },
            cancel() {
              cancelled = true;
            },
          }),
        ),
    });
    await opened;
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(cancelled, true);
    await assert.rejects(
      loadWorkflowCatalog({
        signal: controller.signal,
        fetcher: () => assert.fail("must not fetch"),
      }),
      { name: "AbortError" },
    );
  },
);
test("checklist export explicitly discloses guidance and non-enforced budgets", () => {
  const text = checklistText(recipe, profile);
  assert.ok(text.includes("1. Inspect the project."));
  assert.ok(text.includes("No execution or permissions enabled."));
  assert.ok(text.includes("These budgets are not enforced."));
});

test("append guidance preserves draft verbatim and enforces the message bound", async () => {
  const { appendChecklist } = await import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  );
  const draft = "  Task text\nwith formatting  ";
  const result = appendChecklist(draft, recipe, profile);
  assert.ok(result.startsWith(draft + "\n\n"));
  assert.ok(
    result.includes(
      "Recipe guidance only. No execution or permissions enabled.",
    ),
  );
  assert.ok(result.includes("These budgets are not enforced."));
  assert.equal(
    appendChecklist("", recipe, profile),
    checklistText(recipe, profile),
  );
  assert.throws(
    () => appendChecklist("x".repeat(1000000), recipe, profile),
    /too long/,
  );
  const size = checklistText(recipe, profile).length + 2;
  assert.equal(
    appendChecklist("x".repeat(1000000 - size), recipe, profile).length,
    1000000,
  );
});
