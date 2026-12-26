# OMM — Chương trình nâng cấp dài hạn: chất lượng trước số lượng

> Trạng thái: kế hoạch thực thi, không phải danh sách tính năng đã hoàn thành.
> Ngày lập: 2026-10-27. Cloud-first; local opt-in. Mọi adapter phải tôn trọng quyền upstream.

## 1. Đích sản phẩm và nguyên tắc quyết định

OMM là coding harness/orchestrator có workspace, session, approval, model routing và workflow. Một dropdown không chứng minh một workflow hoạt động. Một benchmark nhanh không chứng minh sản phẩm nhanh. Một test mock không chứng minh provider thật tương thích.

Ưu tiên theo thứ tự: không mất dữ liệu → đúng quyền → đúng kết quả → khôi phục được → chi phí hợp lý → latency → tiện ích → trang trí. Không mở rộng đồng loạt khi nền đang đỏ. Giữ scope mỗi tranche đủ nhỏ để có thể review, bisect và rollback.

Không có chế độ "vô hạn" về RAM, context window hay quyền thực thi. Local cho phép tăng ngân sách rõ ràng và tự chịu tài nguyên, không bỏ sandbox/approval chỉ vì không trả phí API. Không cam kết mọi update đều nhanh hơn trên mọi máy; update phải có mục tiêu, chứng cứ và công bố regression nếu có.

## 2. Baseline cần bảo vệ

- Branch Arena cố định; không đổi branch để che CI đỏ.
- Workspace đã đối chiếu byte hash với 1.526 file của remote commit `7a1f1896`; không có khác biệt. Khôi phục HEAD/index bằng mixed reset, không thay nội dung file.
- Cloud client suite gần nhất 18/18; đây không thay kết quả CI hiện tại.
- CI `48807979719` thất bại. Annotation đã đọc gồm Windows navigation timeout tới `/admin`; cần đọc đầy đủ các failed jobs trước khi quy nguyên nhân. Không tăng timeout mù.
- Python runtime yêu cầu 3.14.10; môi trường local trước đó chỉ đủ static checks/browser tests. Không báo full server pass khi chưa chạy.
- Workspace stale-read fixes và reconcile thủ công đã qua source-UI mock; full integration phải được CI xác nhận.

## 3. Mode: ba trục độc lập, không nhập nhằng quyền

**Task workflow** là cách tổ chức công việc. **Permission policy** là quyền thật do server/tool executor kiểm soát. **Resource profile** là ngân sách. Chọn Build không tự thành full access; chọn Plan với prompt read-only chưa phải enforcement read-only.

| Workflow | Đầu vào tối thiểu | Các bước | Đầu ra/nghiệm thu |
| --- | --- | --- | --- |
| Plan | Mục tiêu, ràng buộc, repo scope | Inspect → làm rõ → chia việc → rủi ro → test plan | Kế hoạch có file dự kiến, phụ thuộc, câu hỏi; mặc định không sửa file |
| Code | Acceptance criteria, file scope | Inspect → test đỏ → sửa nhỏ → test → review diff | Patch + chứng cứ test; không khẳng định test chưa chạy |
| Build | Spec, môi trường, target | Plan → implement → build → smoke → package | Artifact được tạo thật, lệnh tái lập, giới hạn nền tảng |
| Debug | Reproducer, expected/actual | Thu log an toàn → giả thuyết → tái hiện → fix → regression | Root cause và test đỏ/xanh, không sửa đoán |
| Review | Diff/base, tiêu chí | Đọc change → tìm regression → verify → phân mức | Finding có vị trí/chứng cứ, không tự sửa nếu chưa cho phép |
| Test | Module, contract, matrix | Unit → integration → malformed input → concurrency | Test có oracle thật, không chỉ snapshot tự xác nhận |
| Refactor | Invariant và baseline | Characterization tests → chia boundary → thay từng bước | Hành vi giữ nguyên, không trộn feature vào refactor |
| Performance | Workload, SLO, môi trường | Baseline → profile → một thay đổi → đo lại | Median/p95, variance, RAM/CPU và correctness không giảm |
| Docs | Audience, source of truth | Verify commands → examples → links → review | Lệnh chạy được; không tài liệu hóa feature giả |
| Research | Câu hỏi, nguồn/phạm vi | Pin revision → đọc source → so sánh → thử nghiệm nhỏ | Phân biệt claim/source/test; license/credit rõ |
| Migration | Schema/version, backup | Dry-run → validate → migrate → verify → rollback drill | Không mất dữ liệu; migration idempotency được test |
| Release | Candidate, supported targets | Required checks → smoke → notes → rollout → monitor | Artifact/checksum/provenance và rollback đã thử |
| Incident | Triệu chứng, quyền truy cập | Contain → collect → recover → verify → postmortem | Không tự xóa dữ liệu hoặc restart vô điều kiện |
| UI/Accessibility | Users, references, devices | Inspect → interaction → keyboard/mobile → visual review | Focus/contrast/reduced motion/overflow; không chỉ ảnh đẹp |

