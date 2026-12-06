# Hermes bên trong Oh My Molik — kế hoạch triển khai dài hạn

Ngày: 2026-10-27. Trạng thái: đang xây dựng, chưa phải bản phát hành Hermes web.

## 1. Quyết định sản phẩm

OMM là control plane/workbench; Hermes Agent là một engine thực thi, FCC là lớp
model routing tương thích bên dưới. Không fork toàn bộ Hermes vào OMM và không
nhúng CLI bằng iframe. Ưu tiên ACP native thay vì scrape terminal/ANSI. Terminal
PTY là một công cụ workspace riêng, không phải nguồn sự thật cho trạng thái agent.

Đích sử dụng: mở web → chọn/tạo workspace → thêm file → chọn Hermes/model → giao
việc → xem tiến trình/tools/diff → duyệt quyền → chạy test → tiếp tục phiên sau
khi reload. Mặc định ít bước; phần nâng cao có thể tùy chỉnh ngân sách, quyền,
model, memory, skills và runner. Không tự bật quyền toàn máy để giảm số lần click.

## 2. Nguồn upstream đã kiểm tra

- https://github.com/NousResearch/hermes-agent — MIT; credit giữ trong README.
- Revision khảo sát: `6d2f66209a34c52533a4dbfdbe996f7dc9b85bc9`.
- `acp_adapter/entry.py`: `hermes acp` / `hermes-acp`, JSON-RPC trên stdout,
  logging trên stderr. Không dùng stdout lẫn log làm giao thức tự chế.
- `acp_adapter/server.py`: initialize, session mới/load, prompt, cancel,
  cập nhật session và quyền; upstream còn có list/fork/resume.
- Khảo sát source không chứng minh một bản Hermes đã cài chạy tương thích.
  Pin một release đã smoke-test trước khi bật mặc định; không cài tự động `main`.

## 3. Những gì thực sự có trong repo

| Hạng mục | Trạng thái |
| --- | --- |
| `fcc-hermes` và managed provider overlay qua FCC | Đã có; launcher yêu cầu Hermes được cài riêng |
| ACP client initialize/new/load/prompt/cancel | Mới triển khai; test bằng stream giả |
| session/update theo thứ tự, giới hạn outstanding RPC, timeout/EOF/close | Có trong transport, chưa kiểm chứng với Hermes thật |
| Permission request chưa xử lý | Từ chối/cancel, không auto-approve |
| File upload web vào workspace server | Có code; không phải filesystem client ACP |
| Hermes trong browser Code sessions | **Chưa nối**; selector vẫn chỉ Codex |
| File explorer/editor, PTY, remote runner, memory/skills UI | Chưa triển khai |

Không đánh đồng có launcher hoặc transport với đã có adapter end-to-end.

## 4. Các mốc code và tiêu chí kết thúc

### H0 — giao thức và baseline (đang làm)

- Client ACP riêng, không kế thừa protocol Codex; tests cho wire shape, EOF,
  timeout, cancellation, malformed JSON, default-deny permission.
- Không quảng bá khả năng filesystem/terminal client khi chưa cung cấp chúng.
- Harness giả deterministic dùng để test không cần API key/mạng.
- Kết thúc: test transport + smoke test release Hermes được pin; ghi OS/version.

### H1 — engine routing và Hermes chạy thật trong web

- Đổi HarnessFactory một-engine thành registry theo harness_id. Giữ model,
  session và execution seed nhất quán; migrate database tương thích ngược.
- Process owner chạy argv cố định `hermes acp` qua managed overlay hiện có;
  không shell=True; cleanup process tree và credential khi đóng/crash.
- Mỗi session sở hữu native session ID, execution host và workspace rõ ràng.
  Chỉ load session thuộc mapping đã lưu; không nhận native ID tùy ý từ browser.
- Project ACP session/update thành CodeItem/usage/tool/progress theo thứ tự;
  tách turn đang chạy khỏi lịch sử, chống nhân đôi sau reconnect.
- Duyệt quyền có request ID, timeout, audit và chống replay. Khi chưa hỗ trợ
  một thao tác thì báo rõ và từ chối, không tự hạ cấp sang full_access.
- Catalog có trạng thái installed/version/protocol/ready. Chỉ bật Hermes khi
  handshake và smoke test thành công; không bật selector chỉ vì tìm thấy binary.
