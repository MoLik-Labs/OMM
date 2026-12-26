# OMM — SUPER LONG PLAN: coding, nghiên cứu, debugging và release

> Tài liệu điều phối sống, không phải tuyên bố đã hoàn thành mọi tính năng.
> Cloud-first. Ưu tiên OpenCode. Freebuff chỉ qua giao diện được phép sử dụng.
> Local AI là tùy chọn opt-in; không tự tải model hoặc fallback sang local.

## Chương trình chất lượng dài hạn

Xem [Quality-first program](quality-first-program.vi.md) cho ma trận mode/quyền/ngân sách,
cổng nghiệm thu, tối ưu token có đo đạc và quy trình nâng cấp/rollback.
Đây là kế hoạch, không phải tuyên bố mọi capability đã triển khai.

## 0. Định nghĩa thành công

OMM là harness/orchestrator chính, FCC Python runtime là nền bên dưới. Người dùng
mở website, cấu hình provider một lần, chọn harness/model, tạo session, chỉnh file,
chạy coding workflow với quyền hạn rõ ràng và khôi phục được khi mất kết nối.
Không chỉ có landing page, một ô chat hoặc một catalog đặt tên harness.

Mỗi tính năng phải đi qua bốn mức độc lập:

1. Source/design: đã có tài liệu hoặc code nhưng chưa chạy.
2. Test-isolated: qua unit/contract/mock, chưa chứng minh upstream.
3. Integrated: qua runtime thật và provider/harness thật trong phạm vi được cấp.
4. Release-ready: migration, security, cross-platform, rollback và hướng dẫn đã qua.

Không dùng mock output để chứng minh inference thật; không dùng simulator build
để gọi signed IPA; không dùng model ID `:free` để bảo đảm pricing hoặc entitlement.
Không gọi một repo đã clone là harness đã tích hợp.

## 1. Baseline và nợ kỹ thuật hiện tại

| Hạng mục | Có bằng chứng | Giới hạn cần giữ rõ |
| --- | --- | --- |
| Cloud playground `/admin/cloud-lab` | Catalog, một prompt non-streaming, browser mocks | Chưa smoke model cloud thật trong sandbox |
| OpenCode Zen/Go provider | Có adapter Python hiện hữu | Không đồng nghĩa browser coding-session OpenCode đã chạy |
| Browser coding sessions | Codex và Hermes experimental source | Hermes chưa live ACP smoke; native semantics cần kiểm tra |
| Workspace editor | Bounded UTF-8, revision check, atomic replace | Không phải sandbox; Windows e2e còn lỗi lặp lại |
| Admin và read token | Guard, snapshot allowlist, tests | Shared secret, chưa device pairing/RBAC/audit/rate limiter đầy đủ |
| Native iOS | Swift core + unsigned simulator CI đã từng xanh | Chưa real device, signing, scoped pairing hay IPA release |
| 9Router / Freebuff proxy | Static review chọn lọc | Chưa cài/chạy; không bảo đảm toàn bộ repo an toàn |
| WebDAV | Roadmap | Chưa connector production |
| PTY | Yêu cầu đã thống nhất | Chưa terminal PTY thật trong browser |

Đợt hiện tại phát hiện CI `48111250318`, Windows Playwright shard 2/3, job
`147637144003`: timeout nút `[FILE] hello.py` trong workspace editor. Annotations
chỉ chứng minh symptom; chưa biết là initial open, sau reload, API lỗi, event race
hay DOM thay thế. **Không đánh dấu fixed** bằng cách tăng timeout/skip Windows.

## 2. Nguyên tắc và ranh giới sản phẩm

- Không reset quota upstream bằng thay device/session identity, account hoặc IP.
- Không công tắc/mã ẩn mở cơ chế vượt entitlement. Research mode chỉ chạy trên
  endpoint kiểm thử được cấp hoặc mock backend do team kiểm soát.
- Không tự fallback sang paid provider, region mới hoặc provider có data-use khác.
- Không quét credential từ home của user khác; không đưa token vào URL/log/Git.
- Không tự enable plugin/hook upstream. Clone/read source khác với execute.
- Approval UI không phải sandbox; session khác nhau không tự cô lập filesystem.
- Không tự push/merge release khi gate đỏ; không biến roadmap thành cam kết SLA.

## 3. Research sâu có sổ coverage

Giữ revision nguồn trong `harness-research/sources.json`. Với mỗi module bổ sung:
record path, commit, mục tiêu đọc, nhận xét, contract cần test, dependency/license,
phần chưa hiểu và quyết định áp dụng/không áp dụng. Không nói “đọc hết” khi mới đọc
README hoặc top-level files. Loại bỏ marketing claims khỏi dữ liệu capability.

### R-01 OpenCode — ưu tiên cao nhất

- Lập sơ đồ CLI/core/server/protocol/schema và model request ownership.
- Đọc session create/resume/fork/cancel, event ordering, cursor và persistence.
- Đọc tool permission defaults; xác minh approval có thể fail closed qua adapter.
- Phân biệt Chat Completions/Responses/Messages và reasoning/tool replay.
- Đọc catalog lifecycle: refresh, stale cache, model biến mất, transport thay đổi.
- Review compaction, plugin loading, process spawning, credentials và telemetry.
- Output: compatibility matrix + transcript fixtures đã loại secret + smoke script
  không tự đăng nhập, không ghi đè global config.

### R-02 9Router — kiến trúc routing, không nhập nguyên proxy

