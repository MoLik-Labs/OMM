# Local AI tùy chọn: llama.cpp và model Hugging Face

**Không phải default của OMM.** Cloud/OpenCode/Freebuff vẫn là hướng chính.
Đây là hướng dẫn setup tham khảo, chưa có wizard cài tự động và chưa chạy inference
trong sandbox. Không tự tải model hoặc tự bật fallback local.

## Nguồn chính thức đã đối chiếu

- llama.cpp: https://github.com/ggml-org/llama.cpp tại
  `e58e016242d9ce64ccd35574422a1fb07a62697e`.
  Đọc `docs/build.md` và `tools/server/README.md`: CMake, các backend,
  `llama-server`, API compatible, model/context/device options.
- huggingface_hub: https://github.com/huggingface/huggingface_hub tại
  `0966dc7101d136e7a0fce36a8b18c538c5e4785a`.
  Đọc `docs/source/en/guides/download.md`: `hf_hub_download`, cache và full commit
  revision. Không chỉnh sửa file trực tiếp trong shared HF cache.

**Giới hạn xác minh:** sandbox chỉ cho outbound tới một số host và không có
`huggingface.co` trong allowlist. Đã đọc tài liệu HF chính thức qua GitHub, nhưng
chưa truy vấn catalog/model card/file metadata trực tiếp trên HF. Không tuyên bố
model nào đang có sẵn, tốt nhất, hay phù hợp hardware khi chưa kiểm tra thực tế.

## Checklist cho màn hình model setup tương lai

Người dùng chủ động chọn repo → hệ thống đọc metadata → preview → xác nhận tải:

1. Repo ID, full commit SHA, publisher, model card và license/gating.
2. Danh sách GGUF thực tế, kích thước, quantization, shard set, checksum nếu có.
   Không chọn mọi file trong snapshot hoặc tải mọi quantization.
3. Kiến trúc có được bản llama.cpp đã pin hỗ trợ không; chat template, tokenizer,
   tool calling và multimodal projector phù hợp. GGUF không tự bảo đảm tool use.
4. Ước lượng disk/RAM/VRAM và KV cache; gắn nhãn estimate, không lấy file size làm
   tổng RAM cần thiết. Không đặt context bằng max model chỉ vì card quảng cáo.
5. Hiển thị dung lượng + đường dẫn trước tải; có progress, cancel/resume và báo lỗi.
6. HF token nếu model gated phải là token tối thiểu quyền, nhập qua secret store/
   official login; không đặt vào CLI args, URL, log, Git hoặc chat.
7. Không `trust_remote_code`, không thực thi script của model repo; ưu tiên tải
   artifact GGUF cụ thể. Runtime native vẫn cần cập nhật bảo mật, GGUF không phải sandbox.
8. Tải toàn bộ shard cần thiết cùng revision. Chỉ bật model sau kiểm tra metadata,
   smoke text/tool calling và health check thành công.

Các mục trên là acceptance criteria, **chưa phải tính năng UI đã triển khai**.

## Setup thủ công tham khảo

Dành cho máy do người dùng quản lý; không chạy trong trình duyệt. Các placeholder
`REPO_ID`, `GGUF_FILENAME`, `FULL_MODEL_COMMIT_SHA` phải được thay bằng metadata
đã kiểm tra, không phải tên model mà tài liệu này chứng thực.

### A. Build runtime đã pin

Yêu cầu Git, CMake và C/C++ toolchain. Windows cần compiler/generator thích hợp;
đường dẫn binary của multi-config generator có thể có thêm thư mục `Release`.

```sh
git clone https://github.com/ggml-org/llama.cpp.git
cd llama.cpp
git checkout --detach e58e016242d9ce64ccd35574422a1fb07a62697e
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --target llama-server -j 2
```

Đây là baseline build, không cam kết GPU acceleration. CUDA/Vulkan/Metal và các
backend khác cần chọn theo OS/GPU/toolchain từ `docs/build.md`; không tự thêm tất
cả cờ GPU. Chưa chạy build này trong sandbox.

### B. Tải đúng một artifact bằng client HF chính thức

Cài `huggingface_hub` trong môi trường Python riêng theo chính sách dependency của
máy. Sau khi kiểm tra model card/license/revision và chọn đúng file:

```python
from huggingface_hub import hf_hub_download

path = hf_hub_download(
    repo_id="REPO_ID",
    filename="GGUF_FILENAME",
    revision="FULL_MODEL_COMMIT_SHA",
    local_dir="models/selected-model",
)
print(path)
```

Đoạn này là template chưa thực thi. Model split cần đủ các shard phù hợp; đừng
chỉ tải một shard rồi báo model lỗi. Không xóa cache/auth để xử lý quota HF;
đọc lỗi, chờ reset hoặc dùng quyền truy cập được cấp.

### C. Chạy server chỉ trên loopback

Ví dụ POSIX, thay đường dẫn model bằng artifact đã xác minh:

```sh
./build/bin/llama-server \
  --model /absolute/path/to/model.gguf \
  --host 127.0.0.1 --port 8081 \
  --ctx-size 4096 --parallel 1
```

Loopback ở đây là **máy chạy harness**, không phải localhost của người dùng mở
website Render. Không expose raw llama-server ra Internet. Nếu dùng remote GPU,
cần mạng riêng hoặc TLS/auth/reverse proxy phù hợp và xác nhận gửi dữ liệu.
Kiểm tra executable `--help` của bản đang cài trước khi áp dụng flags.

Kết nối OpenCode tới endpoint compatible `/v1` chỉ sau khi xác minh schema config
của đúng phiên bản, health và model inventory. Không ghi đè cấu hình cloud mặc định;
tạo profile local riêng, không tự chọn nó khi cloud lỗi. Profile Ollama tham khảo
trong thư mục này **không phải** cấu hình llama.cpp.

## Những gì chưa được kiểm chứng

Chưa build runtime, tải model, đo RAM/VRAM/tokens-per-second, test tool calls,
thiết lập Windows/macOS GPU hay tích hợp wizard OMM. Không gọi phần tài liệu này là
“one-click setup hoàn tất”. Credits: ggml-org/llama.cpp và Hugging Face Hub team.