Các profile sau chỉ là thiết kế: Economy, Balanced, Deep, Local Expanded, Custom. Không quảng cáo đã có enforce khi chưa nối backend. Mỗi task phải có cancellation, progress và capability disclosure.

## 4. Kiến trúc mục tiêu và thứ tự triển khai

1. **Workflow registry thuần dữ liệu:** ID ổn định, version, mô tả, bước, required capabilities, default budgets. Không chứa secret hoặc code thực thi tùy ý.
2. **Policy resolver:** kết hợp workflow + quyền session + capability harness + profile; deny rõ ràng khi thiếu khả năng, không silently downgrade.
3. **Execution boundary:** server kiểm tra lại từng tool call; frontend không phải security boundary. Preview model text không giả làm coding adapter.
4. **Adapter contracts:** create/resume/stream/cancel/approval/exit; timeout, event ordering và cleanup có chung contract tests, dialect riêng vẫn rõ.
5. **Telemetry boundary:** usage/timing không ghi prompt, file content hoặc key mặc định; request correlation không chứa dữ liệu người dùng.
6. **UI controls:** label workflow khác permission; hiển thị effective settings trước Send; đổi provider/model phải xem lại consent.

Không bắt đầu bằng việc chia toàn bộ repo thành nhiều package. Chỉ tách module khi có boundary thực, test seam và owner rõ; tránh abstraction chung cho các protocol không tương đương.

## 5. Token: đo tổng chi phí để ra kết quả đúng

### Đo gì

- Input/output tokens từ usage upstream nếu có; cached/reasoning tokens chỉ hiển thị khi provider cung cấp.
- Không quy đổi ký tự thành token bill chính xác; ghi unknown nếu thiếu usage.
- Tổng tokens và số request đến khi task đạt acceptance, không chỉ một lượt trả lời.
- Success rate, retry count, tool failures, lost-edit rate và chất lượng diff đi cùng chi phí.
- Ngân sách mỗi turn, session, tool output, file read và subagent; reserve cho phần trả lời cuối.

### Thử theo thứ tự

1. Bounded reads theo range/search, trả metadata rõ khi truncate; luôn có đường đọc nguyên văn cần cho edit.
2. Deduplicate tool output theo snapshot, không coi file cũ là mới; invalidate cache khi revision thay đổi.
3. Stable prompt prefix nếu backend hỗ trợ cache; không hứa cache hit khi không có usage.
4. Summary có provenance: giữ decisions, unresolved errors, modified paths, approvals; không biến summary thành instruction đáng tin từ tool.
5. Compaction checkpoint/recovery và so sánh task success trước/sau; không chỉ đo giảm context.
6. Anchor editing prototype ở workspace test riêng: stale anchors phải reject, newline/Unicode/duplicate-line tests; không thay editor production ngay.
7. Subagent/reviewer opt-in có ngân sách tổng, timeout và quyền hạn; nhiều agent có thể tốn hơn và chậm hơn, không mặc định bật tất cả.

Chưa làm lossy rewrite của Read/tool output dùng cho exact edit. Không reset identity, account, IP hoặc bỏ quota upstream để tạo cảm giác tiết kiệm.

## 6. Hiệu suất và ổn định: phòng thử nghiệm có thể tái lập

Workload tối thiểu: catalog 10/1000 models; workspace 10/1000 entries; file nhỏ/512 KiB; stream nhiều delta nhỏ; burst events; reconnect; long session; slow disk; slow headers; idle body. Tách cold/warm run, network thật/mock và máy đo.

Ghi CPU, peak memory, total latency, first text, p50/p95, dropped events, disconnect recovery, request count. Chạy baseline và candidate nối tiếp trong điều kiện tương đương; tối thiểu nhiều lượt đủ thấy variance trước khi kết luận. Không đặt target phần trăm thiếu baseline. Nếu tăng tốc làm sai nội dung, bỏ tối ưu đó.

Ưu tiên performance candidates: batch DOM updates có final flush; giới hạn render/history; hủy request cũ; backpressure; pagination; lazy load; cache có invalidation. Mỗi candidate cần kiểm tra cancellation/error/terminal ordering, không chỉ happy path.