- Tiếp tục combo runner, cooldown store, usage adapters và stream disposal.
- Đọc nguyên tắc fallback khi output đã committed; phân biệt error request-scoped
  với provider/model-scoped. Không biến mọi 4xx thành transient.
- Kiểm tra token refresh locks, concurrent requests và accounting khi retry.
- Review RTK từng filter: phần nào lossless, phần nào lossy, Read/Edit contract.
- Output: invariants, fixtures và benchmark design; không mang theo fingerprint /
  identity-reset để né hạn mức. Không công bố phần trăm tiết kiệm chưa đo.

### R-03 Freebuff

- Tách native CLI, API công khai, gateway bên thứ ba và quyền dùng từng loại.
- Đọc nguồn chính thức để xác minh integration surface, auth và data-use.
- Kiểm tra SDK/protocol có ổn định hay chỉ internal; chưa có bằng chứng thì giữ
  nhãn unsupported/experimental, không tái sử dụng CLI token tùy ý.
- Proxy tham khảo: học UX/provider setup, nhưng không vendor credential discovery,
  auth trung gian chưa xác minh, public config serialization hay access bypass.
- Output: go/no-go integration record; nếu no-go, hiển thị liên kết native client
  thay vì nút connect có vẻ hoạt động nhưng thực chất không hỗ trợ.

### R-04 Oh My Pi / DeepSeek Harness / Hermes

- Mỗi harness có protocol matrix riêng; không cho rằng RPC, ACP và REST giống nhau.
- Đọc lifecycle/permissions/plugin configuration, cancellation và process cleanup.
- Review per-project config có thể override host policy hay không.
- Output: native launcher compatibility tách khỏi browser adapter capability.
- Làm lần lượt, không bật ba harness chưa kiểm chứng trong cùng một release.

### R-05 llama.cpp / Hugging Face (tùy chọn)

- Model metadata, revision, shards, GGUF architecture, tool template, license/gating.
- Runtime backend matrix CPU/CUDA/Metal/Vulkan; không tự cài driver hay chạy remote code.
- Direct HF catalog chưa truy vấn được trong sandbox do network allowlist. Ghi blocker;
  chỉ nguồn GitHub chính thức đã đọc không thay thế live model availability check.

## 4. Kiến trúc đích

```text
Browser / iOS / CLI
  -> Auth + identity + request limits
  -> OMM application commands / sessions / explicit routing policy
      -> Provider adapters (model inference)
      -> Harness adapters (coding lifecycle + approvals)
      -> Workspace service + isolated runner + PTY
  -> Bounded events / history / artifacts / usage evidence
```

Harness và provider là hai trục khác nhau: OpenCode harness có thể dùng provider
cloud được cấu hình, nhưng catalog inference có OpenCode model không tự tạo session
coding OpenCode. Mọi UI phải giữ khác biệt này để tránh capability giả.

Contracts mới đi qua application port; API không import harness implementation.
Python supported runtime vẫn là source of truth; Go/Rust không được ngầm thay thế.

## 5. P0 — ổn định CI và debug editor

1. Lấy log/trace/screenshot theo đúng failing attempt nếu artifact host truy cập được.
2. Gắn stage vào test: session ready, panel mounted, panel open, workspace GET,
   response entries, file-button visible, reload, reopen. Không log file content/key.
3. Thu status/body shape đã sanitize của workspace GET và thời điểm DOM detached.
4. Tái hiện trên Windows cùng Python/Playwright versions với CI; kiểm tra đường dẫn,
   CRLF, symlink, cwd, native directory ordering và SSE shell remount.
5. Giả thuyết A: panel bị remount sau click bởi session bootstrap/SSE.
6. Giả thuyết B: request trả lỗi/path mismatch nên không tạo nút file.
7. Giả thuyết C: sau reload test tương tác trước detail/session readiness.
8. Tạo regression test fail vì nguyên nhân đã xác định, không chỉ symptom timeout.
9. Sửa đúng ownership/state transition; giữ draft và revision conflict semantics.
10. Rerun affected Windows test, rồi suite/shards đầy đủ. Không hạ assertion hoặc skip.

Gate P0: annotations sạch ở failing test qua nhiều lượt có cùng điều kiện; diff
không đổi API filesystem security chỉ để vượt test. Nếu chưa reproduce, báo unknown.

## 6. P1 — Cloud Preview Alpha có xử lý hạn mức rõ ràng

### Đã code trong increment đi kèm tài liệu này

- Parse `Retry-After` seconds / IMF-fixdate; invalid hint là unknown, không đoán reset.
- Error có status và retryAt tách khỏi raw upstream body.
- UI cooldown cho catalog hoặc model bị 429; khóa request tương ứng khi còn chờ.
- Không tự gửi lại lúc countdown hết; người dùng chủ động bấm, không reset identity.
- Không rút ngắn long Retry-After; không chặn mọi model vì một model riêng bị hạn.
- Sửa consent khi filter thay đổi model hiệu lực; phải xác nhận destination mới.

### Cần làm tiếp

- Trace việc Retry-After có được runtime/provider adapters giữ qua public error response
  hay không. Không có header thì UI chỉ báo 429, không tự đặt cooldown giả.
- Distinguish overload vs quota exhausted vs auth vs billing bằng typed evidence,
  không regex rộng trên raw body do model/provider tùy ý trả.
- Bổ sung bounded SSE parser, backpressure, terminal event, partial output và cancel.
- Hiển thị usage có nguồn gốc; tokenizer estimate phải mang nhãn estimate.
- Bổ sung strict-route option ở application layer: tắt configured fallbacks khi user
  yêu cầu đúng model, không chỉ đổi một checkbox frontend.
