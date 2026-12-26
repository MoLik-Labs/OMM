# Oh My Molik — kế hoạch nền tảng coding harness dài hạn

Ngày rà soát: 2026-10-27. Đây là kế hoạch kỹ thuật; các mục tương lai không phải tính năng đã có.

## 1. Định vị sản phẩm thống nhất

**Oh My Molik là sản phẩm coding-harness/control plane; FCC là lớp tích hợp model,
API compatibility và launcher bên trong.** Không trình bày Oh My Molik như một
logo mới cho proxy, cũng không gọi Rust prototype là toàn bộ sản phẩm đã hoàn thiện.

Ba thành phần có ranh giới rõ:

1. **Web control plane:** project, session, harness selection, approvals, diff,
   event stream, artifacts, connection status, routing và cấu hình.
2. **Execution plane:** process/PTY/container chạy trên máy chủ hoặc runner được
   người dùng ghép nối. Quyền truy cập filesystem thuộc execution host đó.
3. **FCC integration:** provider/model routing, streaming, compatible APIs,
   secrets và các launcher tương thích hiện có.

Native OMM harness là hướng phát triển dài hạn dựa trên Rust, không thay thế
runtime Python trước khi đạt parity và security gates. ASCII Studio là một ứng
dụng tạo artifact/thiết kế; không phải editor hay execution plane của harness.

## 2. Hiện trạng đã rà soát trong repository

| Thành phần | Đã có | Còn thiếu / không được quảng bá là đã có |
|---|---|---|
| Web Code sessions | SQLite, conversation riêng, SSE, revision/epoch, stop, native history, approval, settings, Codex adapter | Multi-harness browser adapters, workspace sandbox, editor/terminal IDE đầy đủ |
| FCC integration | Providers, APIs, launcher Claude/Codex/OpenCode/Aider/Pi/Cline/… | Launcher không tương đương browser adapter hay process manager từ xa |
| Rust harness | Bounded read/edit/exec, explicit consent, native network controls, regression tests | Streaming UI protocol, durable sessions, production filesystem sandbox, browser adapter |
| Render Docker image | Python web service, non-root user, environment config | Không cài sẵn mọi CLI; không có filesystem máy cá nhân; free-plan disk không phải durable workspace |
| Branding | Tên OMM đã xuất hiện ở root/Admin nhưng docs và native README mâu thuẫn, icon khác nhau | Nhận diện/định vị thống nhất, release checks cho asset package |

CodeService nhận một HarnessFactory, model/persistence hiện chỉ nhận `codex`.
Không được thêm một tên vào dropdown rồi gửi nó qua adapter Codex, hoặc đổi
Literal thành str mà chưa có validator, dispatch và storage migration.

## 3. Luồng sản phẩm cần đạt

### Local desktop / self-host

Chọn project → chọn harness khả dụng → chọn model → Start session.
Preset an toàn mặc định; settings nâng cao mở khi cần. Session giữ nguyên harness
trong suốt native thread. Muốn chuyển harness: tạo conversation mới, handoff bằng
summary được duyệt; không giả vờ resume native state giữa hai giao thức khác nhau.

### Browser trên Render hoặc server từ xa

Chọn **execution location** trước:

- **This server:** chỉ hiển thị adapter thực thi + binary/model/storage đã sẵn sàng.
- **Connected machine:** runner đã pairing, online và được cấp quyền project.
- **Provisioned sandbox:** workspace riêng có quota/TTL, khi tính năng này đã có.

Không dùng địa chỉ localhost của browser để gọi server. HTTP API và SSE dùng
relative URL trên cùng origin. Không yêu cầu người dùng mở cổng máy cá nhân ra
Internet. Nếu chưa có runner, hiển thị hướng dẫn và trạng thái chưa kết nối.

### One-click nhưng đủ kiểm soát

- `[ CONTINUE ]` mở lại project/session gần nhất nhưng không tự chạy prompt.
- `[ NEW SESSION ]` tạo conversation riêng với preset đã nhớ.
- `[ NEW SESSION · SAME FOLDER ]` có cảnh báo dùng chung file; không gọi là sandbox.
- `[ ISOLATED BRANCH ]` chỉ có khi worktree lifecycle và policy đã triển khai.
- `[ REVIEW DIFF ]`, `[ RUN CHECKS ]`, `[ STOP ]` luôn biết session/runner đích.
- Copy launcher name/config là hành động rõ ràng, không tự thực thi command từ text.
- Không cài npm/pip/binary hoặc bật full-access chỉ để đạt “one click”.

## 4. Harness registry và adapter contract

Mỗi descriptor cần: id, display name, stability, surfaces, platform support,
protocol version, binary discovery, capabilities, auth/config requirements và
lý do không dùng được. Readiness cần phân biệt adapter-supported / installed /
configured / authenticated / storage-ready / runner-online; không gom hết thành
một đèn xanh. Probe discovery không chạy lệnh bên ngoài tùy ý hoặc trả secret/path.

Adapter execution contract kế thừa các port đang có:

