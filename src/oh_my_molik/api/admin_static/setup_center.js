// Instruction catalog only: no install endpoint, executable invocation or persistence.
const INSTALL_HOSTS = new Set([
  "www.python.org",
  "nodejs.org",
  "www.rust-lang.org",
  "go.dev",
  "dev.java",
  "dotnet.microsoft.com",
  "www.ruby-lang.org",
  "www.php.net",
  "cmake.org",
  "www.swift.org",
]);
export function validateCatalog(value) {
  if (
    value?.schema_version !== 1 ||
    value.policy !== "manual-install-only" ||
    value.automatic_install !== false ||
    !Array.isArray(value.languages) ||
    value.languages.length > 32
  )
    throw new Error("Unsupported setup catalog.");
  const ids = new Set();
  return value.languages.map((entry) => {
    if (
      typeof entry?.id !== "string" ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(entry.id) ||
      ids.has(entry.id) ||
      typeof entry.executable !== "string" ||
      !/^[a-z][a-z0-9+#.-]{0,31}$/.test(entry.executable) ||
      typeof entry.note !== "string" ||
      entry.note.length > 2000 ||
      typeof entry.install_url !== "string" ||
      entry.install_url.length > 512
    )
      throw new Error("Invalid setup entry.");
    const url = new URL(entry.install_url);
    if (
      url.protocol !== "https:" ||
      !INSTALL_HOSTS.has(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    )
      throw new Error("Unapproved installation documentation URL.");
    ids.add(entry.id);
    return {
      id: entry.id,
      executable: entry.executable,
      note: entry.note,
      url: url.href,
    };
  });
}

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const nav = document.querySelector(".console-nav");
  const narrowNavigation = matchMedia("(max-width: 900px)");
  function alignNavigation() {
    const current = nav.querySelector("[aria-current=page]");
    nav.scrollLeft = narrowNavigation.matches
      ? current.offsetLeft - nav.offsetLeft
      : 0;
  }
  narrowNavigation.addEventListener("change", alignNavigation);
  alignNavigation();
  let catalog = [];
  const languageNames = {
    python: ["Python", "Py"],
    "javascript-typescript": ["JavaScript / TypeScript", "JS"],
    rust: ["Rust", "Rs"],
    go: ["Go", "Go"],
    java: ["Java", "Jv"],
    dotnet: [".NET", "C#"],
    ruby: ["Ruby", "Rb"],
    php: ["PHP", "Ph"],
    ccpp: ["C / C++", "C+"],
    swift: ["Swift", "Sw"],
  };
  function name(entry) {
    return languageNames[entry.id]?.[0] || entry.id;
  }
  function showList() {
    if (!catalog.length) {
      const empty = document.createElement("p");
      empty.className = "catalog-empty";
      empty.textContent =
        "No instruction guides are available. Reload the catalog to try again.";
      $("setupList").replaceChildren(empty);
      return;
    }
    $("setupList").replaceChildren(
      ...catalog.map((entry) => {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "toolchain-row";
        row.dataset.language = entry.id;
        row.setAttribute(
          "aria-pressed",
          String(entry.id === $("setupLanguage").value),
        );
        const mark = document.createElement("span");
        mark.className = "language-mark";
        mark.setAttribute("aria-hidden", "true");
        mark.textContent = languageNames[entry.id]?.[1] || entry.id.slice(0, 2);
        const label = document.createElement("span");
        label.className = "language-name";
        label.textContent = name(entry);
        const id = document.createElement("span");
        id.className = "language-id";
        id.textContent = entry.executable;
        label.append(id);
        const availability = document.createElement("span");
        availability.className = "availability";
        availability.textContent = "Not checked";
        const arrow = document.createElement("span");
        arrow.className = "row-arrow";
        arrow.textContent = "→";
        arrow.setAttribute("aria-hidden", "true");
        availability.append(arrow);
        row.append(mark, label, availability);
        row.addEventListener("click", () => {
          $("setupLanguage").value = entry.id;
          choose();
          if (matchMedia("(max-width: 650px)").matches)
            $("setupDetails").scrollIntoView({
              block: "start",
              behavior: "instant",
            });
        });
        return row;
      }),
    );
  }
  function reset() {
    $("setupConsent").checked = false;
    $("setupInstructions").hidden = true;
    $("setupInstructions").removeAttribute("href");
  }
  function choose() {
    reset();
    const selected = catalog.find(
      (entry) => entry.id === $("setupLanguage").value,
    );
    $("setupDetails").hidden = !selected;
    $("setupPlaceholder").hidden = !!selected;
    for (const row of $("setupList").querySelectorAll(".toolchain-row")) {
      row.setAttribute(
        "aria-pressed",
        String(row.dataset.language === selected?.id),
      );
    }
    if (!selected) return;
    $("setupTitle").textContent = name(selected);
    $("setupNote").textContent = selected.note;
  }
  $("setupLanguage").addEventListener("change", choose);
  $("setupConsent").addEventListener("change", () => {
    const selected = catalog.find(
      (entry) => entry.id === $("setupLanguage").value,
    );
    $("setupInstructions").hidden = !selected || !$("setupConsent").checked;
    if (selected && $("setupConsent").checked)
      $("setupInstructions").href = selected.url;
    else $("setupInstructions").removeAttribute("href");
  });
  $("setupLoad").addEventListener("click", async () => {
    reset();
    catalog = [];
    $("setupPlaceholder").hidden = false;
    $("setupCount").textContent = "Loading";
    $("setupList").replaceChildren();
    $("setupDetails").hidden = true;
    $("setupLanguage").disabled = true;
    $("setupLanguage").replaceChildren(new Option("Loading instructions…", ""));
    $("setupLoad").disabled = true;
    $("setupStatus").textContent = "LOADING / Static instructions only.";
    let reader;
    try {
      const response = await fetch("/admin/api/setup/catalog", {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: { Accept: "application/json" },
      });
      if (!response.ok || !response.body)
        throw new Error("Catalog unavailable.");
      reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let bytes = 0,
        text = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 65536) throw new Error("Catalog too large.");
        text += decoder.decode(chunk.value, { stream: true });
      }
      catalog = validateCatalog(JSON.parse(text + decoder.decode()));
      $("setupLanguage").replaceChildren(
        new Option("Choose a language", ""),
        ...catalog.map((entry) => new Option(name(entry), entry.id)),
      );
      $("setupLanguage").disabled = !catalog.length;
      $("setupCount").textContent = `${catalog.length} available guides`;
      $("setupLoad").firstChild.textContent = "Reload instruction catalog ";
      showList();
      $("setupStatus").textContent =
        `${catalog.length} instruction entries. No installation or version checks performed.`;
    } catch {
      $("setupCount").textContent = "Unavailable";
      $("setupLanguage").replaceChildren(new Option("Catalog unavailable", ""));
      const message = document.createElement("p");
      message.className = "catalog-empty";
      message.textContent =
        "The catalog could not be loaded. Use the button below to retry.";
      $("setupList").replaceChildren(message);
      $("setupStatus").textContent =
        "UNAVAILABLE / Could not load a valid catalog. Nothing was installed. Retry manually.";
    } finally {
      if (reader) {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      $("setupLoad").disabled = false;
    }
  });
}
