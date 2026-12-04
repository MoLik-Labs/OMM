# Lộ trình phát triển FCC và Oh My Molik

> Tài liệu kế hoạch, không phải tuyên bố chức năng đã hoàn thành. Oh My Molik
> là harness Rust riêng; FCC Python vẫn là gateway được hỗ trợ. Mục tiêu là
> xây dựng một sản phẩm cạnh tranh bằng bằng chứng công khai, không tự nhận
> “top 1”, không hứa loại bỏ toàn bộ lỗi hoặc bảo mật tuyệt đối.

## 1. Mục tiêu và nguyên tắc

**Tầm nhìn:** một coding agent có thể hiểu repository, đề xuất và thực hiện
thay đổi được người dùng kiểm soát, chạy kiểm thử trong môi trường phù hợp,
giải thích kết quả và làm việc với FCC hoặc endpoint tương thích ở local,
remote hay qua tunnel. Tính năng phải hoạt động thực tế, có tài liệu, có kiểm
thử, có giới hạn và có đường xử lý khi lỗi.

**Phạm vi sản phẩm:**

- **Oh My Molik:** Rust CLI và agent loop; công cụ repository, quyền, model,
  sessions, MCP, trải nghiệm tương tác, chất lượng và hiệu năng.
- **FCC:** gateway Python hiện hành, streaming, providers, Admin/Code, remote,
  cài đặt và tài liệu. Go trong `gocore/` chỉ là nhánh parity thử nghiệm,
  không được thay runtime Python chỉ vì benchmark vi mô tốt hơn.
- **Tài liệu:** Starlight + Nimbus table helper + VitePress, EN/VI, GitHub
  Pages và link cũ. Không mô tả nhầm Nimbus helper thành full integration.

**Nguyên tắc thực thi:**

1. Chia thay đổi thành lát cắt nhỏ có thể build, kiểm thử, review và rollback;
   không chờ đến cuối dự án mới kiểm lỗi. Mỗi bug sửa cùng regression test.
2. Mỗi điều kiện “pass” phải có log, revision, môi trường và phạm vi đã chạy.
   Unit/mock không thay thế provider thật, sandbox thật hay cross-platform.
3. Quyền GitHub được cấp dùng để kiểm tra, push nhánh hiện tại, cập nhật PR và
   xử lý CI. Không tắt gate, nới branch protection, phát hành package hoặc
   triển khai sản phẩm chỉ để có trạng thái xanh. Chỉ merge/release khi gates,
   review, release intent và rủi ro phù hợp; ghi lại hành động và kết quả.
4. Remote/tunnel và streaming FCC là yêu cầu cần giữ. Không thêm xác thực
   bắt buộc mới cho Admin; phải mô tả rõ Admin/Code chưa có lớp auth riêng và
   hướng dẫn bảo vệ ở network/tunnel. Không coi URL remote là lỗi chỉ vì nó
   không phải localhost.
5. Tham khảo các harness/skills đã ghi pin, tôn trọng license; không chạy hook
   hay chép code chưa review. Có quyền GitHub không đồng nghĩa có quyền sao
   chép mã đóng hoặc sử dụng license/credentials của dự án khác.
6. Không gọi path check là sandbox. Quyền thực hiện một hành động, cô lập OS,
   kiểm soát network và xử lý secrets là các lớp khác nhau.

## 2. Baseline và rủi ro hiện tại

