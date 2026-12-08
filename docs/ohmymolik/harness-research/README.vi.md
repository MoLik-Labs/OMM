# Nghiên cứu OpenCode / Oh My Pi / DeepSeek Harness

## Kết quả thực tế

Đã clone ba repository bên dưới vào thư mục **được Git ignore**
`untracked/harness-research/`. Không vendor hàng chục nghìn file upstream vào
OMM. Revision đầy đủ được ghi trong [`sources.json`](sources.json); có thể dùng
để dựng lại checkout, không phụ thuộc HEAD upstream tiếp tục thay đổi.

| Harness | Repository | Revision đã đọc | License |
| --- | --- | --- | --- |
| OpenCode (ưu tiên) | https://github.com/anomalyco/opencode | `2b6d482ede3cbae830fe1c53354cff7c58c73eac` | MIT |
| Oh My Pi | https://github.com/can1357/oh-my-pi | `b2cb22084236f11613b63ad2ebd3f7970129f18a` | MIT |
| DeepSeek Harness | https://github.com/deepseek-ai/deepseek-harness | `da0d9842537f4ce472691d53ad9467eaa5a0b0a8` | MIT |

Đây là **source inspection**, chưa cài dependencies, chưa chạy build/plugin,
chưa benchmark hoặc gọi model thật. Clone thành công không có nghĩa browser
adapter của OMM đã hỗ trợ harness đó. Tên Oh My Pi/DeepSeek Harness được đối
chiếu với repo công khai tương ứng; người dùng vẫn có thể xác nhận repo khác.

## “Không lo limit”: tách đúng vấn đề

| Loại giới hạn | Cách xử lý hợp lệ | Điều không giải quyết được |
| --- | --- | --- |
| Context window | Compaction, chia task, giảm tool output, checkpoint | Không tăng RPM/TPM hoặc quota tài khoản |
| RPM/TPM/concurrency | Hàng đợi, giới hạn concurrency, chờ reset/Retry-After | Xóa lịch sử local không xóa số đếm server |
| Hết credit/quota gói | Dừng có thông báo, nâng quota hoặc chủ động chọn model local | Không retry vô hạn, không tạo/xoay identity để né quota |
| RAM/VRAM | Model nhỏ/quantized phù hợp, đo context thực tế | Model local không đồng nghĩa vô hạn tài nguyên |
| Dữ liệu local lỗi | Backup và chẩn đoán/migration đúng phiên bản | Không xóa state/auth/session như thủ thuật vượt hạn mức |

“Rotation” có thể chỉ việc thay khóa bị lộ hoặc bảo trì credential được cấp phép;
không đồng nghĩa với quyền tăng quota. Thiết kế OMM không dùng xoay khóa/tài khoản,
proxy identity hay xóa state để che usage. Fallback chỉ tới endpoint người dùng có
quyền sử dụng và đã đồng ý gửi dữ liệu; không tự chuyển source code sang cloud khác.

## OpenCode: cloud-first theo lựa chọn người dùng

**Cloud là hướng chính. Local AI chỉ là tùy chọn opt-in, tắt mặc định.**
Không tự chuyển sang local khi cloud lỗi/hết quota; không ép người dùng tải model.
Ưu tiên OpenCode với provider được phép sử dụng; Freebuff cần phân biệt native
CLI được hỗ trợ với proxy bên thứ ba. Xem
[review Freebuff proxy](freebuff-review.vi.md) trước khi đưa credential vào proxy.
Catalog model, quyền truy cập và data-use phải lấy từ nguồn chính thức đang dùng,
không dựa trên danh sách tĩnh của repo proxy.

### Tùy chọn phụ: local AI cho người chủ động bật

Đây không phải lộ trình mặc định. Xem
[hướng dẫn llama.cpp và kiểm tra model HF](llama-cpp-optional.vi.md).


Tại revision đã đọc, tài liệu providers mô tả tự phát hiện Ollama tại loopback
`http://127.0.0.1:11434`, LM Studio tại `http://127.0.0.1:1234/v1` và vLLM tại
`http://127.0.0.1:8000/v1`. Đây là endpoint từ **máy chạy harness**, không phải
localhost của trình duyệt khi OMM chạy trên Render/server khác.

