import type {
  Bootstrap,
  Draft,
  DraftBackup,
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
const BACKUP_BYTES = 4 * 1024 * 1024;
const backupFile = el<HTMLInputElement>("backup-file");
const backupConsent = el<HTMLInputElement>("backup-consent");
let selectedBackup: DraftBackup | null = null;
let backupSelection = 0;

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
  const canRestore = !!bootstrap && !bootstrap.read_only;
  el<HTMLButtonElement>("backup-download").disabled =
    busy || !bootstrap || summaries.length === 0;
  backupFile.disabled = busy || !canRestore;
  backupConsent.disabled = busy || !canRestore || !selectedBackup;
  el<HTMLButtonElement>("backup-restore").disabled =
    busy ||
    !canRestore ||
    !selectedBackup ||
    !backupConsent.checked ||
    summaries.length > 0;
  el("backup-availability").textContent = !bootstrap
    ? "Connect to the backend to check restore availability."
    : bootstrap.read_only
      ? "Public preview cannot restore or expose saved drafts."
      : summaries.length > 0
        ? "Restore is blocked while server drafts exist. Download their backup before removing anything; there is no replace-all action."
        : "The server list is empty. Restore validates the entire file before one atomic save. No automatic retry.";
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
function downloadFile(contents: string, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = node("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function inspectBackup(value: unknown): DraftBackup {
  if (!bootstrap || !value || typeof value !== "object" || Array.isArray(value))
    throw new Error(
      "Choose a version 1 OMM draft backup, not a store file or configuration export.",
    );
  const b = value as Record<string, unknown>;
  if (
    Object.keys(b).some(
      (key) =>
        !["format", "schema_version", "exported_at", "drafts"].includes(key),
    ) ||
    b.format !== "omm.draft-backup" ||
    b.schema_version !== 1 ||
    typeof b.exported_at !== "string" ||
    b.exported_at.length > 40 ||
    !Number.isFinite(Date.parse(b.exported_at)) ||
    !Array.isArray(b.drafts) ||
    b.drafts.length < 1 ||
    b.drafts.length > bootstrap.constraints.max_drafts
  )
    throw new Error(
      "Unsupported backup. Choose a version 1 OMM backup with 1–32 drafts.",
    );
  for (const item of b.drafts as unknown[]) {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new Error("Invalid backup entry.");
    const d = item as Record<string, unknown>;
    if (
      Object.keys(d).some(
        (key) => !["title", "task", "workflow"].includes(key),
      ) ||
      typeof d.title !== "string" ||
      !d.title.trim() ||
      d.title.length > bootstrap.constraints.max_title ||
      d.title.includes("\0") ||
      typeof d.task !== "string" ||
      d.task.length > bootstrap.constraints.max_task ||
      d.task.includes("\0") ||
      typeof d.workflow !== "string" ||
      !bootstrap.catalog.workflows.some((w) => w.id === d.workflow)
    )
      throw new Error(
        "Invalid backup title, text, workflow or extra fields. Nothing was uploaded.",
      );
  }
  return value as DraftBackup;
}
backupFile.addEventListener("change", () => {
  const selection = ++backupSelection;
  selectedBackup = null;
  backupConsent.checked = false;
  el("backup-preview").replaceChildren();
  el("backup-preview").hidden = true;
  controls();
  const file = backupFile.files?.[0];
  el("backup-file-status").textContent = file
    ? "Reading and checking the selected file locally…"
    : "No file selected. Nothing was uploaded.";
  if (!file) return;
  if (file.size > BACKUP_BYTES) {
    el("backup-file-status").textContent =
      "Backup exceeds 4 MiB. Nothing was uploaded.";
    return;
  }
  void file
    .arrayBuffer()
    .then((bytes) => {
      if (selection !== backupSelection) return;
      const value: unknown = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
      selectedBackup = inspectBackup(value);
      el("backup-preview").hidden = false;
      for (const draft of selectedBackup.drafts)
        el("backup-preview").append(node("li", draft.title));
      el("backup-file-status").textContent =
        `${selectedBackup.drafts.length} draft ${selectedBackup.drafts.length === 1 ? "copy" : "copies"} selected. No upload yet. Review the list and consent before restoring.`;
      controls();
    })
    .catch(() => {
      if (selection !== backupSelection) return;
      selectedBackup = null;
      el("backup-file-status").textContent =
        "Unsupported or invalid UTF-8 draft backup. Nothing was uploaded. Choose an OMM draft backup with no extra fields.";
      controls();
    });
});
backupConsent.addEventListener("change", controls);
el<HTMLButtonElement>("backup-download").addEventListener("click", () => {
  if (busy || !bootstrap || summaries.length === 0) return;
  busy = true;
  controls();
  void api<DraftBackup>("/api/drafts/backup")
    .then((value) => {
      downloadFile(
        JSON.stringify(value),
        "application/json;charset=utf-8",
        "omm-drafts-backup.json",
      );
      message(
        "Saved-draft backup downloaded. Unsaved editor text was not included. Keep the plaintext file private.",
      );
    })
    .catch((error) =>
      message(
        `Backup download failed: ${(error as Error).message} Editor text kept.`,
      ),
    )
    .finally(() => {
      busy = false;
      controls();
    });
});
el<HTMLButtonElement>("backup-restore").addEventListener("click", () => {
  if (
    busy ||
    !bootstrap ||
    bootstrap.read_only ||
    !selectedBackup ||
    !backupConsent.checked ||
    summaries.length > 0
  )
    return;
  const payload = selectedBackup;
  busy = true;
  ++loadingDraft;
  ++listRequest;
  controls();
  void api<{ drafts: DraftSummary[]; imported: number }>(
    "/api/drafts/restore",
    { method: "POST", body: JSON.stringify(payload) },
  )
    .then((result) => {
      summaries = result.drafts;
      // Recovered records have fresh identities; never leave a stale editor attached to an old server id.
      id = crypto.randomUUID();
      revision = 0;
      dirty = dirty || !!task.value || title.value !== "Untitled task";
      ++editingVersion;
      ++backupSelection;
      selectedBackup = null;
      backupFile.value = "";
      backupConsent.checked = false;
      el("backup-preview").replaceChildren();
      el("backup-preview").hidden = true;
      el("backup-file-status").textContent =
        `Restored ${result.imported} draft ${result.imported === 1 ? "copy" : "copies"} with new identifiers. The backup file was not retained by the server.`;
      renderList();
      message(
        `Restored ${result.imported} draft ${result.imported === 1 ? "copy" : "copies"}. Your current editor text was kept as an unsaved local draft. Choose a restored draft explicitly to open it.`,
      );
    })
    .catch((error) =>
      message(
        `${(error as Error).message} Editor text kept. If the response was interrupted, refresh the list before retrying; restore never overwrites a nonempty list.`,
      ),
    )
    .finally(() => {
      busy = false;
      controls();
    });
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
