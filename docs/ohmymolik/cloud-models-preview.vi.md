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

- Không retry/rotation hoặc fallback do client khởi tạo. **Fallback phía server
  OMM vẫn áp dụng**; kiểm tra cấu hình đó nếu cần giữ đúng provider/model hoặc
  bảo đảm không fallback tới model local/paid. Chưa có strict-routing override.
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
