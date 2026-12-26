import {
  modelsFromPayload,
  requestJSON,
  completionText,
  PreviewHTTPError,
  streamCompletion,
} from "./cloud_lab_client.js";
const $ = (id) => document.getElementById(id);
let models = [],
  active,
  cooldownTimer;
let latestOutput = "";
function output(text) {
  latestOutput = text;
  $("exportStatus").textContent = "";
  $("response").textContent = text;
  $("copy").disabled = !text || !!active;
  $("download").disabled = !text || !!active;
}
let catalogRetryAt = 0;
const modelCooldowns = new Map();
function updateCooldowns() {
  clearTimeout(cooldownTimer);
  for (const [id, at] of modelCooldowns)
    if (at <= Date.now()) modelCooldowns.delete(id);
  controls();
  if (catalogRetryAt > Date.now() || modelCooldowns.size)
    cooldownTimer = setTimeout(updateCooldowns, 1000);
}
function status(text) {
  $("status").textContent = text;
}
function render() {
  const query = $("filter").value.toLowerCase();
  const visible = models.filter(
    (m) =>
      m.ref.toLowerCase().includes(query) &&
      (!$("freeOnly").checked || m.freeHint),
  );
  const previous = $("model").value;
  $("model").replaceChildren(
    ...visible.map(
      (m) =>
        new Option(
          m.ref + (m.freeHint ? " [FREE ID HINT]" : " [CHECK PRICING]"),
          m.id,
        ),
    ),
  );
  if (visible.some((m) => m.id === previous)) $("model").value = previous;
  if (!visible.length) $("model").add(new Option("No matching models", ""));
  $("model").disabled = !!active || !visible.length;
  $("count").textContent =
    `${visible.length} / ${models.length} cloud model(s). Catalog does not guarantee pricing or quota.`;
  if ($("model").value !== previous) $("consent").checked = false;
  controls();
}
function controls() {
  const now = Date.now();
  const modelWait = Math.max(
    0,
    (modelCooldowns.get($("model").value) || 0) - now,
  );
  const catalogWait = Math.max(0, catalogRetryAt - now);
  $("cooldown").textContent =
    catalogWait || modelWait
      ? `COOLDOWN / ${catalogWait ? "Catalog" : "Model"}: ${Math.ceil((catalogWait || modelWait) / 1000)}s. No automatic retry. Send manually after the wait.`
      : "COOLDOWN / No reset hint is pending. Provider quotas still apply.";
  $("load").disabled = !!active || catalogWait > 0;
  $("send").disabled =
    !!active ||
    modelWait > 0 ||
    !$("model").value ||
    !models.some((m) => m.id === $("model").value);
  $("stop").disabled = !active;
  $("stream").disabled = !!active;
  for (const id of ["filter", "freeOnly", "consent", "apiKey"]) {
    $(id).disabled = !!active;
  }
  $("copy").disabled = !!active || !latestOutput;
  $("download").disabled = !!active || !latestOutput;
  $("model").disabled = !!active || !$("model").value;
}
function safeError(error) {
  if (error?.name === "AbortError")
    return "CANCELLED / Client stopped waiting. The provider may still process or bill this request.";
  if (error?.name === "TimeoutError")
    return "TIMEOUT / Stopped waiting after 60s. No automatic retry.";
  // requestJSON emits bounded, static error messages; never display a raw fetch error.
  return error instanceof TypeError
    ? "NETWORK ERROR / Check your connection to OMM."
    : String(error.message || "Request failed.").slice(0, 250);
}
async function run(task, scope) {
  if (active) return;
  const controller = new AbortController();
  active = controller;
  controls();
  try {
    await task(controller.signal);
  } catch (error) {
    if (
      error instanceof PreviewHTTPError &&
      error.status === 429 &&
      error.retryAt > Date.now()
    ) {
      if (scope?.catalog) catalogRetryAt = error.retryAt;
      else if (scope?.model) modelCooldowns.set(scope.model, error.retryAt);
      updateCooldowns();
    }
    if (
      $("timing").textContent.startsWith("WAITING /") ||
      $("timing").textContent === "STREAMING / PARTIAL"
    )
      $("timing").textContent = "STOPPED / NO AUTOMATIC RETRY";
    status(safeError(error));
  } finally {
    active = undefined;
    controls();
  }
}
$("load").addEventListener("click", () => {
  if (catalogRetryAt > Date.now()) return;
  return run(
    async (signal) => {
      models = [];
      render();
      status("LOADING / Loading the configured OMM catalog…");
      const payload = await requestJSON("/v1/models", {
        key: $("apiKey").value,
        signal,
      });
      signal.throwIfAborted();
      models = modelsFromPayload(payload);
      render();
      status(
        models.length
          ? "CONNECTED / Choose a model and check pricing/quota before sending."
          : "EMPTY / Configure a cloud provider in OMM, then reload.",
      );
    },
    { catalog: true },
  );
});
$("promptForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const model = $("model").value,
    prompt = $("prompt").value.trim();
  const streaming = $("stream").checked;
  if ((modelCooldowns.get(model) || 0) > Date.now()) return;
  if (
    !prompt ||
    prompt.length > 8000 ||
    !$("consent").checked ||
    !models.some((m) => m.id === model)
  )
    return;
  run(
    async (signal) => {
      output("");
      $("timing").textContent = streaming
        ? "WAITING / STREAMING"
        : "WAITING / NON-STREAMING";
      status(`RUNNING / ${model}`);
      const start = performance.now();
      let firstTextAt, finishReason;
      if (streaming) {
        await streamCompletion({
          model,
          prompt,
          key: $("apiKey").value,
          signal,
          onFinish: (info) => {
            finishReason = info.finishReason;
          },
          onText: (text) => {
            firstTextAt ??= performance.now();
            output(text);
            $("timing").textContent = "STREAMING / PARTIAL";
            status(
              "STREAMING / Partial response. No tool execution or automatic retry.",
            );
          },
        });
      } else {
        const payload = await requestJSON("/v1/chat/completions", {
          key: $("apiKey").value,
          signal,
          body: {
            model,
            messages: [{ role: "user", content: prompt }],
            stream: false,
            max_tokens: 1024,
          },
        });
        signal.throwIfAborted();
        output(completionText(payload));
        finishReason = payload?.choices?.[0]?.finish_reason;
      }
      signal.throwIfAborted();
      const first =
        firstTextAt == null
          ? ""
          : ` / FIRST TEXT ${((firstTextAt - start) / 1000).toFixed(2)}s`;
      $("timing").textContent =
        `${((performance.now() - start) / 1000).toFixed(1)}s${first} / ${latestOutput.length} chars / ${model}`;
      status(
        finishReason === "length"
          ? "TRUNCATED / Token limit reached. The response may be incomplete; no automatic continuation."
          : "COMPLETE / One request. No automatic continuation or tool execution.",
      );
    },
    { model },
  );
});
$("stop").addEventListener("click", () => active?.abort());
$("clear").addEventListener("click", () => {
  active?.abort();
  $("apiKey").value = "";
  $("prompt").value = "";
  output("");
  $("response").textContent = "Tab content cleared.";
  $("consent").checked = false;
  $("timing").textContent = "CLEARED";
});
$("filter").addEventListener("input", render);
$("freeOnly").addEventListener("change", render);
$("model").addEventListener("change", () => {
  $("consent").checked = false;
  controls();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    $("apiKey").value = "";
    active?.abort();
  }
});
window.addEventListener("pagehide", () => {
  $("apiKey").value = "";
  active?.abort();
});

controls();

$("copy").addEventListener("click", async () => {
  if (!latestOutput || active) return;
  try {
    await navigator.clipboard.writeText(latestOutput);
    $("exportStatus").textContent =
      "COPIED / Response text only; no key or prompt included.";
  } catch {
    $("exportStatus").textContent =
      "COPY UNAVAILABLE / Select the text manually or download a .txt file.";
  }
});
$("download").addEventListener("click", () => {
  if (!latestOutput || active) return;
  const url = URL.createObjectURL(
    new Blob([latestOutput], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "omm-response.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("exportStatus").textContent =
    "EXPORTED / Response text only. Review generated code before running it.";
});
