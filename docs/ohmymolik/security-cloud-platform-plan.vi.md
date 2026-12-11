# OMM: kế hoạch dài hạn security-first, cloud drive, ASCII và phân phối

Ngày lập: 2026-10-27. Đây là kế hoạch kỹ thuật và release gates, không phải danh
sách tính năng đã phát hành. Đọc cùng `hermes-integration-plan.vi.md` và
`harness-platform-plan.vi.md`. Ưu tiên bảo mật và khả năng kiểm chứng hơn số lượng
checkbox, nhưng không dùng “bảo mật” làm lý do bỏ qua usability/hiệu suất.

## 0. Diễn giải yêu cầu và giới hạn trung thực

- OMM là workbench/control plane; FCC là routing/compatibility; Hermes/Codex là
  execution engine. Quyền chạy agent tương đương quyền thao tác trên runner.
- Người dùng đã xác nhận “IPA” là ứng dụng iOS `.ipa`. Bắt đầu thin client native;
  signing/distribution vẫn cần chọn trước khi phát hành, không giả chứng chỉ.
- “Keyless” có ít nhất ba nghĩa: local không nhập khóa; đăng nhập bằng passkey/
  OIDC thay token thủ công; dùng model local không cần provider API key. Không
  nghĩa nào tự động cho phép anonymous remote shell hoặc dùng model trả phí miễn phí.
- Không hứa bảo mật tuyệt đối hay binary chạy trên 100% máy. Cam kết ma trận
  OS/architecture được test, fail-closed khi thiếu điều kiện, diagnostics hữu ích
  và các tính năng fallback được ghi rõ. Build xanh không phải bằng chứng runtime.
- Không đổi tên launcher cũ, phá tunnel hay buộc người dùng nhập secret vào chat.
  Mọi breaking security change cần migration, thông báo và đường rollback.

## 1. Baseline đã khảo sát

| Thành phần | Hiện trạng / khoảng trống |
| --- | --- |
| Proxy model auth | Có token và constant-time comparison; bảo vệ model API, không đồng nghĩa bảo vệ Admin |
| Admin trước đợt này | Có thể truy cập qua host/tunnel, chưa có credential boundary riêng |
| Khởi đầu hardening trong đợt này | Thêm `OMM_ADMIN_TOKEN` opt-in, Basic/Bearer riêng, guard cross-site mutation; cần CI/review trước release |
| Blueprint Render mới | Sinh Admin token và model token riêng; bật proxy auth; dùng `/health` public tối thiểu |
| Local compatibility | Không đặt Admin token thì vẫn giữ hành vi cũ; **không được coi là an toàn cho public URL** |
| Code workspace | Upload, explorer, editor và revision checks; không phải sandbox hay multi-tenant filesystem |
| Hermes | Adapter thử nghiệm opt-in; chưa có live validation đầy đủ với bản Hermes pin |
| Runtime/package | Python hỗ trợ chính; Rust/Go experimental; archive native không mặc nhiên có parity với Python |
| WebDAV / iOS IPA | Chưa có connector; có source thin client iOS read-only, chưa có signed IPA |

## 2. Threat model và tài sản phải bảo vệ

Tài sản: provider/admin/runner/cloud credentials; source code và file upload;
transcript/memory; runner filesystem; release signing identity; artifact và build
logs; danh tính/ngân sách người dùng. Phân loại secret, private content, metadata,
public artifact. Không mặc định transcript hoặc path là dữ liệu không nhạy cảm.

Các tác nhân/đường tấn công cần test:

1. Người lạ trên public host/tunnel; đoán token, CSRF, CORS, DNS rebinding, clickjacking.
2. Nội dung repo/web/skill/MCP/cloud không đáng tin: prompt injection, tool escalation,
   exfiltration qua URL/log/artifact. Dữ liệu không được trở thành policy điều hành.
3. Workspace độc hại: traversal, symlink/hardlink, device/FIFO, archive bomb,
   race filesystem và nhiều agent ghi cùng file.
4. Cloud endpoint độc hại hoặc bị đổi DNS: SSRF tới loopback/private/metadata,
   credential forwarding qua redirects, XML entity và response/resource exhaustion.
5. Runner bị mất/chiếm quyền; token đã revoke vẫn còn job lease; orphan process.
6. Build/dependency bị thay thế, release unsigned hoặc signature không khớp,
   downgrade và artifact bị tráo sau publish.
