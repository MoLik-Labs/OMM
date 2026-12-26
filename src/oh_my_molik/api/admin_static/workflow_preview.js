import {
  loadWorkflowCatalog,
  checklistText,
} from "./workflow_preview_client.js";
const $ = (id) => document.getElementById(id);
let catalog = { workflows: [], profiles: [] },
  selected = "",
  controller;
function selection() {
  return {
    workflow: catalog.workflows.find((item) => item.id === selected),
    profile: catalog.profiles.find(
      (item) => item.id === $("workflowProfile").value,
    ),
  };
}
function render() {
  const { workflow, profile } = selection();
  $("recipeDetails").hidden = !workflow;
  $("recipePlaceholder").hidden = !!workflow;
  $("workflowCopy").disabled = !!controller || !workflow || !profile;
  $("localBudgetWarning").hidden = profile?.id !== "local-expanded";
  for (const button of $("workflowList").querySelectorAll("button")) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.workflow === selected),
    );
  }
  if (workflow) {
    $("workflowTitle").textContent = workflow.title;
    $("workflowDeliverable").textContent = workflow.deliverable;
    $("workflowSteps").replaceChildren(
      ...workflow.steps.map((step) => {
        const item = document.createElement("li");
        item.textContent = step;
        return item;
      }),
    );
  }
  for (const [id, key] of [
    ["budgetInput", "input_tokens"],
    ["budgetOutput", "output_tokens"],
    ["budgetReserve", "reserve_tokens"],
  ]) {
    $(id).textContent = profile ? profile[key].toLocaleString("en-US") : "—";
  }
}
$("workflowLoad").addEventListener("click", async () => {
  if (controller) return;
  controller = new AbortController();
  selected = "";
  catalog = { workflows: [], profiles: [] };
  $("workflowLoad").disabled = true;
  $("workflowProfile").disabled = true;
  $("workflowProfile").replaceChildren(new Option("Loading preferences…", ""));
  $("workflowList").replaceChildren();
  $("recipeCount").textContent = "Loading";
  $("workflowStatus").textContent =
    "LOADING / Registry data only. No execution.";
  render();
  try {
    catalog = await loadWorkflowCatalog({ signal: controller.signal });
    $("workflowList").replaceChildren(
      ...catalog.workflows.map((workflow) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "recipe-choice";
        button.dataset.workflow = workflow.id;
        button.setAttribute("aria-pressed", "false");
        const title = document.createElement("span");
        title.textContent = workflow.title;
        const count = document.createElement("small");
        count.textContent = `${workflow.steps.length} steps`;
        button.append(title, count);
        button.addEventListener("click", () => {
          selected = workflow.id;
          render();
          $("workflowStatus").textContent =
            "PREVIEW / Guidance only. Session permissions are unchanged.";
        });
        return button;
      }),
    );
    if (!catalog.workflows.length) {
      const empty = document.createElement("p");
      empty.className = "recipe-empty";
      empty.textContent =
        "No recipes are available. Reload the registry to try again.";
      $("workflowList").append(empty);
    }
    $("workflowProfile").replaceChildren(
      new Option("Choose a profile", ""),
      ...catalog.profiles.map((profile) => new Option(profile.id, profile.id)),
    );
    if (catalog.profiles.some((profile) => profile.id === "balanced"))
      $("workflowProfile").value = "balanced";
    $("workflowProfile").disabled = !catalog.workflows.length;
    $("recipeCount").textContent = String(catalog.workflows.length);
    $("workflowStatus").textContent =
      "READY / Choose a recipe. No task has been submitted.";
  } catch {
    $("recipeCount").textContent = "Unavailable";
    $("workflowProfile").replaceChildren(new Option("Catalog unavailable", ""));
    const empty = document.createElement("p");
    empty.className = "recipe-empty";
    empty.textContent =
      "The registry could not be loaded. Retry using Load recipes.";
    $("workflowList").replaceChildren(empty);
    $("workflowStatus").textContent =
      "UNAVAILABLE / Could not load a valid registry. Retry manually.";
  } finally {
    controller = undefined;
    $("workflowLoad").disabled = false;
    render();
  }
});
$("workflowProfile").addEventListener("change", () => {
  render();
  $("workflowStatus").textContent =
    "PREVIEW / Budget preferences only; not model-verified or enforced.";
});
$("workflowCopy").addEventListener("click", async () => {
  const { workflow, profile } = selection();
  if (!workflow || !profile || controller) return;
  const text = checklistText(workflow, profile);
  try {
    await navigator.clipboard.writeText(text);
    const current = selection();
    if (current.workflow === workflow && current.profile === profile) {
      $("workflowStatus").textContent =
        "COPIED / Recipe and advisory budget only. Nothing was executed.";
    }
  } catch {
    $("workflowStatus").textContent =
      "COPY UNAVAILABLE / Select the displayed checklist manually.";
  }
});
window.addEventListener("pagehide", () => controller?.abort());