- Accessibility: focus sau lỗi, screen-reader announcements, bàn phím, zoom 200%,
  mobile 320–430px và contrast của trạng thái warning/disabled.

Gate P1: unit + browser mocks + real OMM contract; model smoke riêng để xác nhận
endpoint/protocol, không coi mock là inference thật. Alpha không tự quảng cáo free.

## 7. P2 — cloud routing/combo được duyệt

Policy draft: ordered allowlist, max_hops, total_deadline, per_hop_deadline,
allowed_providers, explicit paid consent, data residency/privacy consent và
local_fallback=false. Unknown cost không mặc định được xếp vào free-only policy.

- Snapshot policy tại lúc submit; thay setting giữa request không thay destination.
- Giữ original requested model và actual served model trong response/audit event.
- Không hop sau committed output/tool side effect nếu không có continuation protocol.
- Giới hạn retry trong adapter và router để tránh tích lũy nhân số attempts.
- Mỗi discarded response stream phải được close/cancel đúng lifecycle.
- Circuit breaker theo scope được xác minh; lỗi prompt không làm khóa cả account.
- Đồng bộ cooldown trong runtime đa worker; không chỉ lưu browser/tab memory.
- Không hot loop khi không còn candidate; trả một lỗi hữu ích cùng next reset unknown/known.

Test matrix: tất cả model fail, hop thứ hai success, deadline hết, cancel lúc chờ,
401, 403, 429 kèm/không kèm reset, 5xx, partial SSE, malformed tool call, quota change,
price metadata stale, catalog missing candidate, local custom endpoint giả nhãn cloud.

Gate P2: routing deterministic, policy bypass negative tests, không rò prompt/token
trong logs, không tự tăng scope/cost. Benchmark chỉ sau correctness.

## 8. P3 — OpenCode browser coding-session adapter

- Chọn protocol được upstream hỗ trợ sau research spike; pin executable version.
- Spawn argv cố định, không shell interpolation, cwd được kiểm tra và env tối thiểu.
- Handshake/version/capability negotiation; unsupported capability hiển thị rõ.
- Map OMM session ID sang native session ID bền vững; resume không clone nhầm run.
- Translate prompt/event/tool request/error mà không render raw HTML.
- Bounded stdout frame, stderr ring buffer, tổng output và idle/request timeout.
- Approval fail-closed khi UI mất kết nối hoặc request hết hạn; không tự accept.
- Cancellation process tree, graceful shutdown rồi kill sau deadline; không orphan runner.
- Native storage reconciliation sau restart; không xóa state upstream để sửa quota.
- Runtime contract tests trước mock protocol; smoke executable thật sau đó mới selectable.

Gate P3: create/prompt/tool approval/cancel/resume/restart trên Linux, Windows,
macOS theo support matrix. Chưa qua thì catalog vẫn ghi launcher-only/experimental.

## 9. P4 — coding workspace, PTY và isolation

PTY phải là terminal thật, không UI giả lệnh. Trước khi mở WebSocket:

- Runner identity, project ownership, user authorization và per-session attachment.
- Short-lived handshake token không đặt trong URL/log; origin validation rõ.
- PTY backend theo OS, resize đúng rows/cols, UTF-8/binary framing và bounded buffers.
- Detach/reconnect semantics; exit code/signal, process group cleanup và idle reap.
- Terminal escape/link handling; không cho OSC clipboard chạy ngoài policy.
- Resource limits CPU/RAM/process/disk/network theo môi trường runner.
- Workspace symlink/race mitigation theo threat model; trusted host không gọi sandbox.
- Browser explorer/editor: create file/folder, rename, save conflict, upload limits,
  line endings, binary rejection và draft recovery có kiểm thử.

Gate P4: cross-user/session denial tests + shell thật trong disposable workspace;
không cấp production filesystem/secrets cho model-generated commands theo mặc định.

## 10. P5 — security/key lifecycle/team access

- Tách Admin, model inference, read snapshots, runner và provider credentials.
- Device/team identity, least privilege và per-project access trước multi-user hosting.
- Key enrollment/expiration/revocation/rotation với audit; không dùng key ẩn.
- Rate limiting ingress và application admission; bảo vệ expensive parsing/work.
- HTTPS, trusted reverse proxy, Host/Origin policy, DNS rebinding và CSRF review.
- Secret redaction thống nhất qua logs/errors/traces/artifacts/metrics.
- Cấu hình public deployment fail closed; legacy unguarded mode phải cảnh báo rõ.
- Không serialize raw config; frontend chỉ DTO allowlist và masked metadata.
- Migration deploy cũ: env prerequisites, dry-run check, backup và rollback instruction.

Gate P5: abuse/negative tests theo capability; read UI không có nghĩa read-only server.
Không công bố “an toàn tuyệt đối”; luôn ghi assumptions và residual risks.

## 11. P6 — WebDAV/cloud drive

- Connector opt-in, allowlisted scheme/host, SSRF/DNS/redirect checks và TLS mặc định.
- Credential server-side, path canonicalization, escaping, bounded XML parser.
- PROPFIND depth/entry/response caps, timeout/cancel và connection reuse có giới hạn.
- ETag/If-Match, atomic upload nơi server hỗ trợ, conflict UI khi ETag đổi.
- Sync rõ chiều push/pull; không tự delete hai chiều; dry-run diff trước destructive ops.
- Không retry PUT/MOVE/DELETE khi không biết server đã commit; reconciliation trước.
- Test Unicode, space, percent encoding, large listings, offline, partial transfer,
  cert lỗi, malicious redirects, entity expansion và ETag race.