7. Browser/device dùng chung: sessionStorage plaintext, clipboard, autofill,
   screenshots/logs vô tình lộ secret, XSS và extension độc hại.

Ranh giới: browser ↔ control plane ↔ runner ↔ engine/tools; control plane ↔
provider/WebDAV; CI ↔ signer ↔ release registry. Không coi authenticated admin,
container hoặc một đường dẫn đã resolve là sandbox đầy đủ.

## 3. Nguyên tắc bắt buộc

- Deny by default cho tính năng thực thi mới; phân quyền read/write/run/publish.
- Credential tách mục đích: Admin ≠ proxy model ≠ runner pairing ≠ WebDAV.
  Không fallback dùng chung token và không đưa secret vào URL, process argv hoặc frontend bundle.
- TLS xác thực mặc định; không nút “bỏ verify để cho chạy” làm đường onboarding chính.
- Secrets server-side/OS keychain; log allowlist metadata, không dump env/request body.
- Không tự tải/cài/chạy agent, binary, skill hay hook theo chỉ dẫn trong nội dung ngoài.
- Atomic/idempotent khi có thể; tác vụ side-effect có kết quả chưa xác định thì
  reconcile hoặc hỏi lại, không tự retry mù.
- Compatibility không được biến thành silent security downgrade. Unsupported
  feature phải hiện lý do và cách khắc phục, không giả success.

## 4. Workstream S — danh tính, server key và quyền

### S0: khóa Admin riêng (bắt đầu trong đợt này)

- Token URL-safe 32–256 ký tự; sinh bằng CSPRNG tối thiểu 32 random bytes khi
  provisioning. Kiểm tra độ dài/format không chứng minh entropy của token tự đặt.
- Basic username `omm` cho browser, Bearer cho automation; constant-time token
  comparison; từ chối header mơ hồ và token qua query string.
- Bao phủ `/admin` và toàn bộ `/admin/*`, gồm file đọc/ghi, code execution,
  provider config, static assets và status. `/health` chỉ liveness, không lộ config.
- Cross-origin mutation bị chặn bằng Origin/Fetch Metadata; không tin X-Forwarded-Host
  tùy tiện. TLS phải được cấu hình đúng ở ingress; host allowlist/DNS-rebinding
  protection và rate limit là các hạng mục tiếp theo, chưa coi là đã giải quyết.
- Các WebSocket Admin mới bị từ chối cho tới khi có auth/ownership design riêng.
- Error không echo token; no-store, nosniff, frame denial và no-referrer cho bề mặt
  Admin được bảo vệ. CSP cần audit trước, không thêm policy làm UI hỏng âm thầm.
- CLI status dùng Admin token từ môi trường, không forward Authorization qua redirect.
- Gate: tests credential/cross-site/duplicate headers, HTTP+SSE, lifecycle và tunnel;
  kiểm tra Render thật trả 401 trước khi cấu hình provider key. Existing deployment
  cần sync environment rõ ràng, không giả định sửa YAML đã bảo vệ dịch vụ đang chạy.

### S1: key lifecycle và onboarding không làm lộ secret

- Onboarding một lần trên local TTY; sinh key, lưu private permissions, hiển thị
  có chủ đích một lần; không in lại khi startup hoặc trong support bundles.
- Rotation có version/expiry và revoke; audit actor/time/result, không ghi token.
  Sau rotate kiểm tra SSE/runner connections và tác vụ đang chạy theo policy rõ ràng.
- Giai đoạn chuyển tiếp token cũ cần giới hạn thời gian và explicit opt-in;
  không duy trì key mặc định phổ biến trong đường remote mới.
- Secret scanning trước commit/release; backup/restore mã hóa và thử restore.
- Rate limit theo identity + ingress; không tin IP header từ nguồn chưa được cấu hình.
- Gate: rotation/revocation tests, log redaction tests, crash/restart không reset key.

### S2: keyless đúng nghĩa và multi-user

- Local: chỉ loopback có xác nhận; không tự bật keyless trên 0.0.0.0/tunnel/cloud.
- Remote: passkeys/WebAuthn hoặc OIDC, session cookie Secure/HttpOnly/SameSite,
  CSRF token và re-auth cho thao tác nhạy cảm. Có logout/revoke sessions thật.