- Chọn runtime local và model có khả năng tool calling; giữ API trên loopback.
- Ví dụ upstream sử dụng `ollama serve` và `ollama pull qwen3:8b`. Việc pull tải
  model và phụ thuộc mạng/license model; chưa thực hiện ở sandbox này.
- Chạy OpenCode trên cùng máy rồi dùng `/models` để xác nhận model được phát hiện.
- File [`opencode-local.example.json`](opencode-local.example.json) là profile
  tham khảo cho **revision đã pin**, không tự ghi vào cấu hình người dùng. Chỉ
  merge sau khi backup config và kiểm tra schema của bản OpenCode đang cài.
- Profile bật automatic compaction, giữ tail 4096 token, dự phòng 20% context;
  tắt background summary để tránh chi phí summary chưa dùng. Đây là lựa chọn
  thực nghiệm, **chưa benchmark**, có thể làm tăng độ trễ khi cần compact.
- Qwen 8B chỉ là ví dụ upstream, không khẳng định tốt nhất hoặc chạy được trên
  mọi máy. Chọn model/context/quantization sau khi biết GPU/VRAM, RAM và OS.
- Không mở tool-executing server ra Internet chỉ để trình duyệt truy cập được.
  Cần adapter phía OMM, auth, sandbox, ownership và approval được kiểm chứng.

Không có quota API cloud nếu toàn bộ inference thực sự ở máy riêng; vẫn có chi
phí điện, máy, thời gian, dung lượng model và giới hạn chất lượng/context.
Không cấu hình cloud fallback ngầm cho chế độ local-only.

### Tối ưu cloud: giảm token và request trước khi thêm tài nguyên

- Một task có mục tiêu và tiêu chí hoàn thành rõ ràng; checkpoint trước khi đổi
  nhánh công việc. Không mở lại task bằng cách gửi lại toàn repo mỗi vòng.
- Đọc file/range cần thiết, loại build artifacts và dependencies khỏi context.
- Giới hạn output test/search; lưu log đầy đủ thành artifact khi cần điều tra.
- Dùng model local/nhỏ cho tác vụ phù hợp; người dùng chọn model mạnh cho review
  khó. Đo tỉ lệ sửa đúng, không chỉ đếm tốc độ/token rẻ.
- Không retry prompt có tool side effect nếu chưa biết tool đã chạy hay chưa.
- Không coi việc giá hiển thị bằng 0 là không có quota gói thuê bao.

### Cloud có ngân sách rõ ràng

Đề xuất cho adapter OMM tương lai, **chưa triển khai** trong increment nghiên cứu:

1. Một request active cho mỗi session; provider queue dùng giới hạn công bố.
2. Đọc Retry-After; hiển thị thời điểm retry, cho phép hủy. Không retry sớm hơn
   reset hint quá dài: dừng và báo người dùng thay vì rút ngắn để gửi lại.
3. Retry có số lần/tổng thời gian tối đa và jitter; không retry lỗi auth/billing
   như lỗi mạng. Chặn lớp retry OMM nhân lên với retry nội bộ harness.
4. Báo token thực nếu provider trả usage; ước lượng phải gắn nhãn, không gọi đó
   là chi phí hóa đơn. Budget là advisory nếu không kiểm soát được mọi request.
5. Circuit breaker cho endpoint lỗi; không ghi credential vào log.
6. Fallback sang local chỉ khi bật rõ ràng, đủ context và protocol/tool compatible.

## Những gì đọc được từ source

### OpenCode

