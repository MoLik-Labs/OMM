// Optional guidance for a draft, not a session mode or execution permission.
(() => {
  "use strict";
  const clientUrl = new URL(
    "./workflow_preview_client.js",
    document.currentScript.src,
  ).href;
  function node(tag, text, className) {
    const value = document.createElement(tag);
    if (text) value.textContent = text;
    if (className) value.className = className;
    return window.FccFormControls.configure(value);
  }
  window.OmmCodeWorkflowPicker = {
    create({ input, canInsert }) {
      const panel = node("details", "", "code-workflow-picker");
      panel.id = "codeWorkflowPicker";
      const summary = node("summary", "Workflow guidance");
      const content = node("div", "", "code-workflow-content");
      const note = node(
        "p",
        "Optional checklist only. Append to your draft, review, then Send yourself. This does not change permissions, select a model or enforce budgets.",
        "code-notice",
      );
      const load = node("button", "Load recipes", "secondary-button");
      load.type = "button";
      load.id = "codeWorkflowLoad";
      const choices = node("div", "", "code-workflow-choices");
      const workflowSelect = node("select");
      workflowSelect.id = "codeWorkflowRecipe";
      const profileSelect = node("select");
      profileSelect.id = "codeWorkflowProfile";
      workflowSelect.disabled = profileSelect.disabled = true;
      workflowSelect.append(new Option("Load recipes first", ""));
      profileSelect.append(new Option("Load preferences first", ""));
      for (const [label, select] of [
        ["Recipe", workflowSelect],
        ["Advisory profile", profileSelect],
      ]) {
        const field = node("div", "", "code-field");
        const caption = node("label", label);
        caption.htmlFor = select.id;
        field.append(caption, select);
        choices.append(field);
      }
      const preview = node("pre", "", "code-workflow-preview");
      preview.id = "codeWorkflowPreview";
      preview.tabIndex = 0;
      preview.setAttribute("role", "region");
      preview.setAttribute("aria-label", "Workflow checklist preview");
      preview.hidden = true;
      const insert = node(
        "button",
        "Append checklist to draft",
        "secondary-button",
      );
      insert.type = "button";
      insert.id = "codeWorkflowAppend";
      insert.disabled = true;
      const status = node(
        "p",
        "This picker has not loaded recipes or changed the draft.",
        "code-notice",
      );
      status.id = "codeWorkflowStatus";
      status.setAttribute("role", "status");
      const unavailable = node(
        "p",
        "Append is available when this session is synchronized and idle, with no pending send, retry, approval or settings change.",
        "code-notice",
      );
      unavailable.id = "codeWorkflowUnavailable";
      unavailable.hidden = true;
      insert.setAttribute("aria-describedby", unavailable.id);
      content.append(note, load, choices, preview, insert, status, unavailable);
      panel.append(summary, content);
      let catalog = { workflows: [], profiles: [] },
        client,
        controller,
        destroyed = false;
      const active = () => !destroyed && panel.isConnected;
      function selection() {
        return [
          catalog.workflows.find((item) => item.id === workflowSelect.value),
          catalog.profiles.find((item) => item.id === profileSelect.value),
        ];
      }
      function update() {
        const [workflow, profile] = selection();
        preview.hidden = !workflow || !profile;
        const text =
          workflow && profile && client
            ? client.checklistText(workflow, profile)
            : "";
        if (preview.textContent !== text) preview.textContent = text;
        unavailable.hidden = !workflow || !profile || canInsert();
        let tooLong = false;
        if (workflow && profile && client) {
          try {
            client.appendChecklist(input.value, workflow, profile);
          } catch {
            tooLong = true;
          }
        }
        insert.disabled =
          !active() ||
          !canInsert() ||
          !!controller ||
          !workflow ||
          !profile ||
          tooLong;
        insert.title = tooLong
          ? "Message limit: one million characters. Shorten your draft before appending."
          : "Draft only; nothing is sent until you choose Send.";
      }
      load.addEventListener("click", async () => {
        if (controller || !active()) return;
        const request = new AbortController();
        controller = request;
        catalog = { workflows: [], profiles: [] };
        workflowSelect.replaceChildren(new Option("Loading…", ""));
        profileSelect.replaceChildren(new Option("Loading…", ""));
        load.disabled = workflowSelect.disabled = profileSelect.disabled = true;
        status.textContent =
          "Loading static registry data. No task is uploaded.";
        update();
        try {
          client = await import(clientUrl);
          request.signal.throwIfAborted();
          const loaded = await client.loadWorkflowCatalog({
            signal: request.signal,
          });
          if (!active() || request.signal.aborted) return;
          catalog = loaded;
          workflowSelect.replaceChildren(
            new Option("Choose a recipe", ""),
            ...catalog.workflows.map((item) => new Option(item.title, item.id)),
          );
          profileSelect.replaceChildren(
            new Option("Choose a profile", ""),
            ...catalog.profiles.map((item) => new Option(item.id, item.id)),
          );
          if (catalog.profiles.some((item) => item.id === "balanced"))
            profileSelect.value = "balanced";
          workflowSelect.disabled = profileSelect.disabled =
            !catalog.workflows.length;
          status.textContent = catalog.workflows.length
            ? "Choose a recipe to preview before appending. Nothing has run."
            : "No recipes available. Reload manually to try again.";
        } catch {
          if (!active()) return;
          workflowSelect.replaceChildren(new Option("Catalog unavailable", ""));
          profileSelect.replaceChildren(new Option("Catalog unavailable", ""));
          status.textContent = request.signal.aborted
            ? "Loading cancelled. Reload recipes manually."
            : "Registry unavailable or invalid. Retry manually; your draft is unchanged.";
        } finally {
          if (controller === request) controller = undefined;
          if (active()) {
            load.disabled = false;
            update();
          }
        }
      });
      for (const select of [workflowSelect, profileSelect])
        select.addEventListener("change", () => {
          update();
          status.textContent =
            "Preview only. Advisory budgets are not enforced; existing session permissions remain unchanged.";
        });
      insert.addEventListener("click", () => {
        const [workflow, profile] = selection();
        if (
          !active() ||
          !canInsert() ||
          controller ||
          !workflow ||
          !profile ||
          !client
        )
          return;
        try {
          input.value = client.appendChecklist(input.value, workflow, profile);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
          status.textContent =
            "Checklist appended to this draft only. Review it before Send. Permissions and model settings are unchanged.";
        } catch {
          status.textContent =
            "Message is too long to append guidance. Shorten the draft first.";
        }
        update();
      });
      return {
        panel,
        update,
        cancel() {
          controller?.abort();
          update();
        },
        destroy() {
          destroyed = true;
          controller?.abort();
        },
      };
    },
  };
})();
