// Read-only workflow catalog transport. Never sends task text or provider credentials.
export async function loadWorkflowCatalog({ fetcher = fetch, signal } = {}) {
  const timeout = AbortSignal.timeout(15000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  combined.throwIfAborted();
  const response = await fetcher("/admin/api/workflows", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "application/json" },
    signal: combined,
  });
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw new Error("Workflow catalog is unavailable. Retry manually.");
  }
  const reader = response.body.getReader();
  const abort = () => {
    void reader.cancel().catch(() => {});
  };
  combined.addEventListener("abort", abort, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    text = "";
  try {
    combined.throwIfAborted();
    for (;;) {
      const chunk = await reader.read();
      combined.throwIfAborted();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 65536)
        throw new Error("Workflow catalog exceeds the size limit.");
      text += decoder.decode(chunk.value, { stream: true });
    }
    return validateWorkflowCatalog(JSON.parse(text + decoder.decode()));
  } finally {
    combined.removeEventListener("abort", abort);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
function boundedText(value, max) {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    value.length <= max &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  );
}
function validId(value) {
  return typeof value === "string" && /^[a-z][a-z-]{0,63}$/.test(value);
}
export function validateWorkflowCatalog(value) {
  if (
    value?.schema_version !== 1 ||
    value.execution_enabled !== false ||
    !Array.isArray(value.workflows) ||
    value.workflows.length > 32 ||
    !Array.isArray(value.profiles) ||
    !value.profiles.length ||
    value.profiles.length > 16
  ) {
    throw new Error("Unsupported workflow catalog.");
  }
  const workflows = new Set(),
    profiles = new Set();
  return {
    workflows: value.workflows.map((item) => {
      if (
        !validId(item?.id) ||
        workflows.has(item.id) ||
        !boundedText(item.title, 100) ||
        !boundedText(item.deliverable, 2000) ||
        !Array.isArray(item.steps) ||
        !item.steps.length ||
        item.steps.length > 20 ||
        !item.steps.every((step) => boundedText(step, 2000))
      ) {
        throw new Error("Invalid workflow recipe.");
      }
      workflows.add(item.id);
      return {
        id: item.id,
        title: item.title,
        deliverable: item.deliverable,
        steps: [...item.steps],
      };
    }),
    profiles: value.profiles.map((item) => {
      if (
        !validId(item?.id) ||
        profiles.has(item.id) ||
        !["input_tokens", "output_tokens", "reserve_tokens"].every(
          (key) =>
            Number.isSafeInteger(item[key]) &&
            item[key] > 0 &&
            item[key] <= 1048576,
        )
      ) {
        throw new Error("Invalid workflow resource profile.");
      }
      profiles.add(item.id);
      return {
        id: item.id,
        input_tokens: item.input_tokens,
        output_tokens: item.output_tokens,
        reserve_tokens: item.reserve_tokens,
      };
    }),
  };
}
export function checklistText(workflow, profile) {
  return [
    `OMM / ${workflow.title}`,
    "Recipe guidance only. No execution or permissions enabled.",
    "",
    ...workflow.steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    `Deliverable: ${workflow.deliverable}`,
    "",
    `Resource preference: ${profile.id}`,
    `Preferred input: ${profile.input_tokens}; output: ${profile.output_tokens}; reserve: ${profile.reserve_tokens} tokens.`,
    "Advisory only: verify actual model limits and host resources. These budgets are not enforced.",
  ].join("\n");
}

// Pure draft composition; sending remains the coding composer's explicit action.
export function appendChecklist(draft, workflow, profile) {
  const text = `${draft}${draft ? "\n\n" : ""}${checklistText(workflow, profile)}`;
  if (text.length > 1000000)
    throw new Error("Message is too long to append guidance.");
  return text;
}