- prepare/model selection, open/resume/read thread;
- start turn, ordered event stream, interrupt, respond approval;
- history normalization, usage, tool/artifact events, deletion, close;
- bounded buffers, malformed-event handling, deadlines và disconnect recovery.

Các capability không có phải disable hoặc trả lỗi tường minh, không auto-approve
hay mô phỏng thành công. Adapters có contract tests dùng recorded fixtures đã
loại credentials; real-CLI tests opt-in với version pin và documented install.

**Thứ tự đề xuất:** giữ Codex làm reference → OMM native protocol → adapter tiếp
 theo chọn dựa khả năng protocol thực của CLI (Claude/OpenCode cần spike trước,
không cam kết parity khi chưa xác nhận interrupt/approval/history APIs).

## 5. Session, project và workspace model

Tách entity thay vì dùng một cwd string cho mọi nhu cầu:

- Project: id, display name, repository/workspace reference, default profile.
- Runner: id, execution location, protocol/capabilities, heartbeat, policy.
- Workspace: id, runnerId, root allowlist, lifecycle, storage durability, quota.
- Session: id, projectId, workspaceId, immutable harnessId, title, revision.
- Run: idempotency key, sessionId, epoch, status, model, policy snapshot, timestamps.
- Artifact: owner session/run, relative path, content type, size, digest.

SQLite migration versioned, transactional và giữ đọc session Codex cũ. Chỉ tạo
native process khi cần run/history operation, không khi mở library. Không xóa
folder thật khi người dùng chỉ yêu cầu xóa conversation. Cross-session file writes
trên cùng workspace phải có cảnh báo/conflict policy, không hứa isolation giả.

## 6. Render không chỉ là trang xem — cách làm khả thi

### A. Server execution trước

Docker build option cài **các adapter được chọn** bằng version pin, không cài tất
cả mặc định. Capability probe báo binary thiếu. Workspace root allowlist, disk
quota, concurrency cap, timeout, process-tree cancellation, secrets redaction.
Không cho request truyền arbitrary executable hoặc host cwd không được policy cho phép.

Repo import cần validate HTTPS remote URL, chống SSRF/IP nội bộ/redirect, không
nhận token qua URL; credentials qua secret store. Pin branch/commit khi tạo
workspace và không thực thi install hooks của repo chưa duyệt.

Render deployment phải mô tả rõ free-tier sleep/restart, ephemeral filesystem và
persistent disk plan. Snapshot/export project trước suspend theo policy; UI không
báo “saved durably” nếu chỉ có file trên disk tạm. Không tự thay plan hay mua disk.

### B. Local bridge sau

Runner chủ động kết nối outbound TLS/WebSocket đến control plane; pairing code
ngắn hạn + device key có rotation/revoke; scope theo user/workspace/capability.
Không nhận shell command tùy ý từ unauthenticated socket. Giao thức có requestId,
sequence/cursor, replay/ack, reconnect, heartbeat, cancellation và bounded queues.
Runner tự enforce approval/path policy; server bị mất kết nối không biến thành
allow-all. Secret không nằm trong browser URL, logs hoặc event payload.

### C. Container/remote runner về sau

Một workspace/container có resource limit và network egress policy; không mount
Docker socket vào public web service. Worktree chỉ tách Git state, **không** phải
security sandbox. Multi-tenant execution cần threat model/audit trước public launch.

## 7. Web coding workspace

Xây dần trên `/admin/code`, không tạo một app chat tách persistence hiện có:

1. Project/session navigator; directory và execution location luôn nhìn thấy.
2. Transcript + approval panel; diff trước/sau có provenance run/tool.
3. File tree + editor với root validation, max size và optimistic concurrency/hash.
4. Terminal/command output theo session, Ctrl+C/stop có xác nhận process tree.
5. Test panel, artifacts/preview link gắn workspace và runner đích.
6. Search sessions, pinned projects, rename/archive/export; keyboard commands.

File preview không render HTML repo chưa tin cậy cùng origin control plane;
preview untrusted content cần origin/sandbox/CSP riêng, cấm đọc auth token của Admin.
Không dùng iframe sandbox lỏng hoặc cho script repo truy cập secret/session API.
Mobile ưu tiên prompt, approvals, diff và stop; không nhét desktop IDE vào màn hình nhỏ.

## 8. Điều phối nhiều harness, không tạo agent swarm vô hạn

Bắt đầu bằng explicit handoff: chọn source run → review summary/artifacts → chọn
harness đích → start session mới. Người dùng kiểm tra nội dung gửi model/runner.
Sau đó mới có task graph với role Plan/Implement/Review và budget/token/time caps.

- Coordinator không override policy/approvals của adapter hay runner.
- Một owner cho mỗi task; cancellation propagate, không vòng lặp delegate vô hạn.
- Review độc lập không tự merge code chưa qua checks.
- Logs/timeline chỉ ghi evidence thật; trạng thái “running” từ event/heartbeat.
- Model/provider và harness là hai lựa chọn khác nhau, không dùng chung registry.

## 9. Branding và tương thích

