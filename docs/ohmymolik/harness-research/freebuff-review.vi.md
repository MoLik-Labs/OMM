# Freebuff + OpenCode: review tham khảo, cloud-first

## Quyết định sản phẩm

Người dùng ưu tiên **OpenCode và Freebuff trên cloud**. Không yêu cầu model local
làm hướng chính. Local AI/llama.cpp là tùy chọn phụ, chỉ tải/chạy khi người dùng
chủ động chọn; không tự fallback khi cloud hết quota hay lỗi.

Mục tiêu trải nghiệm có thể học hỏi: cấu hình provider thuận tiện, chọn model,
streaming, trạng thái session/queue rõ ràng, thông báo data-use và thời gian chờ.
Không hứa “vô hạn” hay model miễn phí dựa trên một proxy bên thứ ba.

## Nguồn đã đọc

- Repo người dùng gửi: https://github.com/notBlubbll/free-buff-lol
- Pin: `be639250ac2dc9d424cf872d0bf9d8177415f491`.
- Đã đọc README, package metadata và các vùng xử lý credential/config/request
  trong `proxy.js`. Bản source review nằm trong thư mục ignored
  `untracked/harness-research/free-buff-review/`; chưa cài hoặc chạy.
- Repo chính thức khi truy vấn `CodebuffAI/codebuff` chuyển về
  https://github.com/CodebuffAI/freebuff ; README chính thức đã đọc tại commit
  `0fd179c1924a4fff80b88421c7f34b7a22e4c51f`.

Danh sách model/quyền lợi giữa hai README không đồng nhất. Không sử dụng bảng model
của proxy để công bố quyền truy cập hiện tại. Tuyên bố “free/unlimited” của upstream
cũng không phải bảo đảm SLA, không có hàng đợi hoặc quyền dùng qua mọi client.

## Những phần có thể học, không cần sao chép implementation

1. Provider setup: preview cấu hình và model trước khi lưu; kiểm tra compatibility.
2. OpenAI/Anthropic protocol: test streaming, tool-call fragments, finish reasons,
   usage và cancellation; không chỉ đổi tên endpoint.
3. Dashboard: phân biệt ready/queued/error/expired; hiển thị retry có thể hủy.
4. Privacy: hiển thị model-specific data-use trước khi gửi source code.
5. Model picker: refresh catalog có timestamp, giữ inventory cũ khi lỗi nhưng gắn
   nhãn stale; không tự đổi model mà không báo.

## Ranh giới không đưa vào OMM

README proxy tự cảnh báo có luồng truy cập không được upstream hỗ trợ và nguy cơ
ban account; đồng thời quảng bá cơ chế vượt giới hạn truy cập/rate limit. Không
cài, vận hành, hướng dẫn cấu hình hoặc tái tạo các phần đó. Không tự thu thập
credential CLI, xoay identity để tăng quota hay tạo session để né entitlement.

Hướng khả dụng: dùng Freebuff qua client chính thức trong phạm vi cho phép; chỉ
kết nối OpenCode qua API/protocol mà nhà cung cấp cho phép dùng với client ngoài.
Chưa xác minh được API Freebuff công khai được cấp phép cho trường hợp này nên
**chưa thể đánh dấu Freebuff-as-OpenCode-provider là hỗ trợ chính thức trong OMM**.
Native CLI là lựa chọn khác với tái sử dụng credential CLI qua proxy tùy ý.

## Phát hiện bảo mật từ source inspection

Các đường dẫn/line dưới đây thuộc pin proxy đã ghi, không phải full security audit.

| Quan sát | Rủi ro | Yêu cầu cho OMM |
| --- | --- | --- |
| `handleRequest` chỉ yêu cầu auth nếu `config.apiKeys.length > 0` (`proxy.js` khoảng 2068) | Cấu hình rỗng trở thành public, kể cả management routes | Fail closed trên deployment public; tách management/data-plane permissions |
| `GET /api/config` trả đối tượng `config` trực tiếp (khoảng 2080–2087) | Có thể lộ credential/config nhạy cảm; token masking của endpoint khác không bảo vệ route này | Chỉ trả DTO allowlist, không serialize secret store |
| Credential discovery có quét home của nhiều user (`/etc/passwd`, khoảng 291–312) | Đọc credential vượt phạm vi người dùng dự định nếu process có quyền | Chỉ credential do người dùng cấu hình rõ; không quét home user khác |
| Setup ghi cấu hình OpenCode vào các đường dẫn được phát hiện | Thay đổi cấu hình không rõ scope, xung đột version/schema | Preview diff, backup, explicit apply và chỉ profile được chọn |
| OAuth flow gọi host trung gian bên thứ ba (khoảng 2094 trở đi) | Thêm trust boundary cho token; chưa chứng minh host đó do Freebuff sở hữu | Chỉ auth endpoint đã xác minh; không nhập token vào proxy chưa tin cậy |
| Log validation có prefix token (khoảng 2030–2052) | Tăng khả năng nhận diện/ghép credential trong log | Không log token hoặc fragment token |

Đây là lý do không chạy `npm install`/`node proxy.js` với credential thật chỉ để
thử tính tương thích. Chưa kiểm chứng khả năng khai thác trên deployment thực tế.

## License và ghi nguồn

README và `package.json` ghi MIT nhưng cây root trả về từ GitHub không có file
LICENSE và GitHub không nhận diện license. Điều này chưa đủ để kết luận đầy đủ
quyền tái phân phối mọi thành phần. Chỉ liên kết/ghi nguồn, không vendor code.
Credit tham khảo: notBlubbll/free-buff-lol; không ngụ ý được tác giả bảo trợ.

## Trạng thái OMM

- Đã sửa tài liệu từ local-first sang **cloud-first + optional local**.
- Chưa chạy proxy, chưa đưa token vào proxy, chưa gọi Freebuff API qua proxy.
- Chưa có browser session adapter OpenCode/Freebuff được live-validated.
- Bước kế tiếp: xác minh protocol/provider được cấp phép, rồi smoke adapter bằng
  workspace thử nghiệm với approval fail-closed và giới hạn process/output.
