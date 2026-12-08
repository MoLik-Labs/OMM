import {modelsFromPayload, requestJSON, completionText} from './cloud_lab_client.js';
const $ = id => document.getElementById(id);
let models = [], active;
function status(text) { $('status').textContent = text; }
function render() {
  const query = $('filter').value.toLowerCase();
  const visible = models.filter(m => m.ref.toLowerCase().includes(query) && (!$('freeOnly').checked || m.freeHint));
  const previous = $('model').value;
  $('model').replaceChildren(...visible.map(m => new Option(m.ref + (m.freeHint ? ' [FREE ID HINT]' : ' [CHECK PRICING]'), m.id)));
  if (visible.some(m => m.id === previous)) $('model').value = previous;
  if (!visible.length) $('model').add(new Option('Không có model phù hợp', ''));
  $('model').disabled = !!active || !visible.length;
  $('count').textContent = `${visible.length} / ${models.length} cloud model(s). Catalog không bảo đảm giá/quota.`;
  controls();
}
function controls() {
  $('load').disabled = !!active;
  $('send').disabled = !!active || !$('model').value || !models.some(m=>m.id === $('model').value);
  $('stop').disabled = !active;
  $('model').disabled = !!active || !$('model').value;
}
function safeError(error) {
  if (error?.name === 'AbortError') return 'CANCELLED / Client đã ngừng chờ. Upstream có thể đã xử lý hoặc tính phí.';
  if (error?.name === 'TimeoutError') return 'TIMEOUT / Đã ngừng chờ sau 60s. Không tự retry.';
  // requestJSON emits bounded, static error messages; never display a raw fetch error.
  return error instanceof TypeError ? 'NETWORK ERROR / Kiểm tra kết nối OMM.' : String(error.message || 'Request failed.').slice(0, 250);
}
async function run(task) {
  if (active) return;
  const controller = new AbortController(); active = controller; controls();
  try { await task(controller.signal); }
  catch (error) {
    if ($('timing').textContent === 'WAITING / NON-STREAMING') $('timing').textContent = 'STOPPED / NO AUTOMATIC RETRY';
    status(safeError(error));
  }
  finally { active = undefined; controls(); }
}
$('load').addEventListener('click', () => run(async signal => {
  models = []; render(); status('LOADING / Đang đọc catalog OMM thật…');
  const payload = await requestJSON('/v1/models', {key: $('apiKey').value, signal});
  signal.throwIfAborted();
  models = modelsFromPayload(payload);
  render(); status(models.length ? 'CONNECTED / Chọn model và kiểm tra giá/quota trước khi gửi.' : 'EMPTY / Cấu hình provider cloud trong OMM, rồi tải lại.');
}));
$('promptForm').addEventListener('submit', event => {
  event.preventDefault();
  const model = $('model').value, prompt = $('prompt').value.trim();
  if (!prompt || prompt.length > 8000 || !$('consent').checked || !models.some(m=>m.id===model)) return;
  run(async signal => {
    $('response').textContent = ''; $('timing').textContent = 'WAITING / NON-STREAMING';
    status(`RUNNING / ${model}`);
    const start = performance.now();
    const payload = await requestJSON('/v1/chat/completions', {
      key: $('apiKey').value, signal,
      body: {model, messages: [{role:'user',content:prompt}], stream:false, max_tokens:1024},
    });
    signal.throwIfAborted();
    $('response').textContent = completionText(payload);
    $('timing').textContent = `${((performance.now()-start)/1000).toFixed(1)}s / ${model}`;
    status('COMPLETE / Một request. Không tự gọi tiếp hoặc chạy tool.');
  });
});
$('stop').addEventListener('click', () => active?.abort());
$('clear').addEventListener('click', () => {
  active?.abort(); $('apiKey').value=''; $('prompt').value=''; $('response').textContent='Đã xóa nội dung trong tab.';
  $('consent').checked=false; $('timing').textContent='CLEARED';
});
$('filter').addEventListener('input', render);
$('freeOnly').addEventListener('change', render);
$('model').addEventListener('change', () => { $('consent').checked=false; });
document.addEventListener('visibilitychange', () => { if(document.hidden) { $('apiKey').value=''; active?.abort(); } });
window.addEventListener('pagehide', () => { $('apiKey').value=''; active?.abort(); });