Gate P6: test local DAV fixture + ít nhất deployment thật được cấp quyền; không hứa
mọi cloud drive đều hỗ trợ WebDAV hay cùng semantics.

## 12. P7 — iOS và IPA

- Giữ memory-only token đến khi scoped pairing + Keychain/device-only policy sẵn sàng.
- Server device scope trước persist credential; shared read token vẫn đọc mọi session.
- Session list/history limits theo cả số item và aggregate bytes; không chỉ từng page.
- Lifecycle inactive/background/task cancellation, stale-response guard và privacy UI.
- Read-only → file import → approvals/run controls theo capability được server cấp.
- Simulator matrix, real-device TLS/redirect/cert, accessibility/Dynamic Type.
- Chọn distribution (TestFlight/App Store/ad hoc), bundle ID/team/provisioning qua
  secret store tin cậy; không đưa certificate/password/signing secrets vào chat/Git.
- Ký/archive/export đúng target device; simulator .app không phải IPA thiết bị.

Gate P7: real-device test record, credential revocation và signing pipeline. Swift
CI xanh không thay cho phân phối iOS hoàn tất.

## 13. P8 — local AI tùy chọn và model setup

- Module opt-in riêng, cloud flow không phụ thuộc local runtime.
- Probe hardware có sự đồng ý; OS/architecture/CPU/RAM/GPU/VRAM và disk estimates.
- Runtime llama.cpp đã pin; preview command/diff trước cài, không chạy shell lấy từ card.
- HF metadata qua API chính thức, revision đầy đủ, license/gating, file/shard/checksum.
- Progress/resume/cancel, disk space preflight, không tải mọi quantization.
- Không `trust_remote_code`; model format không phải sandbox nên vẫn kiểm tra parser/runtime.
- Health/model load smoke + tool template test; không hứa tốc độ trên phần cứng chưa đo.
- Profile local tách riêng, loopback/network policy; không expose raw inference public.

Gate P8: one supported OS/hardware profile trước, rồi mở rộng; không ảnh hưởng cloud default.

## 14. P9 — ASCII/WebGPU và UX hoàn thiện

- ASCII là ngôn ngữ UI thật, không chỉ banner; giữ hierarchy và khả năng đọc.
- WebGPU capability detection, Canvas2D fallback, device loss/recovery.
- Frame pacing/adaptive quality, pause khi hidden, reduced motion và power budget.
- Không animation nặng trên form credential/approval; focus/error phải rõ.
- Screenshots narrow/wide, keyboard, contrast, screen reader; không gọi screenshot là UX audit.
- Kiểm tra không overflow với model ID/path dài, localized strings và zoom.

Gate P9: task usability kiểm tra được — connect, select model, send, cancel,
approve/deny, edit/save, reconnect — không chỉ Lighthouse hoặc ảnh đẹp.

## 15. P10 — binary/deployment/release

- OS/arch matrix rõ ràng; package executable + assets + migration/version info.
- Build reproducible có source pin/dependency lock, license inventory và provenance.
- Không bundle upstream credential, model weights lớn hoặc artifact signing nhạy cảm.
- Fresh machine install/start/health/upgrade/rollback/uninstall tests.
- Render/cloud: cold start, persistent state, process shutdown, concurrency và disk caps.
- Python supported release trước; Go/Rust experimental giữ nhãn đúng khả năng.
- Release notes chứa known failures, security migration và feature status riêng.

Gate P10: required CI xanh, live smoke theo platform được hỗ trợ, rollback chạy được.
Không merge vì deadline trong khi Windows e2e hoặc security contract còn đỏ.

## 16. Debugging playbook dùng xuyên suốt

### Khi có lỗi

1. Ghi expected/actual, commit, platform, reproduction và request ID an toàn.
2. Đọc exact exception/HTTP status/event trước khi suy đoán.
3. Tìm thay đổi gần nhất; bisect chỉ trên môi trường được phép, không đổi branch Arena.
4. Tạo test tối thiểu fail vì đúng nguyên nhân; một hypothesis mỗi patch.
5. Sửa nhỏ nhất giữ contract; chạy targeted test rồi adjacent regression suite.
6. Rà cancellation/resource cleanup, retry amplification và secret leakage.
7. Ghi verification thực tế + phần không chạy được. Không đổi test chỉ để CI xanh.

### Khi artifact/log không tải được

- Dùng GitHub check annotations/API metadata trong phạm vi truy cập được.
- Bổ sung bounded stage diagnostics vào lượt CI kế tiếp; không paste raw env/token.
- Không lặp vô hạn cùng signed URL lỗi hoặc kết luận root cause từ timeout chung.

### Bộ failure injection

- Network: offline, reset, delayed headers, slow body, duplicate frame, truncated SSE.
- Provider: unknown model, auth revoked, quota hết, overload, malformed JSON.
- Process: crash trước handshake, crash sau tool start, child không chịu exit.
- Storage: disk full, revision mismatch, permission denied, stale cursor, migration fail.
- UI: double click, navigation lúc request pending, hidden tab, consent stale, filter switch.
- Security: duplicate Authorization, hostile Origin, query token, path traversal, huge input.

## 17. Verification và bằng chứng cần lưu