## 7. Matrix kiểm thử bắt buộc

| Lớp | Ví dụ | Gate |
| --- | --- | --- |
| Pure/unit | Budgets, registry, event parsing, revision rules | Deterministic, malformed input, boundary values |
| Contract | Harness events, tool approvals, provider usage | Không quảng cáo capability chưa có |
| Integration | Filesystem/SQLite/process lifecycle | Atomicity, failure cleanup, stale revision |
| Network | Delayed headers/body, disconnect, 429/5xx | Abort/timeout bounded, không replay side effects |
| Browser | Mobile/desktop, keyboard, reload, hidden tab | Không mất draft; không render HTML model |
| Cross-platform | Linux/Windows/macOS, encoding/newline/path | Explicit UTF-8, shell differences, process exit |
| Security engineering | Traversal/symlink, access scope, secret logging | Negative tests trước mở capability |
| Live opt-in | Provider/harness được cấp quyền | Credentials không vào artifact/log; ghi cost/scope |
| Release | Clean install/upgrade/rollback | Data backup restore và artifact smoke |

Fixture phải portable. Dùng fake clock ở mọi boundary cùng domain. Không biến race test thành sleep dài; dùng barrier/deferred responses. Không đổi assertion chỉ để xanh nếu chưa chứng minh contract đúng.

## 8. Roadmap theo cổng, không hứa lịch giả

### Gate A — Baseline xanh

Phân loại tất cả CI failures, lấy traceback/artifact, xác nhận runtime. Exit: required checks xanh trên candidate; các failure chưa tái hiện có issue và phạm vi rõ, không merge mù.

### Gate B — Không mất công việc

Draft fallback khi sessionStorage lỗi; dirty-navigation guard; stale reads; session deletion/epoch rebuild trong khi edit/save; conflict recovery; concurrent writes. Exit: negative E2E + filesystem tests, user có đường khôi phục.

### Gate C — Workflow MVP thực chất

Registry + resolver + UI cho Plan/Code/Debug/Review trước; capability/permission enforcement trước specialized modes. Exit: mỗi mode có end-to-end acceptance, persisted selection và migration. Các mode chưa có backend ghi unavailable, không menu rỗng.

### Gate D — Context efficiency

Usage accounting → bounded reads → cache invalidation → summary checkpoint. Exit: benchmark task suite báo cả correctness và tổng cost, không chỉ token giảm.

### Gate E — Harness interoperability

OpenCode cloud-first, Hermes opt-in; version pin, lifecycle, approval, cancellation, resume. Exit: live smoke được cấp quyền. Freebuff chỉ khi xác minh giao diện được phép; không tích hợp bypass proxy.

### Gate F — Chuyên dụng và tiện ích

Test/Refactor/Performance/Docs/Migration/Release; templates có thể chỉnh; import/export config được validate và không kèm secret mặc định. Exit: mỗi workflow có fixture và golden task, không prompt dài mặc định mọi turn.

### Gate G — Phát hành bền vững

Render persistence/reconnect, binaries, WebDAV rồi iOS theo môi trường có sẵn. Local setup tùy chọn có disk/RAM checks. Exit: clean-machine smoke, recovery drill, docs và rollback.

## 9. OMP: nghiên cứu có nguồn, không chép claim

Nguồn: https://github.com/can1357/oh-my-pi ; README khảo sát ở `af39403e89fc21250eee47f11e692aab788a7b06`.

Các hướng README mô tả: anchor/hash-based edits, đọc có chọn lọc, memory theo project, reviewer/advisor và nhiều model roles. Các claim benchmark upstream chưa được tái lập trên OMM. Lượt này đọc README, chưa audit toàn bộ implementation ở revision đó. Trước reuse cần đọc file implementation liên quan và license tại revision, tránh vendor cả repo.

Không tự động áp dụng interception/retry từ upstream: OMM cần giữ replay safety sau text/tool commit. Không dùng tính năng reset stream để né entitlement. Memory cần provenance, TTL, project boundary và cách xóa; không tải bí mật vào context mặc định.

## 10. Nhận diện/logo và UX

Brief: OMM riêng, terminal-native, hình học đơn giản, đọc được ở 16/24/32px, monochrome trước rồi dark/light. Tham khảo tinh thần tối giản OMP, không sao chép biểu tượng. Logo là một tranche riêng: concept → người dùng chọn → SVG chuẩn hóa → favicon/header/README/app assets → accessibility và preview. Chưa thay asset hiện tại trong lượt lập kế hoạch.