- RBAC: owner/operator/read-only; scope theo workspace/runner/connector và budget.
- Model local: chỉ công bố keyless khi thực sự kết nối được model local; không
  biến lỗi provider key thành chọn một endpoint khác ngoài sự cho phép.
- Gate: tenant isolation tests, session fixation/CSRF tests, account recovery và
  break-glass có audit; review độc lập trước mở multi-tenant public.

## 5. Workstream D — WebDAV / cloud drive

### D0: thiết kế adapter read-only trước

- Config gồm display name, HTTPS origin/base collection, secret reference,
  scope và quota. Username/password/app-password nằm trong secret store, không
  trong URL/query/href. Không dùng connector để đọc cloud cá nhân của người dùng
  trong cuộc trò chuyện này khi chưa được yêu cầu.
- Server-owned connection, không trình duyệt relay credential; connection test
  phải chạy qua cùng network policy với các thao tác thực, không qua probe bypass.
- Policy SSRF: chặn loopback/private/link-local/multicast/metadata IPv4+IPv6 và
  address-mapped IPv6; không chỉ kiểm tra string hostname. Kiểm soát DNS tại lúc
  connect và revalidation, giữ TLS SNI/Host đúng; URL validation đơn lẻ chưa đủ.
- Không tự follow redirect; nếu cần redirect allowlist thì không chuyển credential
  sang origin khác, không downgrade HTTPS. Không tự dùng ambient system proxy.
- PROPFIND Depth 0/1; XML parser không DTD/entity/network; giới hạn bytes/node/depth,
  timeout và item count. Parse từng status trong 207 Multi-Status, không coi 207
  là mọi file đều thành công.
- Canonicalize href dưới collection đã cấp quyền; kiểm tra encoding/traversal,
  encoded separator, Unicode/name collision và đường dẫn tuyệt đối ngoài scope.
- Gate: giả lập DAV endpoint, tests SSRF/DNS-rebind/redirect/XML bomb, lỗi quyền,
  canceled transfer và giới hạn bộ nhớ. Mặc định read-only cho đến D1 qua review.

### D1: import/export có kiểm soát

- Stream theo chunk, bounded concurrency/backpressure, cancel và progress thật.
- Quota file/transfer/workspace/user; reject quá giới hạn kể cả thiếu Content-Length.
- Import vào staging; checksum và rename sau khi hoàn tất. Archive extraction là
  thao tác khác có traversal/symlink/bomb checks; không tự mở/chạy binary nhận về.
- Upload dùng ETag/If-Match hoặc If-None-Match; conflict hiện UI. Retry chỉ khi
  semantics idempotent rõ ràng; partial upload không bị báo “build đã publish”.
- Default collection `OMM/artifacts/<project>/<build-id>` là đề xuất, không tự tạo
  hoặc ghi vào cloud cho đến khi người dùng xác nhận scope và thao tác.
- Gate: round-trip byte-for-byte, interrupted upload, conflict, quota và cleanup.

### D2: capability/provider matrix

- Nextcloud/ownCloud và DAV chuẩn trước; mỗi vendor khác thêm khi có môi trường
  kiểm thử và tài liệu capability, không suy rằng có HTTP endpoint là tương thích.
- Ghi rõ hỗ trợ range/ETag/MOVE/MKCOL/LOCK, max file và auth method theo backend.
- Optional local export folder nếu cloud offline; không silent fallback sang dịch
  vụ khác. Shared links chỉ nếu backend hỗ trợ và user chọn expiry/access scope.

## 6. Workstream B — build, binary và supply chain

- Ma trận tối thiểu dự kiến: Windows x64/arm64; macOS arm64/x64; Linux glibc/musl
  x64/arm64. Đánh dấu emulated-only khác native-tested, nêu minimum OS/runtime.
- Phân biệt Python wheel/server, packaged Python desktop launcher và experimental
  Rust/Go native archives. Không dán nhãn “OMM đầy đủ” lên binary chưa có parity.
- Pinned toolchain/lockfile; action pin bằng SHA; least-privilege jobs; không expose
  signing keys cho PR không tin cậy. SBOM, hashes, provenance và signature trước publish.
- Smoke trên máy sạch: unpack/install → first run → credential provisioning →
  health → login → workspace/upload/editor → engine handshake → shutdown cleanup.