| Loại | Lệnh/đầu ra | Chứng minh gì / không chứng minh gì |
| --- | --- | --- |
| JS contract | `node --test tests/browser/cloud_lab.test.mjs` | Parser/transport policy, không live provider |
| Python lint | Ruff check + format cho file đổi | Style/static issues, không integration correctness |
| Type | pyrefly theo config repo + dependency stubs | Type contracts, không runtime permissions |
| API | pytest Python 3.14 CI | Route/middleware thật, provider có thể mock |
| Browser | Playwright CI + mock regression | DOM/focus/request contract, không quota thật |
| Harness | executable smoke disposable workspace | Pinned runtime cụ thể, không mọi version |
| iOS | Swift test + simulator + real device riêng | Mỗi tầng bằng chứng tách biệt |
| Performance | fixed tasks, serial repeated runs | Chỉ môi trường/model/hardware đã ghi |

Không đưa credential/prompt riêng tư vào fixture/artifact. Snapshot phải sanitize,
không chỉ che vài ký tự đầu key. Nghiên cứu external code không được cấp quyền lấy
thông tin workspace/conversation hay chạy hook.

## 18. Sprint ordering và phụ thuộc

Không ước lượng ngày hoàn thành khi chưa có runtime/credential/platform cần thiết.
Mỗi sprint chỉ kết thúc khi gate tương ứng đạt, không theo số dòng code.

- S0: baseline CI + debug workspace Windows + alpha regressions.
- S1: error metadata/reset propagation + cooldown + strict-routing design/test.
- S2: OpenCode source/protocol research → smoke → adapter MVP có approvals.
- S3: bounded SSE/history recovery + usage evidence + cloud combo allowlist.
- S4: team identity + runner isolation → PTY có quyền hạn.
- S5: DAV connector và sync conflict handling.
- S6: iOS device pairing → native controls → signing/real-device.
- S7: optional local setup wizard, không chặn cloud roadmap.
- S8: packaging matrix + visual/accessibility/performance pass + release gates.

Có thể làm docs/tests song song; không parallelize những implementation chưa có
contract hoặc schema migration chưa thống nhất. Tách PR-sized increments dù vẫn
làm trên branch Arena hiện tại; không tạo branch ngoài phiên này.

## 19. Backlog thực thi ngắn hạn

| ID | P | Việc | Phụ thuộc | Done khi |
| --- | --- | --- | --- | --- |
| DBG-01 | 0 | Tìm nguyên nhân Windows editor timeout | trace/stage evidence | regression test + fix có bằng chứng |
| CLD-01 | 0 | Retry-After safe parsing/error metadata | không | unit tests đạt |
| CLD-02 | 0 | Cooldown UI không auto replay | CLD-01 | browser tests cancel/filter/cooldown |
| UX-01 | 0 | Consent reset khi filter đổi destination | không | regression test đạt |
| CLD-03 | 1 | Server error header propagation audit | providers/errors | typed contract tests |
| CLD-04 | 1 | Strict route không configured fallback | application routing | no paid/local leakage tests |
| OC-01 | 1 | OpenCode protocol coverage + smoke harness | executable/network | runtime evidence |
| OC-02 | 1 | Adapter lifecycle/approvals | OC-01 | create/run/cancel/resume tests |
| RTR-01 | 2 | Combo policy schemas | CLD-04 | negative tests + audit metadata |
| RTR-02 | 2 | Usage/reset provenance | provider contracts | unknown không bị hiển thị free |
| SEC-01 | 1 | Device/team permission design | auth boundary | threat model + migration |
| PTY-01 | 2 | Runner isolation/ownership | SEC-01 | cross-session denial tests |
| DAV-01 | 2 | Bounded connector | SSRF policy | fixture interoperability |
| IOS-01 | 2 | Pairing + aggregate history bounds | SEC-01 | Swift + API contracts |
| LOC-01 | 3 | HF metadata + llama.cpp optional planner | network/hardware | explicit setup consent + no auto fallback |
| REL-01 | 2 | Fresh install/upgrade/rollback matrix | stable MVP | required platform checks |

## 20. Definition of done cho mỗi increment

- [ ] Scope và security assumptions ghi rõ.
- [ ] Test mới thấy fail trước fix khi môi trường cho phép; hạn chế ghi trung thực.
- [ ] Targeted tests, lint/type và diff whitespace sạch.
- [ ] API/model/tool output không rò secret hoặc được thực thi ngoài ý muốn.
- [ ] Pending CI không được báo pass; failing CI không được gọi đã debug xong.
- [ ] UI mobile/keyboard/reduced-motion kiểm tra theo thay đổi.
- [ ] Docs/credits/pins/status cập nhật cùng code.
- [ ] Feature flag/capability không quảng cáo vượt mức runtime đã xác minh.
- [ ] Migration/rollback sẵn nếu có đổi persisted schema/credential/deployment.
- [ ] Chỉ commit/push branch phiên hiện tại; không merge khi gate chưa đạt.

Tài liệu liên quan: `security-cloud-platform-plan.vi.md`, `harness-platform-plan.vi.md`,
`cloud-models-preview.vi.md`, `read-only-access.md`, `harness-research/README.vi.md`,
`harness-research/9router-review.vi.md`, `hermes-integration-plan.vi.md`, `ios/README.md`.

## 21. Execution update — recovery hints backend

CLD-03 đã xác định một điểm mất metadata và implement đường selected recovery
monotonic deadline → canonical failure → terminal JSON Retry-After. Giữ nguyên
terminal no-replay header. Không forward raw headers tùy ý hoặc parse message prose.
CLD-03 **chưa hoàn tất toàn provider**: cần CI integration, kiểm tra actual admission
flows và raw upstream hint trước deadline selection. SSE sau commit không đổi header.

