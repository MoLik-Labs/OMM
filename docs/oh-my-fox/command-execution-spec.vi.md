# Đặc tả chạy lệnh và cô lập (P5) — bản nháp thiết kế

Trạng thái: **spec, chưa hiện thực**. Không có tool chạy lệnh nào được quảng
cáo cho model cho đến khi ít nhất rung isolation đầu tiên tồn tại và được
kiểm chứng. `--help` hiện nói thật: "Command execution is not implemented."

## 1. Hợp đồng tool

`run_command` — mutation access, cần phê duyệt riêng theo policy execution
(không dùng chung consent của edit):

- Tham số (tất cả bắt buộc, `additionalProperties: false`):
  - `argv`: mảng 1–8 chuỗi, mỗi chuỗi ≤ 4096 byte, không chứa NUL. Phần tử
    đầu là tên thực thi, **không qua shell** (không `sh -c`, không nối ống
    do model viết).
  - `cwd`: thư mục workspace-relative (dùng `resolve()` hiện có, chặn
    traversal/symlink như các tool đọc).
  - `timeout_ms`: 100–120000.
- Environment: **không kế thừa**. Mỗi process nhận env đếm được — khởi điểm
  rỗng, bổ sung qua allowlist cấu hình tĩnh (`PATH` chỉ khi người dùng bật
  rung đó). Không bao giờ truyền `OMM_API_KEY` hoặc biến từ shell của CLI.
- stdin của process: đóng ngay từ đầu. stdout/stderr: chụp có giới hạn
  **5 KiB mỗi luồng**, đánh dấu `truncated` khi vượt. Con số này bắt nguồn từ
  ràng buộc 64 KiB của một tool result trong Session: JSON escape có thể nới
  mỗi byte lên 6 lần (\u00XX), hai luồng × 5 KiB × 6 ≈ 60 KiB + envelope vẫn
  nằm trong budget. Thread đọc vẫn hút cạn pipe sau khi đạt cap để con không
  bao giờ bị chặn khi ghi.
- Kết quả: `{"exit": <code|null>, "signal": <name|null>, "timed_out": bool,
  "duration_ms": n, "stdout": "...", "stderr": "...", "stdout_truncated":
  bool, "stderr_truncated": bool}`. Kill cả process-group khi timeout.

## 2. Thang isolation và nguyên tắc fail-closed

Không regex, không prefix chuỗi, không danh sách đen làm "sandbox". Mỗi rung
là primitive của OS; rung khai báo trong capability matrix và phải đo được
bằng test breakout:

| Rung | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Không shell, exec trực tiếp | ✓ | ✓ | ✓ |
| cwd khoá trong workspace | ✓ | ✓ | ✓ |
| Kill process-group (timeout) | `setpgid`+`SIGKILL` | `setpgid`+`SIGKILL` | Job Object |
| Resource caps | `setrlimit` (CPU/AS/FSIZE/NOFILE) | `setrlimit` (CPU/FSIZE/NOFILE — XNU từ chối `RLIMIT_AS`) | Job memory/IO |
| Network deny mặc định | `unshare(NEWUSER\|NEWNS\|NEWNET)` + map uid/gid; host từ chối userns → seccomp chặn socket ngoài AF_UNIX — **đã hiện thực** | `sandbox_init("(deny network*)")` — **đã hiện thực** | chưa — tool vẫn refuse |
| Filesystem read-only ngoài cwd | mount namespace + bind read-only | Seatbelt (dùng được nhưng deprecated) | restricted token (một phần) |
| Container | n/b nếu runtime có mặt | không | không |

Quy tắc:

- Rung không khả dụng trên nền tảng → `run_command` **từ chối thực thi** với
  lỗi nêu rõ rung thiếu; không bao giờ chạy với ít isolation hơn mà vẫn báo
  thành công ("unsupported không giả vờ an toàn").
- Network-deny là rung bắt buộc cho lệnh do model đề xuất; nếu OS không có
  primitive (Windows trong bảng trên) thì tool mặc định **tắt hoàn toàn**
  trên nền tảng đó trừ khi người dùng bật `--allow-unsafe-execution`
  (flag riêng, in cảnh báo residual risk ra stderr khi bật). Linux áp
  namespaces (host cứng hoá từ chối userns → seccomp chặn socket ngoài
  AF_UNIX, không bỏ được qua exec), macOS áp Seatbelt; nền tảng từ chối
  isolation → spawn fail (fail-closed như caps), evidence báo
  `network_isolated: true`.