- Upstream agent chưa cài: diagnostics rõ ràng + hướng dẫn bản pin, không auto-
  download thực thi không hỏi; có thể dùng viewer/editor mà không giả engine ready.
- Signed update manifest, verify trước replace, atomic update + rollback. Không
  overwrite config/keys/workspace; backup schema trước migration, test downgrade policy.
- Artifact sang WebDAV chỉ sau verification; manifest gắn commit/toolchain/OS/arch/
  checksum. Cloud upload success là gate riêng với build success.
- Gate: matrix phải đạt cho từng artifact được gọi supported; thiếu signing/notary
  phải đánh dấu unsigned rõ, không phát hành như release chính thức.

## 7. Workstream I — iOS/IPA (đã xác nhận)

- Trước tiên chốt PWA hay app native, iPhone/iPad, offline needs và distribution
  (TestFlight/App Store/ad hoc). Không coi .ipa là binary chạy được mọi thiết bị.
- Đề xuất app thin client kết nối OMM runner qua HTTPS; native Hermes/PTY trên iOS
  không được hứa như desktop vì sandbox, background và quy tắc phân phối.
- Keychain cho credentials, scoped session tokens, revoke thiết bị; không nhúng
  server master key trong app. Universal links/pairing có expiry và chống replay.
- Document picker/import/share sheet; file bookmark scope nếu cần; tài nguyên
  ngoài app chỉ dùng theo quyền OS. Chuyển nền phải pause/reconnect an toàn.
- Build cần macOS/Xcode SDK và signing/provisioning phù hợp. Người dùng quản lý
  Apple account qua kênh tin cậy, không gửi certificate/password/2FA qua chat.
- Gate: real-device tests, ATS/TLS, lifecycle/reconnect, accessibility, signed
  install theo distribution đã chọn. Chưa có các điều kiện đó thì không gọi IPA ready.

## 8. Workstream A — ASCII onboarding và trải nghiệm

- Website/workbench dùng ASCII aesthetic thật; typography monospace, hierarchy,
  trạng thái rõ. Không biến nội dung editor thành ASCII hoặc làm giảm khả năng đọc code.
- TTY: detect truecolor/256/16/mono, TERM=dumb, NO_COLOR, non-TTY/plain output.
  Chỉ dùng escape sequences trong output terminal đã kiểm soát; sanitize tool text.
- Key input dùng getpass hoặc input password phù hợp; không echo secret qua ASCII
  animation, command argv hay telemetry. Hỗ trợ password manager và paste chủ động.
- Animation chỉ khi có việc thật: proposed budget tối đa 30 fps, idle dừng, giảm
  chuyển động khi prefers-reduced-motion, tạm dừng khi tab ẩn; đo CPU/RAM thực tế.
- Không progress giả, không “security score 100%”. Hiển thị trạng thái live với
  nguồn và timestamp; lỗi có hành động khắc phục cụ thể.
- Keyboard/screen reader, high contrast, focus không bị giật theo animation,
  mobile safe area và clipboard explicit. Không ghi secret vào screenshot QA.
- Gate: narrow/wide, slow network, reduced motion, no-color và keyboard manual
  review; benchmark render riêng với workload engine để không đánh tráo kết quả.

## 9. Workstream P — hiệu suất và khả năng quan sát

- Baseline trước tối ưu: p50/p95 latency, event lag, memory/connection/workspace,
  CPU idle/active, tokens/cost/task success. Mẫu task/model/repo/policy phải giống nhau.
- Bounded pools/queues/caches; streaming I/O và chunked transfer; cache phải tách
  user/workspace/quyền, revoke quyền thì cache cũng invalidated.
- Không chặn event loop bằng filesystem/crypto/network sync; công việc dài có
  ownership, cancel, deadline và cleanup. Auth thất bại không đọc body lớn trước.
- Tối ưu profile-driven; mục tiêu ban đầu là không hồi quy baseline quá ngưỡng
  được thống nhất. Không đưa số nhanh hơn/tiết kiệm hơn vào README khi chưa đo.
- Observability không prompt/token/file body mặc định; opt-in debug có redaction,
  TTL và cảnh báo. Retention/quota áp dụng cho cả log, transcript và artifacts.

## 10. Thứ tự triển khai và release gates