- Kết thúc: từ web chọn Hermes, upload file, agent sửa file, xem diff/test,
  Stop thật, reload/restart/resume; Codex cũ không hồi quy.

### H2 — web workbench và terminal thật

- Workspace explorer phân trang/lazy, tạo/đổi tên/xóa có xác nhận, tìm file,
  preview text/image, editor + conflict detection theo revision/hash.
- Multi-file/folder upload có quota theo user/workspace, tiến độ, hủy và dọn
  partials. Giải nén là thao tác riêng có kiểm tra traversal/symlink/zip bomb.
- PTY qua WebSocket có auth/origin, terminal resize, backpressure, session owner,
  giới hạn output/TTL và explicit consent; Windows dùng backend tương thích.
- Terminal chạy trên runner, không giả định máy browser là localhost server.
- Git diff/stage/test/checkpoint; một click xem và áp dụng thay đổi có review.
- Kết thúc: keyboard/mobile/narrow viewport, upload lỗi giữa chừng, concurrent
  edits và terminal reconnect đều được test thực tế, không chỉ snapshot.

### H3 — Render/cloud + local runner

- Tách OMM control plane khỏi executor. Runner kết nối outbound TLS, pairing
  một lần, token ngắn hạn có scope, revoke và heartbeat; không mở shell public.
- Render web có persistent volume hoặc workspace remote; hiển thị rõ dữ liệu
  ephemeral. Không chạy job dài trong request handler.
- Queue bền vững, lease job, idempotency key, reconnect cursor và crash recovery.
  Không retry tự động tool có side effect khi kết quả chưa xác định.
- Kết thúc: restart web không mất ownership/job; mất runner hiện trạng thái thật;
  runner bị thu hồi không thể nhận lệnh; test upload/download qua runner.

### H4 — tính năng Hermes có kiểm soát

- Memory theo project/user, xem/sửa/xóa/export; opt-in chia sẻ giữa session.
- Skills catalog có provenance, version pin, review quyền trước khi enable.
  Không tự cài hay chạy skill do nội dung web yêu cầu.
- MCP/connectors với secret server-side, allowlist và giới hạn thời gian.
- Scheduler/jobs dài hạn có budget, trạng thái, audit, pause và kill switch.
- Expose fork/resume/list khi đã xác minh semantics upstream; không hứa parity
  mọi extension ACP. Lưu ma trận feature theo phiên bản Hermes.

### H5 — điều phối nhiều agent và tối ưu có số liệu

- Plan → implement → review → test; mỗi agent dùng worktree/branch riêng,
  conflict review trước merge. Không cho nhiều agent cùng ghi một folder mặc định.
- Model routing theo task/budget, cache catalog, tái sử dụng connection trong
  phạm vi session, debounce render; batch token updates nhưng không đảo tool events.
- Phân quyền runner, giới hạn concurrency/CPU/RAM, queue fairness và cost ceiling.
- Bench so sánh trực tiếp Hermes CLI với OMM+Hermes: cùng model/prompt/repo/tool
  policy; đo wall time, TTFT, tokens, cost, success rate và p50/p95 transport.
- Không tuyên bố nhanh hơn/tiết kiệm hơn trước benchmark. Cache prompt/memory
  chỉ dùng khi không trộn quyền/ngữ cảnh giữa user hoặc workspace.

## 5. Guardrail hiệu suất và vận hành

- Hiện transport: tối đa 32 RPC pending; frame giới hạn 1 MiB (process owner
  phải cấu hình reader limit tương ứng); request thường timeout 30 giây;
  prompt tối đa 1 giờ ở lớp transport. Đây không phải budget sản phẩm cuối.
- Adapter phải có bounded event queue, stream batching, bounded stderr tail
  có redaction; không giữ transcript vô hạn trong RAM/browser.
- Profile trước khi tối ưu. Theo dõi throughput, queue depth, memory/session,
  event lag, retry và orphan processes; không log prompt/file/secret mặc định.
- CI: protocol units → fake-process integration → API/UI regression → live
  opt-in smoke. Live smoke không thay thế các test deterministic.
- Update Hermes qua PR pin + changelog review + compatibility matrix; canary
  trước rollout, rollback binary/protocol cùng migration được kiểm thử.