Mark `[M]` kiểu terminal, mint/coral-on-ink, wordmark “CODING HARNESS / FCC INSIDE”.
Áp dụng root README, Admin SVG/favicon, desktop PNG/ICO/ICNS, docs và native mark.
Giữ logo provider/third party, attribution, LICENSE và lịch sử nguồn gốc.
Không rename `fcc-*`, routes, config/env, SQLite fields, migration IDs, storage keys
hoặc file updater hàng loạt. `omm-*` aliases chỉ thêm cùng compatibility tests và
hướng dẫn deprecation nhiều release. Tài liệu phải phân biệt sản phẩm OMM với Rust
component experimental. ASCII Studio không được dùng làm nhãn cho toàn control plane.

## 10. Các mốc code và release gates

| Mốc | Deliverable | Gate trước khi quảng bá |
|---|---|---|
| P0 — Identity/discovery | Branding thống nhất, capability catalog, server-folder guidance, new conversation same folder | Asset/API/UI tests; launcher-only không tạo browser session |
| P1 — Execution readiness | Registry dispatch theo adapter, readiness API, concurrency/budget policy, migration schema | Codex compatibility + unknown/unavailable adapter rejection + storage migration rollback |
| P2 — Native OMM adapter | Streaming/event protocol cho Rust, persist sessions, approvals/cancel/history | Contract tests, disconnect/replay, malformed event, no unapproved tools |
| P3 — Server workspace | Managed root, repo import/export, durability status, file/diff APIs | Traversal/symlink/SSRF/secret tests, quotas và cleanup without data loss |
| P4 — Remote runner | Outbound pairing/revoke/reconnect, workspace scopes | Unauthenticated/replay/cross-workspace denial, server restart recovery |
| P5 — Coding workspace | Editor, diff, checks, isolated preview | Concurrent-edit conflict tests, malicious preview isolation, mobile/a11y |
| P6 — Multi-harness handoff | Adapter thứ hai + reviewed handoff + optional task graph | Harness-specific resume/approval contract, budget/stop propagation |

Không gán ngày hoàn thành cứng trước protocol spikes. Mỗi mốc chia commit nhỏ,
feature flag off mặc định khi chưa đủ gate, không rewrite Python/Rust toàn bộ một lần.

## 11. Kiểm thử và tự rà soát lâu dài

- Unit: descriptor serialization/readiness, schema validation, state transitions.
- Contract: toàn bộ adapters chạy chung tests; capabilities khai báo phải thực thi được.
- Integration: separate sessions không lẫn history, prompt, approval, cwd hoặc secrets.
- Lifecycle: stop/delete trong prepare/run/disconnect; cold restart/SQLite lock và idempotency.
- Browser: harness directory, disabled states, separate-session flow, remote-folder notices,
  keyboard/focus, desktop/mobile và trạng thái sau reconnect.
- Deployment: Python 3.14 official image, Render-like PORT/HOST, no CLI, no disk,
  read-only directory và missing credential đều có thông báo hữu ích.
- Security: user-supplied code/repo/model output là dữ liệu không tin cậy; filesystem,
  network và approval policy enforce trên execution host, không chỉ bằng UI.
- Metrics: time-to-first-useful-event, reconnect success, interrupt latency, memory,
  concurrent-session fairness. Đo workload/backend/thiết bị; không quảng cáo ảo.

Mỗi release ghi rõ implemented / experimental / planned, test evidence và known
limitations. Khi sửa branding hoặc docs, không làm biến mất cảnh báo giới hạn thực tế.

## 12. Đợt đang triển khai

Đợt đầu này là **P0 discovery + identity**, chưa phải toàn bộ platform:
capability catalog 11 launcher integrations, Codex là browser adapter duy nhất;
UI directory/copy launcher; lựa chọn create-session lấy từ bootstrap; new session
same-folder với cảnh báo file dùng chung; đồng bộ mark và định vị chính.
Các mục P1–P6 chưa triển khai trong đợt này. Không tự deploy lên Render/Vercel,
không mua tài nguyên và không cài/chạy harness trên máy người dùng.

### Thêm file từ trình duyệt vào workspace

Trong một Code session đã tạo, chọn **＋ Add files** ở composer. Có thể chọn
nhiều file; mỗi file tối đa 8 MiB. File được chép nguyên byte vào thư mục riêng
`omm-upload-…/tên-file` dưới workspace của session, không ghi đè file hiện có.
Đường dẫn tương đối được thêm vào bản nháp để yêu cầu agent đọc/xử lý file.
Đây là file thật trên server, không phải attachment chỉ tồn tại trong chat.

Không tự chạy file hay giải nén archive. Chưa nhập nguyên cây thư mục, chưa có
file explorer/editor hoặc terminal PTY tương tác trong trang. File vẫn còn sau
khi xóa hội thoại; giới hạn lưu trữ và tính bền vững phụ thuộc server/volume
(Render ephemeral disk không bảo đảm giữ file sau restart/deploy). Workspace
và các tiến trình trong đó là tài nguyên quản trị đáng tin cậy, không phải
sandbox chống tiến trình độc hại. Route dùng cùng bảo vệ admin như Code API.