UI phải thống nhất workflow/resource/permission, hiển thị limitation, không biến trạng thái preview thành production. Website ASCII/WebGPU cần fallback, reduced motion, context loss và kiểm tra thiết bị; không hy sinh thao tác coding để lấy hiệu ứng.

## 11. Quy trình mỗi lần nâng cấp

1. Ghi problem, baseline, acceptance và rollback.
2. Pin dependency/reference, đọc license/security boundary.
3. Viết reproducer/test trước sửa khi có bug.
4. Sửa nhỏ, self-review diff, chạy tests đúng lớp.
5. Ghi evidence: lệnh, môi trường, kết quả, giới hạn; không lưu secret.
6. CI đa nền tảng; live opt-in nếu feature cần provider thật.
7. Notes: Added/Changed/Fixed/Breaking/Known limitations; nâng version đúng policy, không bump tùy tiện mỗi commit.
8. Canary có người chủ động chọn; migration backup, rollback drill.
9. Sau release, kiểm tra failures và cập nhật golden tasks; không coi tag mới là kết thúc.

## 12. Công việc kế tiếp có thể thực hiện ngay

- Đọc toàn bộ annotations của CI `48807979719`, phân biệt test infrastructure và product regression.
- Tái hiện dirty draft khi storage unavailable, chặn mất dữ liệu trước thêm navigation tiện ích.
- Viết schema workflow registry độc lập với permission, unit tests invalid/unknown/version trước nối UI.
- Lập corpus tác vụ nhỏ có expected outputs để so token/context strategies; chưa gửi repo thật lên provider ngoài khi chưa có consent.
- Audit OMP implementation về bounded reads/edit validation tại revision ghim; ghi quyết định reuse/reject.

Tài liệu này bổ sung `super-long-coding-debug-plan.vi.md`; không thay thế bằng chứng test hoặc tự đánh dấu các backlog là đã hoàn thành.


## Implementation update — optional setup interface

The next increment is a read-only `/admin/setup` UI and static admin catalog API.
The CLI's language definitions now live in a shared pure application module.
No installation executor or arbitrary server-path scan endpoint was added.
Acknowledgment gates documentation links, not actual installation privileges.
Version probing and managed installs remain unimplemented.

Verification for this increment: 8 setup/CLI unit tests and 9 admin-access tests
pass in an isolated Python 3.11 run (not the complete Python 3.14 server suite).
21 Node tests pass, including URL-policy and malformed setup catalog cases.
Targeted static checks pass. New server-backed browser tests are committed but
not run locally: the current sandbox lacks a browser runtime. CI confirmation
is required before calling the web setup integration release-ready.


## Implementation update — workflow registry and preparation

A pure versioned registry now contains ten task recipes and four resource
profiles. A stdin-based offline CLI prepares task JSON without model/tool calls.
The admin router also exposes catalog/preparation endpoints with strict payloads;
no run, permission change, install or task persistence occurs. Budgets are
bounded advisory values, not enforced quotas or verified model capabilities.
See [workflow preparation](workflow-preparation.md) for the full contract.

57 workflow unit/CLI cases pass locally, including all 40 recipe/profile pairs.
With setup/CLI and admin access checks, the targeted isolated suite is 74 passes.
The supported-runtime route suite is committed but requires CI: local Python
3.11/Pydantic cannot evaluate standard TypedDict response models used by the
Python 3.14 application. Static checking passed; runtime success is not claimed.
CI for the preceding setup commit was still queued at the last check.

Next: confirm CI, then capability/permission resolution and explicit UI preview;
only later connect execution and real token accounting. Do not label these
recipes as enforced read-only or completed specialized harness modes.


## Implementation update — read-only workflow browser

`/admin/workflows` now exposes the real registry as a navigable workspace page.
It previews recipes, deliverables and preferred resource profiles, with a manual
copy action. It never submits task text or calls the preparation POST/provider
APIs. Registry data is validated and bounded, stalled reads are abortable, and
reload errors clear actionable selection. Execution, token enforcement and
capability/permission resolution remain future gates, not implied by this UI.

Six new Node cases cover transport, malformed catalogs, stalled cancellation and
checklist disclaimers. Chromium source-UI checks and desktop/tablet/mobile axe
scans passed. Server API/E2E integration remains awaiting CI; the previous CI run
was still queued during this increment. Work is saved in tested increments; no
claim is made that an unattended five-hour run or the complete roadmap finished.


The workflow-browser increment also adds seven static workspace contracts:
consistent navigation/current route, unique IDs, valid accessible references,
versioned shared assets and source asset existence across all three pages.
The combined targeted local suite is now 81 Python passes and 27 Node passes.
These do not replace full application/server/browser CI results.