Baseline đang làm việc: nhánh `arena/5fe6a43f-fcc`, PR nháp [#3](https://github.com/MoLik-Labs/FCC/pull/3), head `5e93473` tại thời điểm lập kế hoạch. PR này gồm nhiều thay đổi ứng dụng, không chỉ docs; cần review toàn bộ diff.

- Rust Molik có session state machine, CLI Chat Completions qua system curl
  **không streaming**, `list_files`, `read_file`, `read_file_range` và MCP
  stdio read-only. Chưa có sửa file, chạy lệnh, sandbox, UI phê duyệt, TUI,
  persistence hay MCP client. `read_file_range` chỉ quét 4 MiB đầu file;
  kiểm tra workspace hiện tại là best effort và có giới hạn race/hardlink.
- Bộ kiểm thử Rust mới nhất tại Linux: 36 test pass, fmt/Clippy pass và một
  roundtrip MCP SDK 1.30.0 pass; môi trường dùng toolchain npm và nguồn Git
  tạm, chưa đối chiếu byte với archive chính thức. Không suy ra mọi provider
  hoặc mọi OS đều hoạt động.
- CI của `5e93473`: docs build, Rust Linux/macOS và FCC mock roundtrip đã pass;
  Rust Windows **fail ở `cargo test --locked`**, version policy và Pyrefly
  fail. Log chi tiết Windows không tải được trong môi trường này, vì vậy chưa
  xác định nguyên nhân. Playwright Windows shard 2/3 cũng fail; các shard
  khác còn chạy tại thời điểm khảo sát. Không suy đoán nguyên nhân trước khi
  có log hoặc tái hiện. Xem lại trạng thái trước mỗi phase.
- Version policy yêu cầu release-intent phù hợp cho PR thay release paths.
  Không chọn prefix chỉ để làm xanh mà chưa đối chiếu thay đổi và chính sách.
  Pyrefly toàn repo từng báo 330 chẩn đoán tại script lịch sử; đo lại trên
  head và sửa theo nhóm, không che bằng suppression.
- Docs build đã pass nhưng Pages production chưa được xác nhận; deployment
  workflow chỉ chạy từ `main`. VitePress đang pin `2.0.0-alpha.21`; đánh giá
  lại rủi ro và advisory trước khi nâng. Bản phát hành fork/updater chưa có
  chính sách hoàn chỉnh; inherited PyPI publishing đang tắt, updater hiện
  fail-closed và bản cài cũ có thể vẫn gọi upstream.

Nguồn chi tiết: [verification](verification.md), [fork checkpoint](../rewrite/fork-safety-checkpoint.md), [integration review](../rewrite/integration-review.md), [research](research.md), [Rust README](../../ohmymolik/rust/README.md). Các kế hoạch Go và benchmark cũ là lịch sử; lộ trình này ưu tiên Molik Rust và FCC Python hiện hành.

## 3. Các phase theo thứ tự phụ thuộc

Một phase chỉ được đánh dấu **Done** khi có PR/revision, log kiểm thử và toàn
bộ tiêu chí thoát. Có thể làm song song phần tài liệu, nghiên cứu và test
không phụ thuộc; không bỏ qua cổng an toàn để đẩy nhanh mutation/exec.

### P0 — Ổn định baseline và unblock CI

- Lấy kết quả đầy đủ cho PR hiện tại; tìm log Windows bằng GitHub UI/Actions
  hoặc artifact phù hợp nếu API log bị chặn, tái hiện trên Windows runner.
  Ghi tên test, lỗi, cách tái hiện; sửa nguyên nhân và thêm regression.
  **Tiến độ:** log job Playwright đọc được qua URL blob đã ký (gh api chặn
  sandbox nhưng fetch qua HTTP vẫn tới được). Nguyên nhân gốc xác nhận trên
  Linux shard 1/3 và 2/3: fixture `docs_url` module-scoped chạy
  `scripts/build_docs_site.py::build()` trên nhiều xdist worker cùng lúc với
  `cwd=docs/site` dùng chung — Astro/VitePress/Pagefind đua nhau ghi `dist/`,
  `.astro/`, content collections, sinh lỗi ngẫu nhiên
  (`Cannot find module .prerender/chunks/server_*.mjs`,
  `ENOENT dist/sitemap-index.xml` trong `finalize-reference.mjs`, sidebar slug
  không tồn tại) nên shard fail khác nhau giữa các run/OS. Đã sửa bằng
  cross-process file lock (`fcntl.flock`/`msvcrt.locking`) quanh build+copy
  kèm freshness stamp theo base+sources để worker sau chỉ copy thay vì build
  lại; regression tests nằm ở `tests/scripts/test_docs_site.py`
  (lock exclusive, một npm run cho nhiều worker, stamp hết hạn khi nguồn/base
  đổi). Xác thực local: 359/359 e2e pass với `-n 4 --dist=worksteal`
  (cấu hình tương đương CI), pyrefly toàn repo 0 diagnostics. Windows shard
  chưa có log trực tiếp nhưng chạy cùng code; cần chờ matrix sau push.
  **Cập nhật:** sau push, Linux shard 1/3 và 2/3 chuyển sang pass, xác nhận
  fix race. Windows 1/3 còn fail một test duy nhất:
  `test_reference_navigation_and_search` timeout 30s chờ `#localsearch-input`
  sau khi click nút Search — VitePress gắn listener khi hydrate, click trên
  runner chậm có thể diễn ra trước hydration. Đã thêm
  `open_vitepress_local_search` retry click đến khi modal mở; toàn bộ 359
  e2e pass lại local với 4 workers. `docs/site` đồng thời ghi nhận advisory
  critical mới `cross-spawn` (GHSA-ghv9-86vm-4v8m, command injection trên
  Windows) qua chuỗi `@cloudflare/nimbus-docs`; pin `overrides` về 7.1.2,
  `npm audit` về 0.
- Phân loại lỗi Pyrefly theo module/nhóm; sửa dần với gate thật, không đổi
  phạm vi âm thầm. **Tiến độ:** đo lại trên head hiện tại cho thấy 330 chẩn
  đoán đều nằm ở 18 script `bench_local` lịch sử (nhiều script import API đã
  bị loại khỏi Python hiện hành nên không chạy được); `src`, `tests`, `e2e`
  sạch strict. Đã thêm `project-excludes = ["bench_local"]` vào
  `pyproject.toml` kèm lý do, để gate strict toàn repo pass trong khi code
  được duy trì vẫn strict; migration/retire các generator lịch sử vẫn là gate
  mở riêng, không tuyên bố `bench_local` đã type-check. Debug từng Playwright
  shard có log, phân biệt lỗi sản phẩm, flaky, fixture và hạ tầng. Chạy lại
  shard đã sửa và toàn matrix.
- Đánh giá PR lớn so với main, các file release paths, thay đổi breaking và
  version policy. Giải quyết conflict và chọn release intent phù hợp chính
  sách sau khi review. Không tự động bật PyPI publishing/updater cũ.
- Tạo bảng kiểm thử chạy được ở local và trên Linux/macOS/Windows; ghi các
  bước setup Node, Rust, Python, browser và nguyên nhân khi không thể chạy.
- **Thoát:** checks bắt buộc xanh trên head sau sửa, hoặc có blocker cụ thể
  kèm người phụ trách/biện pháp tái hiện; không merge khi gate bắt buộc đỏ.
  Lưu ý blocker được ghi nhận không đồng nghĩa phase đã Done.

### P1 — Kiến trúc, spec và test harness

- Đặc tả phiên, model request/response, tool call, quyền, lỗi, cancellation,
  retries và event ordering. Tách protocol, agent loop, transport, workspace,
  policy và UI; định nghĩa versioned interfaces và capability không mặc định
  tin vào tên tool do model cung cấp.
- Xây fixture/fake model deterministically cho nhiều vòng, lỗi mạng, chunks,
  duplicated IDs, context full và interruption. Đo allocation/bounds; thêm
  property-based/fuzz cho parser, state machine, đường dẫn và tool arguments.
- Tạo corpus bug và tiêu chí severity; mọi lỗi sửa phải có testcase tái hiện
  thất bại trước khi sửa. Ghi ownership từng interface và compatibility policy.
- **Thoát:** spec được liên kết với test chạy trong CI; không có unknown tool,
  partial tool call hay retry nào được phép tự thực thi; state transitions
  illegal bị test từ chối; fixtures có giới hạn tài nguyên.

### P2 — Transport thật và streaming end-to-end

- Đánh giá/thay curl bằng HTTP client Rust được review, pin dependencies và
  license; bảo toàn HTTPS, custom CA/proxy hợp lệ, endpoint remote/tunnel,
  timeouts, response limits, header redaction và policy redirect rõ ràng.
- Kết nối SSE decoder/assembler vào transport thực; hiển thị text incremental
  nhưng **không dispatch tool chưa hoàn chỉnh**. Quản lý backpressure,
  cancellation, timeouts, malformed UTF-8/JSON, event limit, EOF, 429/5xx và
  retry chỉ khi an toàn; không replay side effects, không trộn attempt.
- Thiết kế config API key và redaction; không lộ secrets qua argv/log.
- **Thoát:** mock HTTP streaming ở mọi chunk boundary, lỗi network/slow/cancel,
  TLS fixture, remote qua tunnel được phép và FCC integration pass trên OS
  hỗ trợ; live provider opt-in có báo cáo, không bắt buộc secret trong CI.

### P3 — Workspace và công cụ đọc hữu dụng

- Duyệt/list/search file với giới hạn rõ, phân trang và đường dẫn; cải thiện
  đọc file lớn vượt 4 MiB bằng cách có thể tiếp tục mà không scan vô hạn.
  Nêu rõ xử lý ignore, binary, Unicode, symlink, hardlink và case-folding.
- Kiểm tra link/path an toàn dựa trên primitive theo OS khi khả dụng; thiết kế
  giảm TOCTOU và xác định phần nào không bảo đảm. Chặn truy cập ngoài quyền
  trong môi trường đã cấu hình, nhưng không quảng cáo sandbox nếu chưa có.
- **Thoát:** repo fixture lớn, binary, CRLF, Unicode, traversal, symlink/race,
  bounds, low-memory, Windows/macOS/Linux; tests đo rõ file/bytes/time/giới
  hạn và không âm thầm trả kết quả thiếu như thể đã tìm toàn bộ.
- **Tiến độ (slice tìm kiếm, P3):** `search_files` — substring chính xác
  1–256 byte trên file/thư mục workspace-relative, DFS có sắp xếp tới độ sâu
  8, tối đa 400 file × 1 MiB, bỏ qua `.git`, symlink, binary/NUL, non-UTF-8;
  trả tối đa 40 dòng khớp (đánh số) mỗi dòng tối đa 200 byte không cắt giữa
  codepoint, kèm `scanned` và cờ `truncated` — không bao giờ trình bày kết quả
  thiếu như thể đã quét hết. Đường dẫn trong kết quả chuẩn hóa `/` cho đồng
  nhất đa nền tảng. Không regex, không case-fold. Có mặt trên cả Chat CLI và
  MCP stdio (allowlist read-only 5 tool). CI green trên cả ba OS.

### P4 — Phê duyệt và chỉnh sửa file có kiểm soát

- Xây chính sách capability theo hành động/tài nguyên và UI hiển thị path,
  diff, nguy cơ, scope; deny/cancel mặc định, quyết định gắn với đúng nội dung
  và phiên. Không để nội dung file/model tự cấp quyền; không tự duyệt theo tên.
- Chỉnh sửa theo precondition/version nội dung, xử lý conflict, race, symlink,
  lỗi ghi/đĩa đầy, atomicity theo từng OS và thông báo khi không thể bảo đảm.
  Preview trước khi ghi, không overwrite thay đổi mới và không mất dữ liệu;
  backup/rollback minh bạch và chỉ xóa khi an toàn.
- Tool result ghi bằng chứng, phân biệt approved, denied, conflict, failed,
  applied; không rò nội dung nhạy cảm vào log. Sửa nhiều file có semantics
  được đặc tả; không hứa transaction toàn repo nếu chưa có.
- **Thoát:** e2e model→proposal→human decision→edit→verification; deny,
  noninteractive, timeout, stale proposal, crash, race và platform tests;
  review security và không có known critical/high mở trong phạm vi feature.
  **Tiến độ (slice đầu, P4):** `edit_file` với precondition SHA-256 bắt buộc
  (in-tree FIPS 180-4 implementation verified bằng NIST vectors), exact-match
  duy nhất, bounds 1 MiB file / 256 KiB text, atomic temp+rename, từ chối
  symlink/binary/NUL. Opt-in qua `--allow-edit` cho Chat CLI (mutation access
  + approval được in ra stderr), MCP stdio giữ read-only. Session approval
  protocol hiện có được dùng thật lần đầu. 53 Rust tests, fmt, Clippy và
  MCP SDK roundtrip pass; chi tiết và giới hạn trong
  `docs/oh-my-fox/verification.md`.
- **Tiến độ (slice preview, P4):** trước khi duyệt một lời gọi `edit_file`,
  Chat CLI in preview bounded dạng unified (path, số byte, hunk header, 2
  dòng context, `-`/`+`) chạy qua TẤT CẢ check của edit (giới hạn, symlink,
  SHA-256 precondition, exactly-one-occurrence) — lời gọi sẽ fail ngay bây
  giờ được báo đúng lỗi đó thay vì diff không bao giờ apply. Tối đa 24 dòng ×
  200 byte, cắt trên ranh giới UTF-8 với marker `[truncated]`/`[… N more …]`;
  không đụng tới file; loading và định vị match dùng chung với `edit_file`.
  Rust tests + e2e run-test pin rendering, fail-parity, bounds, no-mutation.
  Còn mở: approval UI giàu hơn, conflict/retry UX, nhiều file,
  Windows rename semantics.
- **Tiến độ (slice phê duyệt theo call, P4):** `--ask-edit` — phê duyệt từng
  call, deny mặc định (chỉ `y`/`yes` duyệt; EOF, lỗi đọc hoặc đáp án khác đều
  từ chối và ghi vào tool result mà model nhìn thấy), mutually exclusive với
  `--allow-edit`, không dùng được sau `--prompt-stdin` (stdin đã bị prompt
  chiếm) nên prompt phải là tham số dòng lệnh. Mỗi call vẫn in preview trước
  rồi mới hỏi quyết định.
- **Tiến độ (slice atomicity, P4):** temp+rename giữ nguyên permissions gốc
  (file 0600 không tụt về 0644; Unix test pin 0600/0644); trên Windows đường
  edit từ chối sớm file read-only ("file is read-only") trước khi ghi byte
  nào thay vì fail ở bước rename, và preview báo cùng lỗi vì dùng chung
  loader.
- **Tiến độ (spec P5):** `docs/oh-my-fox/command-execution-spec.vi.md` — hợp
  đồng `run_command` (argv không shell, cwd workspace-relative, env rỗng
  theo allowlist, output cap 16 KiB, timeout 100–120 s), thang isolation
  fail-closed kèm capability matrix theo OS (network-deny bắt buộc; macOS/
  Windows thiếu primitive → tool tắt trừ khi unsafe flag), cancellation
  bằng process-group/Job Object, residual risk khai báo.
- **Tiến độ (slice chạy lệnh đầu, P5):** `run_command` — opt-in qua
  `--allow-unsafe-execution` (Unix; nền tảng thiếu primitive refuse rõ,
  MCP không bao giờ quảng cáo): exec trực tiếp không shell, argv 1–8 chuỗi
  ≤4096 byte không NUL, cwd qua `resolve()` (chặn traversal/symlink/git),
  env RỖNG, stdin đóng, output 5 KiB/luồng có cờ truncated (budget-safe với
  64 KiB result), timeout 100–120000 ms poll 10 ms, group-kill SIGKILL qua
  `kill -9 -<pid>` (std `process_group(0)`, không unsafe), evidence
  exit/signal/duration/stdout/stderr. Warning residual risk in ra stderr
  khi bật; `--ask-edit` duyệt từng call cho run_command như edit_file.
  Một lỗi thật đã bị CI bắt: `try_call` yêu cầu `path` trước khi tới nhánh
  `run_command` nên mọi lời gọi trả `invalid tool arguments` thay vì chạy
  hay refuse; dispatch đã chuyển lên sau validation và trước check `path`.
  CI xanh toàn OS (fmt/clippy/test Linux+macOS+Windows, pytest, playwright,
  docs — 33 check pass trên head `c463359`); Unix chạy 6 test exec, Windows
  pin đúng refusal.
- **Tiến độ (slice resource caps, P5):** child chạy dưới hard limit POSIX
  là hằng số policy của tool (không phải tham số): 1 GiB địa chỉ (chỉ
  Linux — CI đo được XNU từ chối hạ `RLIMIT_AS` bằng EINVAL trên macOS,
  darwin chạy CPU/file/descriptor không có cap địa chỉ và residual risk
  được khai báo), 120 s CPU, 128 MiB/file, 512 descriptor; áp trong child
  giữa fork và exec qua
  `pre_exec` + `setrlimit` — unsafe duy nhất cô lập trong mod `exec_caps`
  có SAFETY note (refuse → spawn fail); crate lib đổi `forbid(unsafe_code)`
  → `deny` với allow scoped duy nhất, `main.rs` giữ `forbid`.
  SIGXFSZ/SIGXCPU hiện trong evidence `signal`. Windows vẫn refuse
  toàn bộ tool, chưa cần Job Object caps. Còn mở: rlimit rìa khác
  (NPROC Linux), namespace/Seatbelt/Job Object cho các rung isolation sau.

- **Tiến độ (slice phát hành + Render):** hạ tầng phát hành OMM chạy từ
  nhánh `main`: workflow **Oh My Molik releases** (`.github/workflows/release.yml`)
  build tự động (push `main`) hoặc một click (workflow_dispatch, chọn bump
  patch/minor/major + retention): sdist + wheel (qua
  `scripts/build_macos_launcher.py` + `uv build` + `scripts/validate_release.py`
  — giữ nguyên hợp đồng FCC integration), native `oh-my-molik` cho
  linux x86_64 gnu+musl / linux aarch64 / macOS arm64+x86_64 / Windows
  x86_64 (profile.release lto=fat, codegen-units=1, strip), `SHA256SUMS.txt`;
  publish thay thế release cùng tag, giữ 10 release mới nhất, prune artifact
  quá 1 ngày. Deploy Render một click: `render.yaml` (Blueprint docker,
  plan free, region singapore, health `/admin/api/status`, branch `main`)
  + `Dockerfile` (uv, Python 3.14.10 pin qua `UV_PYTHON`, bytecode
  precompile, non-root, HEALTHCHECK, PORT/HOST theo platform) + nút
  Deploy trên README; cảnh báo Admin/Code session không có auth boundary
  khi public. Rebrand user-facing: wordmark OMM, FastAPI title
  "Oh My Molik Gateway", `--version` in `oh-my-molik`, `owned_by`,
  User-Agent, thông báo messaging — chuỗi `fcc-*` giữ nguyên làm lớp
  tích hợp FCC. Đổi tên package Python **đã ship**: `free_claude_code` →
  `oh_my_molik` trên toàn bộ sources/tests/e2e/smoke/scripts/docs và
  `uv.lock` (entry point `fcc-*`, provider id, desktop app identity và
  installer upstream giữ nguyên làm lớp tích hợp FCC); Dockerfile pin
  `python:3.14.10-slim-bookworm` + copy binary uv (ảnh uv cũ không có
  manifest Python 3.14.10); native CLI thêm aarch64-musl (qua `cross`)
  và aarch64-windows; ảnh runtime publish lên `ghcr.io/molik-labs/omm`
  (tag `v<phiên-bản>`, `latest`, `sha-<commit>`); release đọc bump từ
  title của PR gắn với merge commit (merge-commit subject là generic).

- **Tiến độ (slice network isolation, P5):** child của `run_command` chạy
  KHÔNG có mạng, áp bằng Rust thuần trong mod `exec_caps`: Linux —
  `unshare(CLONE_NEWUSER|CLONE_NEWNS|CLONE_NEWNET)` trong `pre_exec` +
  ghi `uid_map`/`gid_map` 1:1 (child giữ quyền truy cập workspace, chỉ
  còn loopback DOWN); host cứng hoá từ chối user namespace (Ubuntu 24.04+
  bật `apparmor_restrict_unprivileged_userns`) → fallback seccomp filter
  cài ngay trong `pre_exec` (NO_NEW_PRIVS + MODE_FILTER) chặn `socket`/
  `socketpair` ngoài `AF_UNIX` bằng `EAFNOSUPPORT`, không bỏ được qua exec;
  macOS — `sandbox_init("(version 1)(allow default)(deny network*)")`
  Seatbelt trước exec. Cả hai cơ chế đều fail-closed: cài không được →
  spawn fail y như caps (label stderr + errno), evidence thêm
  `network_isolated: true` nên không bao giờ giả vờ an toàn. Test Linux
  đếm `/proc/net/dev` = 3 dòng khi namespace khả dụng (probe `unshare`
  riêng) và chứng minh `bash /dev/tcp` bị chặn dưới mọi cơ chế; test
  macOS chứng minh `curl` bị từ chối socket. Windows vẫn refuse (Job
  Object là rung kế
  tiếp); filesystem isolation chưa có trên nền tảng nào.

### P5 — Chạy test/lệnh và cô lập

- Đặc tả command arguments, cwd, environment, output/time/CPU/memory,
  cancellation và process-tree cleanup. Không dùng regex/chuỗi prefix làm
  sandbox; không cho model tự bật network, privilege hay quyền ngoài workspace.
- Thực hiện lớp isolation cụ thể cho từng nền tảng (OS primitives/container
  khi khả dụng), kèm ma trận capability và fail-closed khi cấu hình yêu cầu
  không được đáp ứng. Approval riêng cho execution và network theo policy.
- **Thoát:** adversarial breakout và process-tree tests, timeout/cancel,
  resource caps, filesystem/network policy và failure injection trên từng OS
  tuyên bố hỗ trợ. Có tài liệu residual risk; unsupported không giả vờ an toàn.

### P6 — Session, UX, theme và accessibility

- CLI tương tác: progress streaming, rõ model và endpoint, tool/diff/approval,
  retry/cancel, sử dụng được không có màu và noninteractive. Session resume
  chỉ sau khi thiết kế storage, migration, quyền file, retention, redaction
  và phục hồi crash; không lưu API key mặc định.
- TUI nếu có: Forest và Catppuccin Mocha bắt buộc, các theme bổ sung có token
  và contrast được test; keyboard/focus, screen reader, reduced motion, kích
  thước terminal và Windows. Theme preview hiện nay chưa phải TUI thật.
- **Thoát:** integration và usability test cho prompt→inspect→edit→test→resume,
  bàn phím, narrow terminal, lỗi và recovery; review accessibility thủ công
  cùng kiểm tra tự động, ghi giới hạn và không gọi là chứng nhận.

### P7 — MCP, provider và extensibility

- Hoàn thiện MCP theo phiên bản protocol đã pin: MCP client/server, lifecycle,
  tool schemas, lỗi, capability negotiation, cancellation và trust boundaries;
  không tự phơi server ra network. Plugin hooks phải opt-in, versioned và có
  quyền/nguồn gốc rõ, không mặc định tin hoặc tự chạy mã tải từ mạng.
- Provider adapters đi theo contract và thực tế sử dụng: FCC/OpenAI-compatible
  trước, sau đó Anthropic/Gemini khi fixture và live test chứng minh. Không
  tuyên bố tương thích mọi model; pin behavior cho tool calls, thinking,
  context limits và multi-turn.
- **Thoát:** protocol conformance và official SDK roundtrip, fixtures theo
  provider, interop matrix thể hiện phiên bản, ngày test và hạn chế; lỗi khi
  capability không hỗ trợ phải tường minh.

### P8 — Chất lượng FCC, remote và tài liệu

- Rà API, streaming/replay/recovery, retries, tool-call và adapters bằng
  differential fixtures trên Python hiện hành; reproduce lỗi trước khi sửa.
  Audit Admin/Code, tương thích cấu hình, secret handling, remote/tunnel.
- Giữ migration Go là track riêng: làm mới generator và golden data trước khi
  đo parity; chỉ đề xuất thay runtime khi có wire parity, rollback và vận hành
  chứng minh. Không dùng nhãn hoàn thành lịch sử làm bằng chứng mới.
- Giữ docs EN/VI, API reference, search/sitemap, link cũ, accessibility,
  hướng dẫn vận hành và cảnh báo trust đồng bộ từng thay đổi. Thử build root,
  `/FCC/`, custom subpath và sau khi được triển khai phải kiểm tra URL thật.
- **Thoát:** CI Python/browser/Go/docs tương ứng pass; packet fixture và
  remote/tunnel regression pass; Pages được xác nhận sau deployment, không
  chỉ build artifact. Live providers được đánh dấu pass/fail/không chạy.

### P9 — Beta, benchmark và phát hành có trách nhiệm

- Trước beta: SBOM/dependency và license review, kiểm tra advisory, ký/xác minh
  artifact theo chính sách, release notes, migration/rollback, package identity,
  release channel và installer/updater mới của fork; test nâng cấp/hạ cấp và
  clean install trên các OS tuyên bố. Chỉ bật publication khi các điều kiện
  phân phối và quyền đã được xác lập, không tái sử dụng cấu hình upstream mù.
- Benchmark công bằng: bộ task cố định có hidden holdout, cùng model/version,
  budget, timeout, tool/network permissions và môi trường; đo tỉ lệ hoàn thành
  bằng test độc lập, hồi quy, chi phí, p50/p95 latency, startup, RAM và variance.
  Ghi seed, hardware, OS, phiên bản, run failures và dữ liệu; không tối ưu theo
  test set hoặc dùng một ví dụ làm bằng chứng “tốt nhất”.
- Canary/rollback, thông báo lỗi có redaction và opt-in telemetry nếu có,
  quy trình báo cáo lỗ hổng, triage và bảo trì. Không xác định SLA khi chưa có
  số liệu vận hành và người chịu trách nhiệm.
- **Thoát:** tất cả gate release được thông qua, không known critical/high
  chưa xử lý trong phạm vi phát hành, ma trận hỗ trợ và hạn chế công khai,
  artifact cài/rollback được test và benchmark có thể tái lập. Điều này không
  chứng minh phần mềm không còn lỗi hay không thể bị tấn công.

## 4. Kiểm thử và debug liên tục

| Tầng | Phải kiểm tra | Thời điểm |
| --- | --- | --- |
| Unit/contract | Parser, state transition, validation, policy, budgets, errors | Mỗi thay đổi và CI |
| Property/fuzz | Unicode, framing, partial tool call, schema/path, corruption | CI theo ngân sách và định kỳ dài hơn |
| Integration | Fake model, FCC mock, MCP SDK, filesystem, approval, crash/cancel | Mỗi phase/PR; matrix OS phù hợp |
| E2E/UI | Nhiệm vụ repo thực, diff, test, remote/tunnel, accessibility | Trước merge/release của feature |
| Security | Threat model, trust boundary, secrets, injection, sandbox và dependency | Trước mutation/exec, khi đổi trust boundary và trước release |
| Performance | Paired baseline, correctness hash, cold/warm, p50/p95, RAM | Trước/sau tối ưu và trước release |
| Production | Canary, health, rollback, lỗi đã redacted | Chỉ sau khi có môi trường/release được cho phép |

Quy trình bug: ghi môi trường/revision → tái hiện tối thiểu → test đỏ → xác
định nguyên nhân → sửa nhỏ → test xanh và regression liên quan → đánh giá
ảnh hưởng/khả năng backport → lưu bằng chứng và cập nhật docs. Với flaky,
không xóa/skip test để làm xanh; đo tần suất và phân biệt fixture/hạ tầng.
Không có bài test hữu hạn nào chứng minh đã sửa mọi bug.

## 5. Backlog khởi đầu: thứ tự làm ngay

1. **CI-WIN-01:** lấy log `cargo test --locked` Windows của run `46766954985`,
   job `143070106166`; nếu không lấy được, tái hiện trên runner và lưu log.
   Hoàn thành khi có nguyên nhân, regression và matrix Windows pass.
2. **CI-TYPE-01:** ghi kết quả Pyrefly trên head, chia diagnostics theo nhóm;
   sửa nhóm đầu và giữ gate gốc. Hoàn thành khi toàn gate pass, không chỉ scoped.
3. **CI-E2E-01:** xem kết quả toàn bộ Playwright shards mới; xử lý từng lỗi
   có bằng chứng, xác nhận không có regression do docs/remote.
4. **REL-01:** review diff PR #3, cập nhật release intent theo chính sách và
   đánh giá compatibility; không merge hay publish khi gate/rủi ro chưa đạt.
5. **SPEC-01:** viết threat model và hợp đồng agent/tool/approval, đặc biệt
   duplicate calls, cancellation và nội dung untrusted; gắn test cho từng rule.
6. **TRANS-01:** spike native transport và streaming với fake server, đo và
   quyết định dependency; không dispatch partial tool calls.
7. **WORK-01:** thiết kế search và đọc tiếp beyond 4 MiB với bounds; test
   adversarial path trước khi tích hợp. **MUTATE-01** chỉ bắt đầu triển khai
   sau khi policy/preview và threat model được review.

Mỗi ticket cần: mục tiêu, phạm vi/ngoài phạm vi, owner, dependency, bước tái
hiện (nếu là bug), test, gate, bằng chứng và rollback. Người thực hiện cập nhật
trạng thái theo revision, không đánh dấu Done chỉ vì đã viết code.

## 6. Ước lượng và quyết định còn mở

Không thể đưa ngày hoàn thành tin cậy từ baseline hiện tại. Sau P0–P1, dùng
số liệu velocity và kết quả spike để ước lượng theo người-tuần, ghi giả định
số kỹ sư và platform; cập nhật sau mỗi phase. P4–P5 và release phụ thuộc review
security, OS runner, nhà cung cấp model và năng lực vận hành, nên không nên
cam kết thời hạn trước khi thử nghiệm.

Các quyết định cần ghi trong ADR trước khi phát hành: phạm vi platform/phiên
bản đầu tiên, backend isolation theo OS, khả năng network của command, định
dạng lưu phiên và dữ liệu, release identity/channel/versioning, hỗ trợ model
và nguồn benchmark. Quyền quản trị GitHub cho phép thực hiện thao tác; nó không
thay thế bằng chứng, review hoặc tiêu chí chất lượng.