## 6. Backlog cho phiên code kế tiếp

1. Fake subprocess ACP + process lifecycle test (không chỉ MemoryWriter).
2. Registry/migration và lựa chọn engine trong application service.
3. Hermes permission & event projector + replay fixtures từ bản pin.
4. Web UI chọn Hermes chỉ sau khi engine factory đã sẵn sàng.
5. Live smoke local, sau đó Render/runner; đo baseline và chốt budget.

Mỗi PR ghi rõ phạm vi đã chạy, chưa chạy và giới hạn còn lại. Không merge khi
required CI đỏ; không quảng cáo tính năng roadmap như đã sử dụng được.

### Tiến độ bổ sung: process owner và subprocess tests

`runtime/hermes_process.py` đã có process owner: spawn không qua shell, handshake
ACP trước khi trả client, reader 1 MiB, drain stderr không lưu nội dung nhạy cảm,
close idempotent được shield khỏi cancellation, cleanup khi handshake lỗi/hủy.
POSIX dùng process group; Windows dùng taskkill tree (cần CI Windows xác nhận).
Có kiểm thử bằng Python subprocess thật cho new/prompt, stderr flood, timeout,
hủy start và cấm start lại. **Peer thử nghiệm không phải Hermes Agent thật.**
Transport cũng đã có timeout cho stdin bị nghẽn, ngoài timeout chờ RPC response.

Engine registry, provider overlay của runtime, event projector, quyền tương tác
và tích hợp browser vẫn chưa hoàn thành. Process owner hiện chỉ nhận command/env
từ code tin cậy, không có endpoint cho browser truyền shell command. Bước kế tiếp
là registry + Hermes connection adapter; không được bật selector trước mốc đó.

### Tiến độ H1: adapter opt-in đã được nối (chưa xác nhận live)

Đã thêm engine registry theo session, schema 6 giữ lịch sử cũ, model catalog theo
engine, managed provider launch, text/tool projection, duyệt quyền native, Stop
và native load/model reassert. Có integration test với ACP subprocess giả lập;
chưa xác nhận tương thích bằng Hermes thật. Mặc định vẫn tắt bằng feature flag.

Xem [hướng dẫn vận hành thử nghiệm](hermes-web-operations.vi.md). Các dòng trạng
thái "chưa nối" phía trên là lịch sử mốc trước, được cập nhật bởi mục này. H1
**chưa đạt tiêu chí release** trước live smoke và required CI. Native deletion
vẫn bị từ chối rõ ràng; không được đổi thành no-op để làm giao diện có vẻ xong.

### Tiến độ H2: workspace explorer và editor văn bản

Code sessions đã có panel **Workspace / files + editor** dùng chung cho các
engine: duyệt thư mục lazy với phân trang, mở file UTF-8 tối đa 512 KiB, chỉnh
sửa và lưu bằng SHA-256 revision để từ chối ghi đè một bản cũ. Bản nháp editor
được giữ trong sessionStorage của tab trình duyệt, gồm cả khi reload; đây không
phải bản sao lưu server. Có nút thêm đường dẫn file vào prompt và so sánh với
bản server đã load. Lưu giữ CRLF nếu file thuần CRLF, giữ permission rwx nhưng
không giữ setuid/setgid, không tự chạy file.

Lưu file được serialize với command admission của **cùng session** và bị chặn
khi session đang chạy/chờ quyền. Session khác cùng folder và các tiến trình bên
ngoài không tham gia lock đó: revision check là optimistic, không phải filesystem
CAS hay sandbox. Không dùng editor để ghi đồng thời với agent ở session khác.

Explorer không theo symlink, không mở `.git`, FIFO/device/socket hoặc binary.
Duyệt theo thứ tự filesystem, tối đa 200 entry/trang, cửa sổ offset tối đa 10.000;
đây không phải directory snapshot. Editor chỉ sửa file đã có: thêm file vẫn qua
Add files; create/rename/delete/download và upload nguyên folder chưa có trong
mốc này. Terminal PTY và remote runner vẫn chưa triển khai.

CI lưu screenshot desktop/mobile của workspace editor từ browser E2E để review;
screenshot synthetic không chứng minh mọi cấu hình triển khai đều đúng giao diện.
