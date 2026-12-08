// Parse upstream reset hints without turning a long wait into an earlier retry.
export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== 'string' || value.length > 128) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    const delay = Number(text) * 1000;
    const at = now + delay;
    return Number.isSafeInteger(delay) && Number.isSafeInteger(at) && at <= 8640000000000000 ? at : null;
  }
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(text)) return null;
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(now, at) : null;
}
export class PreviewHTTPError extends Error {
  constructor(status, message, retryAt) {
    super(message);
    this.name = 'PreviewHTTPError';
    this.status = status;
    this.retryAt = retryAt;
  }
}
// Cloud preview client. Provider credentials stay on the OMM server.
const LOCAL = /^(ollama|llamacpp|lmstudio)\//;
export function modelsFromPayload(payload) {
  if (!Array.isArray(payload?.data) || payload.data.length > 1000) {
    throw new Error('Unsupported inventory or model limit exceeded.');
  }
  const seen = new Set();
  return payload.data.flatMap(entry => {
    const id = entry?.id;
    const ref = entry?.provider_model_ref || id;
    if (typeof id !== 'string' || !id || id.length > 256 || /[\x00-\x1f\x7f]/.test(id) || typeof ref !== 'string' || ref.length > 256 || /[\x00-\x1f\x7f]/.test(ref) || LOCAL.test(ref) || seen.has(id)) return [];
    seen.add(id);
    return [{id, ref, freeHint: ref.endsWith(':free')}];
  }).sort((a, b) => Number(!a.ref.startsWith('opencode_zen/')) - Number(!b.ref.startsWith('opencode_zen/')) || a.ref.localeCompare(b.ref));
}
export function completionText(payload) {
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== 'string') throw new Error('No plain-text completion returned. Tool execution is not supported in this preview.');
  return text.slice(0, 65536);
}
export async function requestJSON(path, {key = '', body, signal, fetcher = fetch} = {}) {
  if (!['/v1/models', '/v1/chat/completions'].includes(path)) throw new Error('Unsupported preview route.');
  const timeout = AbortSignal.timeout(60000);
  const controllerSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const headers = {Accept: 'application/json'};
  if (path === '/v1/models') headers['X-FCC-Model-View'] = 'responses';
  if (path === '/v1/chat/completions') headers['X-OMM-Route-Mode'] = 'strict';
  if (key) headers.Authorization = `Bearer ${key}`;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetcher(path, {
    method: body ? 'POST' : 'GET', headers, signal: controllerSignal,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'omit', cache: 'no-store', redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel();
    const hint = response.status === 429 ? 'Quota/rate limit reached. Wait for the provider reset; no automatic retry.'
      : response.status === 401 || response.status === 403 ? 'Check the OMM model API key and provider access.'
      : 'Check OMM provider configuration and server availability.';
    throw new PreviewHTTPError(response.status, `HTTP ${response.status}. ${hint}`,
      parseRetryAfter(response.headers.get('Retry-After')));
  }
  if (!response.body) throw new Error('Empty response.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1048576) throw new Error('Response exceeds the preview size limit.');
      text += decoder.decode(value, {stream: true});
    }
    text += decoder.decode();
    try { return JSON.parse(text); } catch { throw new Error('Unsupported JSON response.'); }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