- Phê duyệt execution tách khỏi edit: preview liệt kê argv, cwd, env keys,
  timeout; `--ask-exec` hỏi từng call, deny mặc định như `--ask-edit`.

## 3. Cancellation và cleanup

- Linux/macOS: child đặt vào process-group riêng (`process_group(0)` của
  std, không unsafe) ngay khi spawn; timeout/cancel → `SIGKILL` cả group qua
  `kill -9 -<pid>` (binary `kill` của môi trường CLI; thiếu thì fallback
  `Child::kill` cho chính child — residual: cháu sống sót khi không có
  `kill(1)`, đã ghi ở mục 4), rồi `wait` tái hậu kế.
- Windows: child gắn Job Object với `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`;
  đóng handle là kill toàn cây.
- Không tái sử dụng process; mỗi call một process, zombie được thu bằng
  wait chặn có timeout.

## 4. Residual risk (khai báo, không giấu)

- Không phải sandbox kernel-grade: namespace/Job chỉ giảm bề mặt; root trong
  namespace user vẫn có thể phá bộ nhớ của chính nó. Người dùng phải chạy CLI
  với user thường; CLI từ chối chạy tool này khi euid==0.
- macOS/Windows thiếu network-deny nguyên bản → tool tắt trừ khi unsafe flag.
- macOS không có cap địa chỉ (XNU từ chối hạ `RLIMIT_AS` bằng EINVAL): CPU,
  file size và descriptor vẫn được áp dụng; không nói dối về isolation.
- TOCTOU vẫn tồn tại ở mức thư mục (file swap giữa check và exec) — chấp
  nhận, ghi trong verification sau khi hiện thực.
- argv không qua shell loại bỏ injection shell nhưng không loại injection
  cờ (`--flag` do model đặt) — preview là lớp phòng duy nhất, phê duyệt là
  bắt buộc.

## 5. Thứ tự hiện thực dự kiến

1. **[đã hiện thực — slice đầu, Unix]** Exec trực tiếp không shell, cwd
   workspace-relative qua `resolve()` (chặn traversal/symlink/git metadata),
   env rỗng, stdin đóng, output cap 5 KiB/luồng có cờ, timeout 100–120000 ms
   poll 10 ms, group-kill như mục 3. Windows: refuse rõ
   "execution is not available on this platform" — fail-closed, không giả
   vờ. Tests: opt-in deny-by-default, evidence (exit/stdout/stderr), env
   rỗng, timeout group-kill, truncation, cwd validation, refusal trên nền
   tảng không hỗ trợ.
2. **[đã hiện thực — slice hai, Unix]** Resource caps là hằng số policy của
   tool, không phải tham số per-call: 1 GiB địa chỉ (`RLIMIT_AS`, chỉ Linux —
   CI đo được XNU từ chối hạ `RLIMIT_AS` bằng EINVAL trên macOS, nên darwin
   chạy không có cap địa chỉ và residual risk được khai báo), 120 s CPU
   (`RLIMIT_CPU`, khớp trần wall-clock), 128 MiB mỗi file ghi (`RLIMIT_FSIZE`),
   512 descriptor mở (`RLIMIT_NOFILE`); soft = hard. Áp dụng trong child giữa
   fork và exec qua `pre_exec` + `setrlimit` — unsafe duy nhất trong tool,
   cô lập trong mod `exec_caps` có SAFETY note (`setrlimit` từ chối →
   spawn trả lỗi, evidence `error: cannot start program` thay vì chạy không
   giới hạn); crate lib đổi `forbid(unsafe_code)` thành `deny(unsafe_code)`
   với `allow` scoped duy nhất tại mod đó, `main.rs` giữ `forbid`. CPU vượt → SIGXCPU hiện trong evidence `signal`. Tests: giá trị caps pin qua `ulimit` (đọc được từ dash và bash
   như nhau), writer vượt 128 MiB chết bằng SIGXFSZ. Windows: toàn bộ tool
   refuse nên chưa cần Job Object caps.
3. Rung network/filesystem Linux (user namespace) + test breakout hai chiều.
4. Seatbelt/Job Object cho macOS/Windows hoặc khai báo unsupported.
5. Ma trận e2e per-OS trong CI + mục verification.md.

## 6. Ghi chú đóng P4

- Nhiều file: mỗi `edit_file` là một call độc lập có SHA-256 precondition
  riêng — đó chính là cơ chế conflict; không có transaction toàn repo và
  không quảng cáo như vậy. Đặt nhiều call trong một batch vẫn bị Session
  giới hạn và phê duyệt từng call.
