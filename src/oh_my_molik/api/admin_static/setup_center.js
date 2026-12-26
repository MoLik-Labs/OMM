// Instruction catalog only: no install endpoint, executable invocation or persistence.
const INSTALL_HOSTS = new Set(['www.python.org', 'nodejs.org', 'www.rust-lang.org',
  'go.dev', 'dev.java', 'dotnet.microsoft.com', 'www.ruby-lang.org',
  'www.php.net', 'cmake.org', 'www.swift.org']);
export function validateCatalog(value) {
  if (value?.schema_version !== 1 || value.policy !== 'manual-install-only' ||
      value.automatic_install !== false || !Array.isArray(value.languages) ||
      value.languages.length > 32) throw new Error('Unsupported setup catalog.');
  const ids = new Set();
  return value.languages.map(entry => {
    if (typeof entry?.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(entry.id) || ids.has(entry.id) ||
        typeof entry.note !== 'string' || entry.note.length > 2000 ||
        typeof entry.install_url !== 'string' || entry.install_url.length > 512) throw new Error('Invalid setup entry.');
    const url = new URL(entry.install_url);
    if (url.protocol !== 'https:' || !INSTALL_HOSTS.has(url.hostname) || url.username || url.password ||
        url.port || url.search || url.hash) throw new Error('Unapproved installation documentation URL.');
    ids.add(entry.id);
    return {id: entry.id, note: entry.note, url: url.href};
  });
}

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  let catalog = [];
  function reset() {
    $('setupConsent').checked = false;
    $('setupInstructions').hidden = true;
    $('setupInstructions').removeAttribute('href');
  }
  function choose() {
    reset();
    const selected = catalog.find(entry => entry.id === $('setupLanguage').value);
    $('setupDetails').hidden = !selected;
    if (!selected) return;
    $('setupTitle').textContent = selected.id;
    $('setupNote').textContent = selected.note;
  }
  $('setupLanguage').addEventListener('change', choose);
  $('setupConsent').addEventListener('change', () => {
    const selected = catalog.find(entry => entry.id === $('setupLanguage').value);
    $('setupInstructions').hidden = !selected || !$('setupConsent').checked;
    if (selected && $('setupConsent').checked) $('setupInstructions').href = selected.url;
    else $('setupInstructions').removeAttribute('href');
  });
  $('setupLoad').addEventListener('click', async () => {
    reset(); catalog = [];
    $('setupDetails').hidden = true;
    $('setupLanguage').disabled = true;
    $('setupLanguage').replaceChildren(new Option('Loading instructions…', ''));
    $('setupLoad').disabled = true;
    $('setupStatus').textContent = 'LOADING / Static instructions only.';
    let reader;
    try {
      const response = await fetch('/admin/api/setup/catalog', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(15000), headers: {Accept: 'application/json'},
      });
      if (!response.ok || !response.body) throw new Error('Catalog unavailable.');
      reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', {fatal: true});
      let bytes = 0, text = '';
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 65536) throw new Error('Catalog too large.');
        text += decoder.decode(chunk.value, {stream: true});
      }
      catalog = validateCatalog(JSON.parse(text + decoder.decode()));
      $('setupLanguage').replaceChildren(new Option('Choose a language', ''),
        ...catalog.map(entry => new Option(entry.id, entry.id)));
      $('setupLanguage').disabled = !catalog.length;
      $('setupStatus').textContent = `${catalog.length} instruction entries. No installation or version checks performed.`;
    } catch {
      $('setupLanguage').replaceChildren(new Option('Catalog unavailable', ''));
      $('setupStatus').textContent = 'UNAVAILABLE / Could not load a valid catalog. Nothing was installed. Retry manually.';
    } finally {
      if (reader) { void reader.cancel().catch(() => {}); reader.releaseLock(); }
      $('setupLoad').disabled = false;
    }
  });
}
