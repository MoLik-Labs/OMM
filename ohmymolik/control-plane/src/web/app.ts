import type {
  Bootstrap,
  Draft,
  DraftInput,
  DraftSummary,
  Workflow,
} from "../contracts.js";

function el<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`Missing interface element: ${id}`);
  return value as T;
}
function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (text) value.textContent = text;
  return value;
}
const title = el<HTMLInputElement>("title"),
  task = el<HTMLTextAreaElement>("task"),
  workflow = el<HTMLSelectElement>("workflow");
const save = el<HTMLButtonElement>("save"),
  remove = el<HTMLButtonElement>("remove"),
  create = el<HTMLButtonElement>("new-draft");
const choice = el<HTMLSelectElement>("saved-choice"),
  status = el<HTMLParagraphElement>("status");
let bootstrap: Bootstrap | null = null;
let summaries: DraftSummary[] = [];
let id: string = crypto.randomUUID();
let revision = 0,
  dirty = false,
  editingVersion = 0,
  busy = false;
let loadingDraft = 0;
let listRequest = 0;
const requests = new Set<AbortController>();

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  requests.add(controller);
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(path, {
      ...options,
      credentials: "same-origin",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
    const value: unknown = await response.json();
    if (!response.ok) {
      const message =
        value &&
        typeof value === "object" &&
        "error" in value &&
        typeof value.error === "string"
          ? value.error
          : "Request failed.";
      throw new Error(message);
    }
    return value as T;
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error(
        "Request interrupted or timed out. Keep your text; retry manually.",
      );
    throw error;
  } finally {
    clearTimeout(timeout);
    requests.delete(controller);
  }
}
function message(value: string): void {
  status.textContent = value;
}
function input(): DraftInput {
  return { title: title.value, task: task.value, workflow: workflow.value };
}
function recipe(): Workflow | undefined {
  return bootstrap?.catalog.workflows.find((w) => w.id === workflow.value);
}
function controls(): void {
  save.disabled = busy || !bootstrap || bootstrap.read_only;
  remove.disabled = busy || !bootstrap || bootstrap.read_only || revision === 0;
  create.disabled = busy;
  choice.disabled = busy || summaries.length === 0;
  el<HTMLButtonElement>("append").disabled = busy || !recipe();
  el("character-count").textContent =
    `${task.value.length.toLocaleString()} / ${(bootstrap?.constraints.max_task ?? 16000).toLocaleString()}`;
  el("save-state").textContent = busy
    ? "Request in progress…"
    : revision === 0
      ? "Unsaved draft"
      : dirty
        ? `Unsaved changes · base r${revision}`
        : `Saved · revision ${revision}`;
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "#recent-drafts button",
  ))
    button.disabled = busy;
}
function changed(): void {
  dirty = true;
  ++editingVersion;
  ++loadingDraft;
  controls();
  message("Unsaved local changes. Save or export before leaving this draft.");
}
function renderRecipe(): void {
  const value = recipe();
  const steps = el<HTMLOListElement>("recipe-steps");
  steps.replaceChildren();
  for (const step of value?.steps ?? []) steps.append(node("li", step));
  el("recipe-deliverable").textContent =
    value?.deliverable ?? "Load the catalog to inspect a recipe.";
  controls();
}
function renderList(): void {
  const list = el<HTMLUListElement>("recent-drafts");
  list.replaceChildren();
  choice.replaceChildren(
    new Option(
      revision === 0 ? "Current unsaved draft" : "Choose a saved draft",
      "",
    ),
  );
  for (const draft of summaries) {
    const row = node("li"),
      button = node("button", draft.title);
    button.type = "button";
    button.title = `${draft.title} · revision ${draft.revision}`;
    button.setAttribute("aria-current", String(draft.id === id));
    button.addEventListener("click", () => {
      void openDraft(draft.id);
    });
    row.append(button);
    list.append(row);
    choice.append(new Option(`${draft.title} · r${draft.revision}`, draft.id));
  }
  choice.value = summaries.some((d) => d.id === id) ? id : "";
  el("draft-count").textContent = String(summaries.length);
  el("empty-sidebar").hidden = summaries.length > 0;
  controls();
}
function setEditor(value: Draft | null): void {
  id = value?.id ?? crypto.randomUUID();
  revision = value?.revision ?? 0;
  title.value = value?.title ?? "Untitled task";
  task.value = value?.task ?? "";
  workflow.value = value?.workflow ?? "code";
  dirty = false;
  ++editingVersion;
  ++loadingDraft;
  renderRecipe();
  renderList();
}
function canLeave(): boolean {
  return (
    !dirty ||
    confirm(
      "Discard the unsaved text in this editor? Export it first if you need a copy.",
    )
  );
}
async function openDraft(next: string): Promise<void> {
  if (busy || !canLeave()) {
    choice.value = summaries.some((d) => d.id === id) ? id : "";
    return;
  }
  const request = ++loadingDraft,
    version = editingVersion;
  message("Loading saved draft. The editor is kept until the read succeeds…");
  try {
    const draft = await api<Draft>(`/api/drafts/${encodeURIComponent(next)}`);
    if (request !== loadingDraft || version !== editingVersion) return;
    setEditor(draft);
    location.hash = "drafts";
    message("Saved draft loaded. Nothing has been executed.");
  } catch (error) {
    if (request === loadingDraft) message((error as Error).message);
  }
}
async function reloadList(): Promise<void> {
  const request = ++listRequest;
  try {
    const data = await api<{ drafts: DraftSummary[] }>("/api/drafts");
    if (request !== listRequest) return;
    summaries = data.drafts;
    renderList();
    message(
      "Draft list refreshed. Your current editor text has not been replaced.",
    );
  } catch (error) {
    if (request === listRequest) message((error as Error).message);
  }
}
function showView(): void {
  const view = ["drafts", "workflows", "runtime"].includes(
    location.hash.slice(1),
  )
    ? location.hash.slice(1)
    : "drafts";
  for (const name of ["drafts", "workflows", "runtime"])
    el(`view-${name}`).hidden = view !== name;
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    "nav [data-view]",
  )) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  el("breadcrumb").textContent =
    view === "drafts"
      ? "Task drafts"
      : view === "workflows"
        ? "Workflows"
        : "Runtime & limits";
}
function populate(data: Bootstrap): void {
  if (
    data.schema_version !== 1 ||
    data.edition !== "TypeScript preview" ||
    data.execution_enabled !== false ||
    typeof data.read_only !== "boolean" ||
    typeof data.persistent !== "boolean" ||
    !Array.isArray(data.catalog?.workflows)
  )
    throw new Error(
      "Unsupported backend contract. Reload after a compatible upgrade.",
    );
  bootstrap = data;
  title.maxLength = data.constraints.max_title;
  task.maxLength = data.constraints.max_task;
  workflow.replaceChildren(
    ...data.catalog.workflows.map((w) => new Option(w.title, w.id)),
  );
  workflow.value = "code";
  workflow.disabled = false;
  el("preview-banner").hidden = !data.read_only;
  el("persistence").textContent = data.persistent
    ? "Authenticated, server-side draft file. Back up the configured data directory; storage durability still depends on your host."
    : "Memory only in this public read-only design preview. No saved project data is exposed.";
  el("limits").textContent =
    `${data.constraints.max_drafts} drafts, ${data.constraints.max_title} title characters and ${data.constraints.max_task.toLocaleString()} task characters per draft. Request bodies are capped at 96 KiB.`;
  const library = el("workflow-library");
  library.replaceChildren();
  for (const value of data.catalog.workflows) {
    const row = node("article");
    row.className = "recipe-row";
    const heading = node("h2", value.title),
      details = node("div");
    details.append(node("p", value.deliverable));
    const use = node("button", "Use recipe →");
    use.type = "button";
    use.className = "secondary";
    use.addEventListener("click", () => {
      workflow.value = value.id;
      changed();
      renderRecipe();
      location.hash = "drafts";
      message(
        `${value.title} recipe selected. Draft text is unchanged; no permissions changed.`,
      );
    });
    row.append(heading, details, use);
    library.append(row);
  }
  renderRecipe();
  controls();
}
for (const field of [title, task]) field.addEventListener("input", changed);
workflow.addEventListener("change", () => {
  changed();
  renderRecipe();
});
choice.addEventListener("change", () => {
  if (choice.value) void openDraft(choice.value);
});
create.addEventListener("click", () => {
  if (!busy && canLeave()) {
    setEditor(null);
    location.hash = "drafts";
    message(
      "New local draft. Choose Save draft to persist it, or Export text for a local copy.",
    );
    title.focus();
  }
});
save.addEventListener("click", () => {
  if (busy || !bootstrap || bootstrap.read_only || !title.reportValidity())
    return;
  const fields = input(),
    requestId = id,
    version = editingVersion,
    base = revision;
  busy = true;
  ++loadingDraft;
  ++listRequest;
  controls();
  message("Saving this draft on the server…");
  void api<Draft>(`/api/drafts/${requestId}`, {
    method: "PUT",
    body: JSON.stringify({ ...fields, expected_revision: base }),
  })
    .then((draft) => {
      if (id !== requestId) return;
      revision = draft.revision;
      dirty = editingVersion !== version;
      const { task: _task, ...summary } = draft;
      summaries = [summary, ...summaries.filter((d) => d.id !== draft.id)];
      renderList();
      message(
        dirty
          ? "Earlier text saved. Your newer edits remain unsaved in the editor."
          : "Draft saved on the server. No model or coding task was started.",
      );
    })
    .catch((error) =>
      message(
        `${(error as Error).message} Editor text kept. Export before loading another version.`,
      ),
    )
    .finally(() => {
      busy = false;
      controls();
    });
});
remove.addEventListener("click", () => {
  if (
    busy ||
    !bootstrap ||
    bootstrap.read_only ||
    revision === 0 ||
    !confirm(
      "Remove this saved draft and discard unsaved editor changes? Project files are not affected.",
    )
  )
    return;
  busy = true;
  ++loadingDraft;
  ++listRequest;
  controls();
  title.disabled = task.disabled = workflow.disabled = true;
  void api(`/api/drafts/${id}?revision=${revision}`, { method: "DELETE" })
    .then(() => {
      summaries = summaries.filter((d) => d.id !== id);
      setEditor(null);
      message("Saved draft removed. No project files were changed.");
    })
    .catch((error) => message(`${(error as Error).message} Editor text kept.`))
    .finally(() => {
      busy = false;
      title.disabled = task.disabled = workflow.disabled = false;
      controls();
    });
});
el<HTMLButtonElement>("append").addEventListener("click", () => {
  const value = recipe();
  if (!value || busy) return;
  const text = `OMM / ${value.title}\n\n${value.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nDeliverable: ${value.deliverable}\nAdvisory only. No execution or permission change.`;
  const result = `${task.value}${task.value ? "\n\n" : ""}${text}`;
  if (result.length > (bootstrap?.constraints.max_task ?? 16000)) {
    message(
      "Task limit reached. Shorten or export your draft before appending.",
    );
    return;
  }
  task.value = result;
  changed();
  message(
    "Checklist appended locally. Review before saving; nothing was executed.",
  );
  task.focus();
});
el<HTMLButtonElement>("export").addEventListener("click", () => {
  const blob = new Blob(
    [`${title.value}\n\nRecipe: ${workflow.value}\n\n${task.value}\n`],
    { type: "text/plain;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob),
    link = node("a");
  link.href = url;
  link.download = "omm-task-draft.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message("Draft exported locally. No server save or execution was requested.");
});
el<HTMLButtonElement>("reload").addEventListener("click", () => {
  if (!busy) void reloadList();
});
const theme = el<HTMLButtonElement>("theme");
function setTheme(value: string): void {
  document.documentElement.dataset.theme = value === "light" ? "light" : "dark";
  theme.textContent = value === "light" ? "Dark theme" : "Light theme";
}
try {
  setTheme(localStorage.getItem("omm.typescript.theme") ?? "dark");
} catch {
  setTheme("dark");
}
theme.addEventListener("click", () => {
  const value =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(value);
  try {
    localStorage.setItem("omm.typescript.theme", value);
  } catch {
    /* Theme persistence is optional. */
  }
});
window.addEventListener("hashchange", showView);
window.addEventListener("beforeunload", (event) => {
  if (dirty) event.preventDefault();
});
window.addEventListener("pagehide", () => {
  for (const controller of requests) controller.abort();
});
showView();
controls();
void api<Bootstrap>("/api/bootstrap")
  .then((data) => {
    populate(data);
    return reloadList();
  })
  .catch((error) =>
    message(
      `Backend unavailable: ${(error as Error).message} Your local editor and export remain usable. Reload the page to reconnect.`,
    ),
  );
