# Tham khảo 9Router cho OMM

## Phạm vi đã đọc

Repository được xác định theo tên người dùng đưa: https://github.com/decolua/9router

Pin: `1f3117cd4102fa576654301a7d7f7b207361492b` (GitHub nhận diện MIT).
Đã đọc README, tài liệu Combos/Quota tiếng Việt và các phần source:

- `open-sse/services/combo.js`
- `open-sse/executors/opencode.js`
- `open-sse/executors/opencode-zen.js`
- `open-sse/rtk/applyFilter.js`

Đây là static review có chọn lọc, **không phải đọc toàn repo hay security audit**.
Chưa chạy installer, proxy, đăng nhập account hoặc gọi model. Source tham khảo
lưu trong ignored `untracked/9router-review/`; không vendor implementation vào OMM.

## Phần phù hợp với nhu cầu OMM

| Ý tưởng tham khảo | Hướng áp dụng có kiểm soát |
| --- | --- |
| Một gateway API cho nhiều cloud provider | Dùng routing/provider adapter OMM hiện có, giữ credential ở server |
| Combos: chuỗi model theo thứ tự | Allowlist do người dùng chọn; hiển thị model thực sự phục vụ request |
| Cooldown khi provider/model bị giới hạn | Lưu trạng thái khả dụng và thời gian thử lại, không reset identity |
| Theo dõi usage/quota | Phân biệt usage thực, quota do provider báo và ước lượng; unknown không coi là 0 |
| Tool-output compression | Opt-in, giữ raw artifact; đo token và độ đúng trước khi bật mặc định |
| Tách transport theo model | Kiểm chứng Chat Completions/Responses/Messages, không giả định cùng semantics |

9Router README quảng bá tiết kiệm 20–40% token và sử dụng liên tục. Chưa benchmark
nên không coi đây là kết quả của OMM hoặc bảo đảm mọi task/model. Một filter trả
chuỗi ngắn hơn chưa chứng minh giảm token thực hoặc giữ đầy đủ thông tin quan trọng.

## Những điểm phải review kỹ

Executor OpenCode có xử lý định danh phiên, header/fingerprint tương thích client
và phân loại rejection để phục hồi. Không chép nguyên executor như một adapter
API chính thức: phải phân biệt tương thích protocol với né giới hạn truy cập.
OMM không đưa vào cơ chế tạo lại định danh để vượt quota/entitlement.

Combos có nhiều chiến lược và khả năng tự chọn model. Đối với OMM cloud-first:

1. Không tự thêm model paid hoặc gửi dữ liệu tới provider mới khi chưa có đồng ý.
2. Không fallback sang local vì người dùng không chọn local làm hướng chính.
3. Sau khi đã có tool side effect hoặc stream output, không replay mù quáng.
4. Giới hạn số hop/tổng thời gian, có cancel và giải phóng response stream bỏ đi.
5. Trạng thái 401/403 không mặc định là lỗi transient để retry liên tục.
6. Retry-After quá dài thì dừng/báo, không rút ngắn rồi gửi sớm hơn upstream yêu cầu.
7. Quota tracker không biết usage ngoài gateway, nên không hứa quota còn lại tuyệt đối.

## Đối chiếu với preview hiện tại

`/admin/cloud-lab` đã dùng catalog OMM và ưu tiên OpenCode Zen, nhưng hiện chỉ gửi
một request non-streaming. **Chưa có combo/cooldown UI hay tích hợp 9Router chạy thật.**
Có thể học kiến trúc router thay vì triển khai nguyên proxy cùng mọi tính năng.
Các fallback phía server OMM hiện có vẫn cần được người dùng kiểm tra; preview
không tự thêm chính sách fallback mới.

Thứ tự phát triển đề xuất: trạng thái lỗi có cấu trúc + Retry-After → cooldown UI
→ combo allowlist với consent/budget → usage có nguồn gốc → benchmark compaction.
Không dùng lời hứa “unlimited” thay cho kiểm chứng quyền truy cập và tính sẵn sàng.

## Credits

Tham khảo decolua/9router contributors. Root repository được GitHub nhận diện MIT;
phải kiểm tra thêm license/attribution của từng phần và dependency (đặc biệt phần
port từ dự án khác) trước khi tái sử dụng code. Review này chỉ liên kết nguồn,
không sao chép implementation và không ngụ ý dự án upstream bảo trợ OMM.