Bằng chứng local: 6 helper tests đạt, targeted pyrefly 0 diagnostics, Ruff sạch.
Đã thêm provider/API tests, chưa coi chúng pass trước khi CI chạy. DBG-01 Windows
editor vẫn unresolved; không sửa mù hoặc skip test để che timeout.


## 22. Execution update — strict routing và editor regression

- CLD-04: implement per-request Chat `X-OMM-Route-Mode` với configured default và
  strict opt-in. Application router bỏ model fallback list cho request strict,
  không mutate shared settings. Preview gửi strict; API khác giữ behavior hiện có.
  Tests mới cover router policy/default isolation, API propagation và invalid mode.
- DBG-01: tái hiện một cause cụ thể bằng Chromium source UI thật, mocked feed/API:
  epoch resync remount shell làm details panel đóng, khiến file button biến mất.
  Regression local red→green sau khi giữ open state cho đúng session và reload
  listing; kiểm tra không carry open state sang session khác. E2E test mới đã thêm.
- Chưa kết luận timeout Windows CI lịch sử là duy nhất do cause này. Chờ platform
  integration; không tăng timeout, không skip test và không nới path permissions.
- Local checks: 10 Node tests, Chromium epoch regression, Ruff và targeted pyrefly.
  Full Python 3.14 API/application tests chưa chạy trong sandbox.

### Tiến độ bổ sung: SSE text + harness epoch

Đã triển khai SSE text opt-in thay vì đổi mặc định toàn bộ preview: fail-closed
terminal validation, output/response caps, abort, strict route và không replay.
Client suite 13/13 và browser mocked-source kiểm tra plain text/XSS, partial EOF,
strict request, mobile layout đạt. Thêm E2E server cho SSE; chưa chạy full Python
3.14 local. Harness directory giữ trạng thái mở khi epoch resync, reproducer
Chromium đỏ → xanh; không khẳng định đã giải quyết toàn bộ timeout Windows.

Tiếp theo theo thứ tự ưu tiên:
1. Đọc CI sau constructor retry deadline fix; chặn merge nếu còn shard đỏ.
2. Xác nhận E2E disclosure/SSE trên Linux và Windows; bổ sung stalled-body abort
   và lỗi SSE sau một phần text qua transport thật, không chỉ mocked fulfill.
3. Contract live opt-in bằng provider được cấp quyền: 429/Retry-After, cắt stream,
   stop/length, hủy trong lúc đọc; không lưu secret hoặc prompt vào log.
4. Chuẩn hóa quota-aware cooldown giữa model được người dùng chọn, hiển thị lý do
   và yêu cầu consent khi đổi model; không reset identity hay né entitlement.
5. Coding-session adapter OpenCode/Hermes: permission boundary, tool approvals,
   workspace isolation, reconnect và session persistence trước khi tuyên bố tích hợp.

## Deep-debug tranche: body lifecycle, completion integrity, usability

### Bằng chứng mới (2026-10-27)

- CI `48189386726` / `883fc410`: cả 9 shard Playwright Linux/Windows/macOS
  và aggregate đạt; pytest aggregate thất bại. Không suy diễn thành toàn CI xanh.
- Annotation pytest chỉ ra test double thiếu port `stream_chat`, kỳ vọng 422 thay
  vì validation envelope 400 hiện hữu, và test cooldown còn cấm Retry-After.
  Bổ sung port failure-only, cập nhật đúng contract, đồng bộ fake monotonic clock
  ở HTTP boundary để assert chính xác 3600/3300 giây. Full runtime rerun chờ CI.
- TDD stalled-body: 13 đạt/1 lỗi trước sửa → 14 đạt sau sửa. Shared combined
  signal (user + 60s timeout) giờ chủ động cancel reader, bỏ listener ở mọi exit.
- Thêm HTTP loopback thật: headers + partial SSE rồi body đứng im; hủy trả
  AbortError, JSON đứng im trả TimeoutError, tổng đúng hai request. Không provider
  cloud, không credential, không phép đo hủy billing upstream.
- SSE CR-only/CRLF split-byte, giới hạn line 128 Ki ký tự/frame 256 Ki ký tự,
  error-event rejection, fatal UTF-8 và finish metadata. Node suite hiện 18/18.
- JSON cũng từ chối mixed tool+text, multiple choices và output vượt cap thay vì
  âm thầm cắt rồi gắn COMPLETE. Provider finish length được UI gắn TRUNCATED.
- UI thêm first-text latency (không phải token latency), character count,
  copy và download text-only. Không tự xuất prompt/key/model metadata. Browser
  Chromium mobile mock xác nhận stop/length, CR-only, copy, download, clear,
  plain text và không tự replay. Có E2E parametrized stop/length + export.

### Kế hoạch sâu: ưu tiên theo rủi ro, không theo số tính năng