| Mốc | Công việc ưu tiên | Gate để chuyển mốc |
| --- | --- | --- |
| R0 | S0 + deployment docs + tests | CI xanh; auth thực tế qua TLS/Render và không lộ secret |
| R1 | Key lifecycle, network/host/rate policies | rotation/revoke, CSRF/SSRF tests, threat-model review |
| R2 | WebDAV D0 read-only | network-connect policy + hostile DAV test suite |
| R3 | WebDAV import/export, artifact integrity | round-trip/cancel/conflict/quota + verification |
| R4 | Packaging clean-machine matrix | từng artifact supported có smoke/signature/provenance |
| R5 | ASCII onboarding + keyless identity | accessibility/performance + session/auth review |
| R6 | iOS thin client → signed IPA | signing + real-device + lifecycle/security matrix |
| R7 | Multi-user/scheduler/multi-agent | isolation/budget/recovery + independent review |

Đây là dependency roadmap, không phải deadline calendar. Mỗi mốc nên tách PR nhỏ,
backward compatibility tests và migration note. Không auto-merge chỉ vì unit tests
xanh nếu gate integration/live verification còn thiếu.

## 11. Backlog sát nhất sau thay đổi đầu tiên

1. Kiểm thử guard Admin với browser Basic, API Bearer, SSE và cấu hình TLS/tunnel.
2. Audit toàn bộ URL/redirect/outbound clients trước khi viết connector DAV.
3. Thêm secret provisioning/rotation CLI + redaction/support bundle tests.
4. Chốt profile local-keyless và authenticated-remote; UX migration cho deployment cũ.
5. IPA đã được xác nhận; chọn distribution/signing và kiểm thử thiết bị trước release.
6. Đo baseline workspace/Hermes streaming; hoàn tất live Hermes smoke riêng,
   không để roadmap bảo mật làm người dùng hiểu nhầm các tính năng cũ đã production-ready.

## 12. Khởi đầu iOS sau xác nhận của người dùng

Đã thêm `ios/`: Swift package core + SwiftUI app + Xcode project/scheme, icon OMM
và workflow macOS test/build simulator không dùng signing secrets. Client chỉ
đọc status/session/transcript, không render HTML, không chạy engine trên iOS.
Credential hiện chỉ ở memory, disconnect khi inactive; chưa triển khai Keychain
vì scoped pairing/revoke của server chưa xong. Admin token vẫn là quyền rộng: UI
read-only không phải RBAC. Chưa có IPA ký thật hay test thiết bị thực. Xem
`ios/README.md` cho giới hạn và release gate, không gọi simulator build là IPA ready.


### Kiểm chứng và bước tiếp theo của iOS

- CI `47948906572` tại commit `e63a4bf0`: Swift core tests và unsigned
  iOS Simulator build đều thành công. Không tương đương test thiết bị hay IPA ký.
- Bổ sung đọc history qua `/items?before=…`, encode cursor bằng URLComponents,
  loại ID trùng và chặn trên 500 items/view; không âm thầm cắt một page lịch sử.
- Test cursor opaque được thêm vào Swift suite; thay đổi mới phải chờ CI riêng.
  Không chạy được red/green tại sandbox vì thiếu Swift/Xcode.


### Increment: credential snapshot-only cho mobile

- Bổ sung `OMM_READ_TOKEN` độc lập, chỉ Bearer, bắt buộc có Admin token khác biệt.
  Allowlist GET/HEAD status, danh sách session, detail UUID và history `/items`.
- Từ chối config/files/bootstrap/events, mutations và mọi route mới không có trong
  allowlist. Basic vẫn chỉ dành cho Admin. Render mới generate ba khóa riêng:
  Admin, read-only và model/proxy; deployment cũ cần đồng bộ env thủ công.
- iOS khuyến nghị read-only token, không thay đổi memory-only credential policy.
- Đây là shared secret đọc toàn bộ session, chưa phải pairing/RBAC theo thiết bị.
  Chưa có expiry/hot rotation/audit/rate limit. Revocation bằng đổi env + restart
  mọi replica; không thu hồi dữ liệu client đã tải. Status vẫn chứa metadata vận hành.
- Swift history commit `ddfeb16c`: workflow `47949322560` thành công core tests
  và simulator build. Increment token mới phải chờ CI/integration riêng.
- Hướng dẫn chi tiết: `docs/ohmymolik/read-only-access.md`.
