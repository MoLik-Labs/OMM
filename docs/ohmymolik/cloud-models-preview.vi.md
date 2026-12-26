# OMM Cloud Models Preview

## Truy cập

Mở `/admin/cloud-lab` trên OMM, hoặc bấm `[ CLOUD MODELS / PREVIEW ]` ở sidebar.
Trang dùng giao diện ASCII/monospace, cloud-first, ưu tiên OpenCode Zen trong
catalog và hỗ trợ các cloud provider đã có trong OMM, như OpenRouter/Groq/Cerebras.
Không cài thêm harness/plugin/proxy và không thay đổi cấu hình provider tự động.

Đây là **model playground**, không phải browser coding-session adapter OpenCode,
không phải Freebuff proxy và không cung cấp quota miễn phí mới. Không hardcode
model cũ từ README bên thứ ba hoặc trình diễn câu trả lời AI giả.

## Thiết lập dùng thật

1. Trong `/admin/model_config`, cấu hình provider được phép sử dụng, lưu và kiểm
   tra/refresh model theo luồng OMM hiện tại. OpenCode Zen dùng `OPENCODE_API_KEY`,
   OpenRouter dùng `OPENROUTER_API_KEY`, Groq dùng `GROQ_API_KEY`; các credential
   này nằm ở server, không nhập chúng vào form playground.
2. Bảo vệ Admin bằng `OMM_ADMIN_TOKEN`, bảo vệ model API bằng cấu hình proxy auth
   hiện có. Triển khai public phải có HTTPS và ingress tin cậy.
3. Nhập **OMM model/proxy API key** vào playground nếu model API bật auth. Đây
   không phải Admin token và không phải read-only token. Không tự tái sử dụng
   credential Basic của trình duyệt cho model requests.
4. Bấm Load live models. Client gọi cùng origin `/v1/models` với
   `X-FCC-Model-View: responses` để nhận provider refs; vẫn giữ nguyên wire model
   ID khi gửi request. Không gửi credential tới URL tùy ý.
5. Chọn model, viết prompt, đọc cảnh báo data-use/cost và xác nhận gửi. Một request
   non-streaming tới `/v1/chat/completions`, `max_tokens=1024`, timeout 60 giây.

`:free` chỉ là **gợi ý từ model ref**; không phải kiểm chứng pricing, entitlement
hoặc quota. OpenCode không có hậu tố đó vẫn có thể có model free, nhưng preview
không tự gắn nhãn free khi chưa có metadata giá đáng tin cậy. Groq/Cerebras cũng
không được gắn nhãn toàn bộ model là miễn phí. Cần kiểm tra policy/provider account.
Nếu catalog rỗng, chưa cấu hình hoặc upstream lỗi, UI báo lỗi thay vì tạo model giả.

## Giới hạn và bảo mật

- Không retry/rotation hoặc fallback do client khởi tạo. Cloud Preview gửi `X-OMM-Route-Mode: strict` cho Chat Completions. Backend cùng
  revision loại configured model fallbacks của OMM khỏi route cho request này,
  không thay đổi settings toàn cục. Không bảo đảm chính sách routing nội bộ của
  upstream, pricing hoặc entitlement; dùng backend cũ/bên thứ ba có thể không hỗ
  trợ header. Client khác không gửi header vẫn dùng cấu hình fallback hiện có.
- Chỉ lọc các provider local chuẩn `ollama`, `llamacpp`, `lmstudio` theo provider
  ref. Custom provider có thể trỏ tới bất kỳ backend nào; tên provider không xác
  minh vị trí xử lý dữ liệu.
- Key chỉ ở input/request memory, không localStorage/sessionStorage; xóa input
  và hủy chờ khi tab bị ẩn. Không cam kết zeroization bộ nhớ hoặc chống extension.
- Cancel/timeout chỉ ngừng chờ ở client, không bảo đảm upstream ngừng xử lý hoặc
  không tính phí. Không có blind retry khi không biết request đã chạy hay chưa.
- Mỗi lần chỉ một request. Giới hạn 8.000 ký tự prompt, 1 MiB response, 1.000 catalog
  entries và 65.536 ký tự hiển thị. Không lưu history, không thực thi tool/code.
- Plain text qua `textContent`, không render HTML từ model; không lộ raw error body.
- Endpoint mới và assets nằm dưới guard Admin hiện có. Read-only token không được
  cấp quyền mở trang playground hoặc gọi inference.