- [`providers.mdx`](https://github.com/anomalyco/opencode/blob/2b6d482ede3cbae830fe1c53354cff7c58c73eac/services/site/src/docs/content/providers.mdx): local discovery, cấu hình provider và việc usage theo quota gói.
- [`compaction.ts`](https://github.com/anomalyco/opencode/blob/2b6d482ede3cbae830fe1c53354cff7c58c73eac/packages/schema/src/config/compaction.ts): `auto`, `background`, `keep.tokens`, `buffer`.
- [`agent.ts`](https://github.com/anomalyco/opencode/blob/2b6d482ede3cbae830fe1c53354cff7c58c73eac/packages/schema/src/config/agent.ts): agent có `steps` và `permissions`; cần xác minh thêm enforcement/runtime trước khi tích hợp.
- [`model-retry.ts`](https://github.com/anomalyco/opencode/blob/2b6d482ede3cbae830fe1c53354cff7c58c73eac/packages/core/src/model-retry.ts) và [session runner retry](https://github.com/anomalyco/opencode/blob/2b6d482ede3cbae830fe1c53354cff7c58c73eac/packages/core/src/session/runner/retry.ts): có policy retry và sự kiện chờ retry. Không phải cơ chế reset quota.
- Root `package.json` có `postinstall`/`prepare`; chưa chạy chúng. Không đưa
  `bun install` vào luồng clone tự động trước review supply chain.

**Cảnh báo version:** cây source hiện tại có `packages/cli`, `packages/core`,
`packages/schema`; không lấy hướng dẫn cũ dựa trên `packages/opencode` rồi cho
rằng config/protocol vẫn giống. Profile này chưa được upstream CLI parse trực tiếp.

### Oh My Pi

- [RPC docs](https://github.com/can1357/oh-my-pi/blob/b2cb22084236f11613b63ad2ebd3f7970129f18a/docs/rpc.md) mô tả `omp --mode rpc`, request correlation và event protocol. Có thể nghiên cứu adapter stdio riêng; không giả định nó giống Codex ACP/JSON-RPC.
- [Settings](https://github.com/can1357/oh-my-pi/blob/b2cb22084236f11613b63ad2ebd3f7970129f18a/docs/settings.md) và [retry policy](https://github.com/can1357/oh-my-pi/blob/b2cb22084236f11613b63ad2ebd3f7970129f18a/docs/non-compaction-retry-policy.md) tách compaction khỏi retry. Chính sách upstream không tự động trở thành chính sách OMM; cần review trước mọi cách chọn credential/fallback.
- Phân biệt Pi gốc với Oh My Pi; launcher `fcc-pi` hiện có chưa chứng minh khả
  năng tương thích Oh My Pi. Không đánh dấu browser selectable chỉ vì có tên.

### DeepSeek Harness

- [README](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/README.md): kiến trúc plugin/Cordis, developer preview, khả năng breaking changes.
- [Providers](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/user/guide/providers.md): custom endpoint có các protocol OpenAI Completions/Responses, Anthropic Messages, Gemini. Endpoint compatible không bảo đảm cùng semantics.
- [Safety notice](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/SAFETY.md): experimental, chưa security-audited; có thể chạy lệnh/code và truy cập tài nguyên được cấp. Cần môi trường dùng một lần/least privilege, không coi approval là sandbox.

## Gate trước khi bật OpenCode browser sessions trong OMM

1. Pin executable/package, kiểm tra license/hooks/dependency và protocol capabilities.
2. Chạy smoke local trong workspace thử nghiệm, credential không có quyền production.
3. Implement adapter với bounded frames, stderr riêng, cancellation, process-tree
   cleanup, session ownership, resume mapping và approval fail-closed.
4. Kiểm thử disconnect giữa tool call, output quá lớn, retry khi đã có side effect,
   quota hết, context đầy, server restart và local model offline.
5. Benchmark task cố định: latency, peak memory, usage, tỉ lệ hoàn thành đúng và
   chi phí với model/hardware cụ thể. Chưa có số liệu thì không quảng cáo nhanh hơn.
6. Chỉ khi qua các gate mới đổi catalog từ CLI-only sang browser-selectable.

## Thông tin cần để chọn profile thực dụng

- Hệ điều hành, CPU, RAM, GPU và VRAM của máy chạy harness.
- Muốn dùng OpenCode độc lập hay qua website OMM; server đặt local/VPS/Render.
- Provider/gói đang dùng và dạng lỗi limit (RPM, TPM, quota ngày/tuần hay context).
  Chỉ gửi mã lỗi/tên gói đã che thông tin, **không gửi API key, cookie hay auth file**.

## Credits

Cảm ơn OpenCode contributors (anomalyco/opencode), Oh My Pi contributors /
Mario Zechner / Can Bölük / Stencil Labs và DeepSeek AI. Ba checkout đã đọc có
MIT license; giữ license/copyright khi tái sử dụng code. Tài liệu này liên kết
source thay vì sao chép implementation hoặc chạy automation upstream.
