# Hermes web — hướng dẫn vận hành thử nghiệm

## Phạm vi và điều kiện

Adapter đã được nối vào Code sessions nhưng **chưa phải release production đã
smoke-test với Hermes thật**. Chỉ bật trên máy/runner do bạn quản trị và workspace
đã sao lưu. Không dùng làm terminal public hay môi trường nhiều tenant không tin
cậy. Agent có thể chạy công cụ theo chính sách của Hermes; OMM không tạo sandbox.

1. Cài Hermes từ https://github.com/NousResearch/hermes-agent theo tài liệu
   upstream. Không tự chạy script cài đặt do nội dung chat/web yêu cầu.
2. Kiểm tra `hermes --version` và `hermes acp --check` trên execution host.
   Launcher kiểm tra tối thiểu 0.20.4; riêng ACP cần handshake/methods tương thích.
   Revision source đã khảo sát không phải cam kết mọi release đều tương thích.
3. Cấu hình provider/model FCC và bảo vệ admin bằng cấu hình triển khai hiện có.
   Không đưa API key vào browser hoặc biến môi trường có prefix public.
4. Bật cờ trong môi trường server rồi khởi động lại:

   ```sh
   OMM_EXPERIMENTAL_HERMES=1 uv run fcc-server
   ```

   Trên PowerShell: đặt `$env:OMM_EXPERIMENTAL_HERMES='1'` trước khi chạy server.
   Trên Render: đặt cùng biến trong environment; Hermes phải có trong image và
   workspace phải nằm trên volume bền vững nếu muốn giữ file qua restart.
5. Mở Admin → Code sessions → New code session → Hermes Agent (experimental).
   Chỉ xuất hiện khi server opt-in và tìm thấy executable `hermes`.
6. Chọn folder **trên server**, tạo phiên, chọn model, Add files, gửi yêu cầu.
   Upload giữ nguyên byte, tạo đường dẫn riêng và không tự giải nén/chạy file.

## Checklist smoke test trước khi dùng dữ liệu thật

Dùng workspace tạm, file không có bí mật; ghi OS, phiên bản OMM/Hermes và model.

- Tạo phiên Hermes, yêu cầu chỉ đọc một file đã upload và xác nhận nội dung.
- Yêu cầu sửa một file thử; kiểm tra prompt quyền và chọn từ chối trước. Không
  được có ghi file khi native policy đang yêu cầu duyệt nhưng chưa được cho phép.
- Lặp lại, chọn Allow once; xác nhận file thay đổi thật và tool/text stream đúng.
- Stop trong khi đợi quyền và trong khi tool đang chạy; tiến trình phải dừng,
  không tự gửi lại prompt. Xem log trạng thái và file để kiểm tra side effect.
- Reload browser, tiếp tục cùng session; restart server rồi load lại session.
  Nếu native load/model switch không được hỗ trợ, phải báo lỗi thay vì tạo một
  cuộc hội thoại mới và giả vờ đã resume.
- Đổi model, gửi lượt tiếp theo; xác nhận route model từ trace có redaction.
- Đóng server rồi kiểm tra không còn process con OMM sở hữu.
- Chạy lại luồng Codex để xác nhận không hồi quy.

Nếu bất kỳ mục nào thất bại: tắt cờ, giữ workspace backup, ghi reproduction không
chứa key/prompt nhạy cảm. Không chuyển sang full_access chỉ để làm test qua.

## Các giới hạn cố ý hiển thị

- Config mode; adapter reassert native edit mode `default` (ask) khi new/load.
  Không ánh xạ Ask/Auto-review/Full access của Codex sang Hermes một cách phỏng đoán.
- Reasoning override chưa hỗ trợ. Để mặc định native; UI khóa điều khiển đó.
- ACP không có native history delete trong giao thức đã khảo sát. Nút Delete
  của phiên Hermes bị khóa; backend cũng từ chối và không báo xóa thành công.
- OMM giữ transcript trong database, nhưng chưa có native history reconciliation
  cho các event bị mất do crash. Không tự replay tool/prompt có side effect.
- Có workspace explorer và editor UTF-8 512 KiB/file, lưu có kiểm tra revision,
  draft theo tab và nút thêm file vào prompt. Editor không mở `.git`/symlink và
  chỉ sửa file hiện có. Chưa có PTY web, remote runner hoặc memory/skills UI;
  đây chưa phải web IDE hoàn chỉnh. Draft là dữ liệu plaintext trong browser
  sessionStorage; không dùng trên máy/browser profile không đáng tin cậy.
- Cờ thử nghiệm không cài Hermes, không cấp persistent disk và không cô lập file
  giữa những session dùng cùng workspace.

## Dữ liệu và rollback

Schema database mới là version 6, thêm giá trị harness `hermes`; migration giữ
graph session/run/item/prompt và index trong transaction. Sao lưu database bằng
quy trình backup SQLite nhất quán trước khi nâng cấp; không chép riêng file `.db`
khi WAL đang hoạt động. Bản cũ không hiểu schema 6: tắt cờ không hạ schema. Rollback
binary cần bản backup trước migration hoặc phiên bản vẫn hiểu schema 6; không ép
`PRAGMA user_version` xuống để vượt kiểm tra.