## Preview sandbox và verification

Live preview sandbox chỉ chạy static design server, không chạy full OMM Python
3.14/provider backend. Nó trả 503 cho `/v1/*` và hiển thị rõ giới hạn này. Đưa các
file production lên OMM đầy đủ mới gọi được provider thật; sandbox không có secret
hay model API outbound trong lần kiểm tra này.

Đã chạy cục bộ:
- 7 Node client tests: OpenCode priority, provider refs/wire IDs, lọc local chuẩn,
  free suffix hint, credential transport, 429 không retry, response cap và plain text.
- Chromium với network mocks: catalog, chọn OpenCode, submit prompt, HTML-as-text,
  filter free hint, không horizontal overflow ở 1440px và 390px. Đây **không phải**
  model smoke; mock output chỉ dùng trong test, không bật trong preview cho user.
- Đã chụp và xem screenshot desktop; có screenshot mobile trong ignored workspace.
- Ruff và type check e2e mới sạch; HTTP static page/assets trả 200 + no-store.

Đã thêm API integration test và hai Playwright e2e tests cho CI. Full runtime tests
chưa chạy cục bộ vì sandbox thiếu Python 3.14. Chưa live-call OpenCode/Freebuff,
chưa kiểm tra usage/pricing/entitlement hoặc real-provider model compatibility.

Tiếp theo: live provider smoke với credential do deployment quản lý, bounded SSE,
usage có nguồn gốc rõ ràng, metadata pricing có timestamp và adapter OpenCode
session riêng với approval/cancellation được kiểm chứng.

## Alpha increment: reset hints và consent

- Error 429 có `Retry-After` hợp lệ được hiển thị cooldown theo catalog/model.
  Parser nhận seconds hoặc HTTP IMF-fixdate; không rút ngắn long reset hint.
- Nút tương ứng bị khóa trong thời gian chờ; hết chờ không tự gửi lại. Hint thiếu/
  invalid giữ trạng thái unknown, không bịa thời gian reset.
- Đây là UX per-tab, không phải server-enforced rate limiter. Reload hoặc tab khác
  không giữ timer; quota thực vẫn do upstream quản lý. Clear nội dung không xóa
  cooldown còn hiệu lực trong tab hiện tại.
- Nếu server OMM không giữ Retry-After trong error response, client chỉ báo 429;
  audit propagation ở backend vẫn là backlog, không gọi đã hỗ trợ mọi provider.
- Consent bị reset khi filter làm thay đổi model hiệu lực, không chỉ khi người dùng
  trực tiếp đổi select.
- Bộ Node tests hiện có 9 tests đạt. Chromium mock regression xác minh cooldown,
  không replay, consent invalidation và mobile overflow; không live-call provider.

Kế hoạch coding/debug dài hạn:
[`super-long-coding-debug-plan.vi.md`](super-long-coding-debug-plan.vi.md).

## Backend increment: selected recovery deadline → HTTP hint

Audit xác nhận `ProviderRecoveryExhausted` đã có monotonic retry deadline, nhưng
`finalize_provider_failure` trước đây chỉ đưa cooldown vào prose; canonical
`ExecutionFailure` và terminal HTTP JSON response chưa giữ hint có cấu trúc.

- Canonical failure nay có optional `retry_not_before` nội bộ. Re-finalization
  giữ deadline và không chọn deadline sớm hơn khi recovery wrapper có hint ngắn hơn.
- Terminal JSON error response chuyển deadline còn hiệu lực thành `Retry-After`
  delta-seconds, làm tròn lên, không sao chép raw upstream header/secret.
- Chat, Messages, Responses và Gemini handler chuyển failure tới shared response
  helper. `x-should-retry: false` vẫn giữ; không thay đổi retry policy hoặc fallback.
- Unknown/expired/non-finite/unrepresentable hint không được biến thành reset giả.
- Đây chỉ là hint từ **recovery deadline đã được chọn**. Chưa bảo đảm mọi raw
  upstream header đi được tới đây; không sửa headers sau khi SSE đã commit.
- Frontend hiện chỉ đặt cooldown từ HTTP 429. Status khác có hint chưa được xem là
  rate-limit UI; cần policy riêng trước khi mở rộng.

