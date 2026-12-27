import { readFileSync } from "node:fs";
import type { Catalog } from "./contracts.js";

// Compatibility snapshot. CI compares it to the established registry; no
// Python module/process is loaded by this edition at build or runtime.
const raw: unknown = JSON.parse(
  readFileSync(new URL("./data/workflows.json", import.meta.url), "utf8"),
);
function valid(value: unknown): value is Catalog {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<Catalog>;
  return (
    v.schema_version === 1 &&
    v.execution_enabled === false &&
    Array.isArray(v.workflows) &&
    v.workflows.length === 10 &&
    v.workflows.every(
      (w) =>
        typeof w.id === "string" &&
        typeof w.title === "string" &&
        Array.isArray(w.steps) &&
        w.steps.every((s) => typeof s === "string") &&
        typeof w.deliverable === "string",
    ) &&
    Array.isArray(v.profiles)
  );
}
if (!valid(raw)) throw new Error("Invalid bundled workflow catalog");
export const catalog: Catalog = raw;
export const workflowIds = new Set(catalog.workflows.map((w) => w.id));