| Track | Công việc kế tiếp | Điều kiện nghiệm thu |
| --- | --- | --- |
| P0 CI integrity | Rerun pytest 8 shards và Playwright 9 shards trên commit mới; phân loại flaky vs contract | Không merge khi stable required check đỏ; giữ annotation/root cause trong docs |
| P0 request lifecycle | Browser thật với server có delayed headers, idle body, partial error; pagehide/clear/stop | Không late DOM writes, không request tự phát, reader/socket được giải phóng |
| P0 secret boundaries | Audit clipboard/export/logs/crash path, key TTL và hidden-tab behavior | Provider key chỉ server; export không tự kèm prompt/key; error không phản chiếu upstream body |
| P0 workspace safety | Symlink/traversal, upload size/type, concurrent save, session deletion while editing | Negative tests trước sửa; không ghi ngoài workspace; conflict không mất dữ liệu im lặng |
| P1 stream rendering | Profile nhiều delta nhỏ, batch DOM theo frame với flush cuối/error/cancel | Đo before/after, không bỏ ký tự, không trì hoãn hủy hoặc báo COMPLETE sớm |
| P1 SSE compatibility | BOM, usage-only event, empty delta, unknown finish, malformed UTF-8, multi-choice | Document rõ subset; fail-closed với tool; cap mọi đường đọc |
| P1 recovery UX | Cooldown theo model, reset hint rõ nguồn, lựa chọn model khác do người dùng chủ động | Không rotation identity/account/IP; đổi destination phải xin consent lại |
| P1 coding harness | OpenCode adapter theo protocol/CLI đã được cấp quyền; session độc lập | Create/resume/cancel chạy thật, tool approval, workspace isolation, version pin |
| P1 Hermes | Lifecycle/permissions/reconnect, bounded stdout/stderr và exit cleanup | Live smoke opt-in, không tuyên bố parity chỉ nhờ adapter source |
| P1 web coding | Dirty-state guard, conflict resolution, multi-file navigation và terminal capability | Upload/edit/save/reopen có E2E; không giả terminal thật bằng output tĩnh |
| P2 deployment | Render persistent volumes, reverse-proxy SSE buffering, trusted-origin policy | Cold start/redeploy/reconnect được kiểm tra; không hardcode localhost trong browser |
| P2 WebDAV | Auth scopes, traversal/symlink, ETag/If-Match, lock/large-file behavior | DAV clients thật; negative security tests; không overwrite im lặng |
| P2 packaging | Reproducible binary, checksums, clean-machine smoke và upgrade rollback | Linux/Windows/macOS artifacts có provenance; runtime supported vs experimental rõ ràng |
| P2 iOS | Native shell/network/file lifecycle, background cancel, simulator/device smoke | Unsigned simulator không gọi là IPA đã ký; signing/device cần môi trường hợp lệ |
| P2 ASCII/WebGPU | GPU feature detect, context loss/recovery, reduced motion, Canvas2D fallback | Visual references + mobile capture; đo frame time/memory, không chỉ FPS ước đoán |
| P3 optional local | llama.cpp setup/download pin, disk/memory preflight, cancel/recovery | Opt-in, không thay cloud default; không gọi file model là đã verify khi chưa hash |

### Quy tắc debug cho các tranche sau

1. Mỗi lỗi phải có đường tái hiện và phạm vi chứng cứ (unit/mock/network/server/live).
2. Một thay đổi contract phải tìm tất cả tests/docs phụ thuộc, không sửa assert mù.
3. Failure fields mới phải kiểm tra dataclass replace trên tất cả subtype constructors.
4. Timeout dùng cùng clock domain; test fake clock phải phủ cả producer và HTTP boundary.
5. Mọi retry/fallback phải biết request đã commit text/tool chưa; không tự replay
   thao tác có side effect. Preview tiếp tục một request, không auto retry.
6. Không ghi timing mock thành hiệu năng production. First text khác first token;
   character count JS là UTF-16 code units, không phải billed token count.
7. Feature cần service/device/credential chưa có phải ghi blocked rõ, không tạo
   dữ liệu giả để làm giống đã tích hợp hoặc tự tuyên bố “unlimited”.

## Workspace integrity tranche: stale reads và explicit reconcile

### Root cause và thay đổi

CI `48802822950` / `63ceecd5`: pytest aggregate và pyrefly đạt. Playwright
aggregate đỏ vì hai Windows stop/length export tests dùng `Path.read_text()`
không chỉ định encoding. File Blob là UTF-8; test giờ đọc UTF-8 tường minh. Chưa
coi CI mới xanh cho đến khi rerun hoàn tất.

Tái hiện editor race bằng Chromium/source UI và API deferred promises:
1. Mở A, sửa nội dung A; click mở B nhưng giữ response B lại.
2. Bấm Save A, giữ write response; trả read B trong lúc write đang chờ.
3. Trước sửa, textarea chứa B trong khi save result thuộc A — có thể ghi nhầm
   nội dung ở lần Save sau. Một biến thể trả B sau khi người dùng tiếp tục gõ
   cũng làm mất nội dung đang thấy trong editor.

Cả save start và input mới đều tăng file request token: response đọc cũ không
được áp dụng. Hai reproducer fail trước/pass sau. Có E2E delayed-read regression
parametrized save/type. Đây là chứng cứ source UI/mock, không phải filesystem
concurrency test đa process hoặc full Python 3.14 local.

### Tính năng reconcile thủ công, không silently overwrite

- `Review latest server / keep edits`: đọc bản mới nhất, mở comparison, không
  thay textarea và không ghi file.
- `Accept compared revision / keep edits`: yêu cầu confirm, giữ nguyên editor
  text, nhận revision đã xem làm base mới. Người dùng tự merge; không tự merge
  hoặc tự lưu. Cancel confirm không đổi base.
- Save vẫn gửi expected_revision. Server đổi sau khi compare/accept tiếp tục
  bị từ chối; người dùng review lại rồi save rõ ràng.
- Review response tuân theo cùng token/active-session guard; save vô hiệu hóa
  action review trong khi write đang chờ.
- Chromium mocked-source xác nhận reject/accept, không implicit write, stale
  revision rejection, explicit save và mobile không tràn ngang. Mở rộng E2E
  conflict hiện hữu để chạy lại trên server CI.