Local: 6 isolated deadline-helper tests đạt trên Python 3.11; Ruff và targeted
pyrefly sạch. Thêm provider finalization tests, core shape assertions và API
contracts cho Messages/Responses/Chat có/không hint; runtime tests cần CI 3.14,
chưa chạy local. Không có live provider request hoặc quota claim trong increment.


## Increment: strict Chat routing và workspace remount regression

- `POST /v1/chat/completions` nhận `X-OMM-Route-Mode: configured|strict`; default
  configured để giữ compatibility. Giá trị không hợp lệ bị validation từ chối.
- Strict chỉ loại model fallbacks tại application router cho request đó. Không
  tắt recovery cùng model, thay credential, tăng quota hoặc áp dụng cho API khác.
- Thêm unit router và API contract tests cho default/configured/strict/invalid;
  full runtime tests chờ CI 3.14, chưa gọi provider thật.
- Node client suite hiện 10 tests đạt; preview E2E kiểm tra strict header.

Một lỗi workspace được tái hiện với source UI thật + API/EventSource mock trong
Chromium: epoch thay đổi làm shell dựng lại, mất trạng thái open của details và
file button không còn hiển thị. Sửa giữ disclosure cho cùng session ID, tải lại
listing mới; không giữ file snapshot cũ và không lan trạng thái sang session khác.
Reproducer local đã fail trước và pass sau fix. Có E2E epoch regression mới.
Chưa đủ bằng chứng để khẳng định mọi timeout Windows lịch sử đã hết; cần CI Windows.

## SSE text alpha và disclosure regression (2026-10-27)

- Có checkbox opt-in SSE; mặc định JSON như trước. Cả hai gửi strict route,
  cùng consent, timeout 60 giây và không tự retry/replay.
- Parser xử lý UTF-8 chia byte và CRLF; giới hạn response 1 MiB, text 65.536
  ký tự. Chỉ thành công sau finish reason stop/length và `[DONE]`.
- Tool/function calls, JSON lỗi, error frame, kết thúc thiếu terminal đều báo lỗi;
  phần text đã nhận có thể còn hiển thị nhưng không được gắn COMPLETE. Không thực
  thi tool, không render HTML, không hiển thị nội dung error riêng tư từ provider.
- Node client 13/13; Chromium source UI với mocked SSE kiểm tra strict header,
  tiếng Việt/plain text, terminal, partial failure, không replay, mobile không tràn.
  Đây không phải kết quả inference thật hoặc E2E toàn server Python 3.14.
- Giữ mở harness directory khi library epoch đổi, tương tự workspace. Reproducer
  Chromium fail trước/pass sau; có server E2E regression, CI Windows vẫn cần xác nhận.

### Body lifecycle và tiện ích phản hồi

JSON/SSE reader chủ động dừng khi combined signal abort, kể cả body không có
chunk tiếp theo. Listener được gỡ khi xong. Có test qua HTTP loopback thật cho
partial SSE + abort và stalled JSON + timeout; không phải provider live/billing test.
Parser hỗ trợ CR-only và CRLF chia chunk, cap line 131.072/frame 262.144 ký tự
bên cạnh tổng response 1 MiB. JSON mixed tool/text và oversized output bị từ chối,
không âm thầm truncate. Node client suite mới nhất: 18/18.

Finish `length` hiển thị TRUNCATED thay COMPLETE. First-text latency là thời gian
client nhận text đầu, không phải đo token server; character count là JS UTF-16
code units, không phải token bill. Copy/download chỉ lấy text response, không tự
kèm key/prompt. Partial text có thể còn sau lỗi: kiểm tra status trước khi sử dụng.
Clear xóa output đang giữ và vô hiệu hóa copy/download; không xóa file đã tải hoặc
clipboard hệ điều hành. Hủy client không bảo đảm upstream ngừng tính phí.


## Workspace interface update (English)

Cloud Lab and Optional Setup now share the OMM workspace shell and tokens.
The model panel, prompt composer and response area replace the old oversized
hero. UI copy is English, while existing strict routing/consent/cancel/cooldown
contracts remain. Destination, credential and consent controls lock during an
active request and unlock on completion/failure. No automatic model switching,
installation, quota bypass or replay was added.

Validation: 21 Node tests; Chromium source UI with mocked JSON/SSE and 429;
shared Setup regression checks; desktop/mobile axe scans. Supported Python 3.14
server E2E/API asset contracts await CI. See `setup-design-system.md` for scope.
