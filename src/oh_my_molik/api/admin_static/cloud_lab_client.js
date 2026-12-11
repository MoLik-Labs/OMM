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
  if (!Array.isArray(payload?.choices) || payload.choices.length !== 1) throw new Error('Expected one plain-text completion.');
  const choice = payload.choices[0];
  const message = choice?.message;
  if (message?.tool_calls || message?.function_call ||
      (choice?.finish_reason != null && !['stop', 'length'].includes(choice.finish_reason))) {
    throw new Error('Non-text completion is not supported; no tool was executed.');
  }
  const text = message?.content;
  if (typeof text !== 'string') throw new Error('No plain-text completion returned. Tool execution is not supported in this preview.');
  if (text.length > 65536) throw new Error('Completion text exceeds preview limit.');
  return text;
}
async function openResponse(path, {key = '', body, signal, fetcher = fetch} = {}) {
  if (!['/v1/models', '/v1/chat/completions'].includes(path)) throw new Error('Unsupported preview route.');
  const timeout = AbortSignal.timeout(60000);
  const controllerSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  controllerSignal.throwIfAborted();
  const headers = {Accept: body?.stream ? 'text/event-stream' : 'application/json'};
  if (path === '/v1/models') headers['X-FCC-Model-View'] = 'responses';
  if (path === '/v1/chat/completions') headers['X-OMM-Route-Mode'] = 'strict';
  if (key) headers.Authorization = `Bearer ${key}`;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetcher(path, {
    method: body ? 'POST' : 'GET', headers, signal: controllerSignal,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'omit', cache: 'no-store', redirect: 'error',
  });
  if (controllerSignal.aborted) {
    void response.body?.cancel().catch(() => {});
    controllerSignal.throwIfAborted();
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    const hint = response.status === 429 ? 'Quota/rate limit reached. Wait for the provider reset; no automatic retry.'
      : response.status === 401 || response.status === 403 ? 'Check the OMM model API key and provider access.'
      : 'Check OMM provider configuration and server availability.';
    throw new PreviewHTTPError(response.status, `HTTP ${response.status}. ${hint}`,
      parseRetryAfter(response.headers.get('Retry-After')));
  }
  return {response, signal: controllerSignal};
}
// Explicitly wake stalled body reads on user abort OR the shared request timeout.
// Remove the listener on every exit; cancellation is best-effort, not a billing guarantee.
function cancellableReader(body, signal) {
  const reader = body.getReader();
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, {once: true});
  return {
    async read() {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      return chunk;
    },
    close() {
      signal.removeEventListener('abort', abort);
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    },
  };
}
export async function requestJSON(path, options = {}) {
  const {response, signal} = await openResponse(path, options);
  if (!response.body) throw new Error('Empty response.');
  const reader = cancellableReader(response.body, signal);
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
    reader.close();
  }
}

// Text-only SSE preview. Tool calls are never executed or silently treated as text.
export async function streamCompletion({model, prompt, key = '', signal, onText, onFinish, fetcher = fetch}) {
  const {response, signal: requestSignal} = await openResponse('/v1/chat/completions', {
    key, signal, fetcher,
    body: {model, messages: [{role: 'user', content: prompt}], stream: true, max_tokens: 1024},
  });
  if (!response.body) throw new Error('Empty stream response.');
  if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('text/event-stream')) {
    void response.body.cancel().catch(() => {});
    throw new Error('Expected an SSE response.');
  }
  const reader = cancellableReader(response.body, requestSignal);
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let buffer = '', lines = [], bytes = 0, text = '', done = false, finished = false;
  let eventType = '', frameSize = 0, skipLF = false, finishReason;
  function event() {
    const data = lines.join('\n'); lines = [];
    const type = eventType; eventType = ''; frameSize = 0;
    if (type && type !== 'message') throw new Error('Unsupported SSE event type.');
    if (!data) return;
    if (data === '[DONE]') { done = true; return; }
    let value;
    try { value = JSON.parse(data); } catch { throw new Error('Malformed SSE JSON.'); }
    if (!value || value.error || !Array.isArray(value.choices)) throw new Error('Unsupported stream event.');
    if (value.choices.length > 1) throw new Error('Multiple choices are not supported.');
    const choice = value.choices[0];
    if (!choice) return;
    const delta = choice.delta;
    if (!delta || typeof delta !== 'object' || delta.tool_calls || delta.function_call ||
        ['tool_calls', 'function_call', 'content_filter'].includes(choice.finish_reason)) {
      throw new Error('Non-text stream result is not supported; no tool was executed.');
    }
    if (delta.content != null && typeof delta.content !== 'string') throw new Error('Unsupported text delta.');
    if (finished && delta.content) throw new Error('Text arrived after completion.');
    if (delta.content) {
      text += delta.content;
      if (text.length > 65536) throw new Error('Stream text exceeds preview limit.');
      requestSignal.throwIfAborted();
      onText(text);
    }
    if (choice.finish_reason != null) {
      if (!['stop', 'length'].includes(choice.finish_reason)) throw new Error('Unsupported stream finish reason.');
      finished = true;
      finishReason = choice.finish_reason;
    }
  }
  function consume(chunk) {
    buffer += chunk;
    for (;;) {
      // CR is a delimiter on its own; swallow one subsequent LF, even when
      // CR/LF are delivered in separate network chunks.
      if (skipLF && buffer.length) {
        if (buffer.startsWith('\n')) buffer = buffer.slice(1);
        skipLF = false;
      }
      const end = buffer.search(/[\r\n]/);
      if (end < 0 || done) break;
      if (end > 131072) throw new Error('SSE line exceeds preview limit.');
      const line = buffer.slice(0, end);
      skipLF = buffer[end] === '\r';
      buffer = buffer.slice(end + 1);
      frameSize += line.length + 1;
      if (frameSize > 262144) throw new Error('SSE frame exceeds preview limit.');
      if (!line) event();
      else if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''));
      else if (line === 'data') lines.push('');
      else if (line.startsWith('event:')) eventType = line.slice(6).replace(/^ /, '');
    }
    if (!done && buffer.length > 131072) throw new Error('SSE line exceeds preview limit.');
  }
  try {
    requestSignal.throwIfAborted();
    while (!done) {
      const chunk = await reader.read();
      requestSignal.throwIfAborted();
      if (chunk.done) { consume(decoder.decode()); break; }
      bytes += chunk.value.byteLength;
      if (bytes > 1048576) throw new Error('Stream response exceeds preview limit.');
      consume(decoder.decode(chunk.value, {stream: true}));
    }
    if (!done || !finished) throw new Error('Stream ended without a confirmed completion; no automatic retry.');
    onFinish?.({finishReason, characters: text.length});
    return text;
  } finally {
    reader.close();
  }
}
