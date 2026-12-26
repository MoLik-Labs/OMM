import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(
  "src/oh_my_molik/api/admin_static/setup_center.js",
  "utf8",
);
const { validateCatalog } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
const entry = {
  id: "python",
  executable: "python3",
  note: "Instructions only",
  install_url: "https://www.python.org/downloads/",
};
const catalog = (languages = [entry]) => ({
  schema_version: 1,
  policy: "manual-install-only",
  automatic_install: false,
  languages,
});
test("manual-only catalog is bounded and does not mutate input", () => {
  const input = catalog();
  assert.deepEqual(validateCatalog(input), [
    {
      id: "python",
      executable: "python3",
      note: "Instructions only",
      url: entry.install_url,
    },
  ]);
  assert.equal(input.languages[0], entry);
  assert.throws(() => validateCatalog({ ...input, automatic_install: true }));
  assert.throws(() => validateCatalog({ ...input, schema_version: 2 }));
  assert.throws(() => validateCatalog(catalog(Array(33).fill(entry))));
  assert.throws(() => validateCatalog(catalog([entry, entry])));
});
test("documentation URL allowlist rejects external, executable and credential-bearing targets", () => {
  for (const url of [
    "javascript:alert(1)",
    "http://www.python.org/downloads/",
    "https://www.python.org.evil.test/",
    "https://evil.test/",
    "https://secret@www.python.org/",
    "https://www.python.org:444/",
    "https://www.python.org/?token=private",
    "https://www.python.org/#script",
  ]) {
    assert.throws(() =>
      validateCatalog(catalog([{ ...entry, install_url: url }])),
    );
  }
});
test("malformed entries fail closed; notes stay data", () => {
  for (const value of [null, {}, { schema_version: 1 }])
    assert.throws(() => validateCatalog(value));
  for (const patch of [
    { id: "../path" },
    { id: "x".repeat(65) },
    { note: "x".repeat(2001) },
    { executable: "evil;command" },
    { executable: null },
    { install_url: null },
  ]) {
    assert.throws(() => validateCatalog(catalog([{ ...entry, ...patch }])));
  }
  assert.equal(
    validateCatalog(
      catalog([{ ...entry, note: "<script>not executable</script>" }]),
    )[0].note,
    "<script>not executable</script>",
  );
});