### Còn phải làm, không đánh đồng với tranche này

- Draft storage unavailable: trước khi đổi file/session cần guard rõ để không
  dựa hoàn toàn vào sessionStorage; dirty-state trước reload/navigation.
- Reconcile hiện là manual compare, chưa phải three-way merge hoặc diff editor.
- Kiểm tra stale-open khi epoch rebuild/session deletion, reviewer bị ngắt mạng,
  server đổi newline/BOM/permission và write thất bại sau khi đã commit.
- Filesystem optimistic concurrency vẫn cần stress đa process; UI token chỉ
  ngăn stale response trong cùng panel, không thay khóa/atomic-write server.

## Coding-session resilience — optional browser persistence

The composer no longer uses sessionStorage as its only delivery queue. Each page
holds serialized snapshots in memory and persists them best-effort under the
existing `fcc.code.<session-id>` keys. A blocked getter or quota failure no longer
turns Send into a silent no-op, discards a draft on in-page navigation, or restores
a superseded pending command from storage during that page's lifetime. Reads
return isolated copies; accepted operation IDs clear the memory queue as before.
After a failed write, stale persisted state is removed when storage permits.

A visible status warns that reload/closing can lose unsent text or pending retry
state. This does not promise recovery across reload when storage is unavailable.
The file editor remains a separate draft mechanism with its own warning; this
change does not make workspace writes, providers or the network more available.
No permissions, model routing, automatic replay policy or server API changed.

Verification: six Node state tests cover blocked/quota/healthy storage, restored
compatibility keys, isolation, corrupt root values and access recovery. Chromium
source-UI tests with a mocked coding API passed under blocked, quota and healthy
storage: navigation preserves draft; failed Send retains the operation ID; manual
retry uses that same ID; acceptance clears draft/pending state; refresh does not
replay accepted work. Two supported-runtime full-server E2E cases are added for
blocked/quota storage and await CI. Local source-UI tests are not real harness
execution.

CI investigation: run 51898067621's job summary reports one cancelled macOS
Playwright shard (2/3), with the other reported test/quality shards successful;
the aggregate check consequently failed. Raw log download was unavailable from
the sandbox network, so no application root cause is claimed for that cancellation.

## Workflow guidance enters the real coding draft

The read-only recipe browser is now complemented by an optional coding-composer
picker: explicit catalog load, exact checklist preview, explicit append and
normal Send. It preserves the task, permission mode and chosen model. Active
run/approval/send/settings and stale-session guards prevent insertion at unsafe
transitions. This does not implement a new native adapter, scheduler, resource
limit or execution mode. OpenCode browser-session support remains unimplemented;
its supported launcher and catalog discovery must not be advertised as parity.

Targeted verification for this increment: 34 Node tests, 82 lightweight Python
tests, source-UI Chromium with mocked coding API under healthy/blocked/quota
storage, held-load navigation, busy and reload failure, literal HTML text, and
scoped picker axe scans on desktop/mobile. Full-server CI remains unconfirmed.


## Render coding-image implementation and remaining release gates

The image now explicitly bundles the locked Linux x64 Codex 0.153.0 native
runtime and Git, keeps native resources beside the binary, preserves upstream
LICENSE/NOTICE, uses a writable `/home/omm/workspace`, and runs non-root. Optional
language toolchains and other harnesses are not installed in the background.
The supported browser adapter is Codex; OpenCode browser parity remains open.

Fixed Docker HEALTHCHECK incorrectly targeting protected Admin status instead of
public `/health`. Added a container-only fail-closed entrypoint requiring strong,
separate Admin/model credentials, optional distinct reader credential, enabled
proxy auth and valid public container binding. Native/source compatibility is
unchanged. Build context excludes previews and common secret files; uv is pinned.

A dedicated PR `Render container` job builds the actual image, rejects unguarded
startup, checks native stdio initialization without network, boots with fresh
masked credentials, verifies GET-only deployment/auth/assets/coding discovery
and observes Docker's real health state. No paid Render resource is provisioned.
The default free Blueprint is explicitly ephemeral and not a promise of sustained
coding within free memory. `deploy/README.md` records operator setup and gates.

Local verification includes pure deployment/credential/probe tests and a real
handshake with the locked Codex binary. Docker is absent here; supported Python
managed download failed through the sandbox network. Full image/server tests
therefore require CI. Render connector lookup returned unsupported; no live
Render deployment or authorized-provider coding run was performed. These are
remaining gates, not completed tests or a claim that the entire roadmap shipped.


## Deeper debugging — view-bound uploads and measured state access

Reproduced a multi-file upload continuing after navigation: a delayed response
started a second POST and could overwrite the new view's draft snapshot through
a detached input. Batches now abort with their view and check ownership after
awaits; cancellation is not advertised as rolling back an already received file.
Confirmed conversation deletion now releases large composer snapshots and makes a
best-effort removal of browser persistence, with an empty in-page tombstone when
storage is unavailable. Separate file-editor drafts/project files are untouched.

Stream/control logic now inspects cached immutable pending-command metadata rather
than repeatedly parsing full draft/command snapshots. Full reads still return
isolated copies and retry identities are unchanged. Unit tests count parses;
server-backed E2E covers the lifecycle cases. The serial Node state-access
microbenchmark and its limits are recorded in
[deep-debug-session-state.md](deep-debug-session-state.md); its result is not an
end-to-end speed or provider-throughput claim. CI remains the supported-runtime
gate for this new increment, separate from the green baseline `cadfb64`.
