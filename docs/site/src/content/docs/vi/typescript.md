---
title: Bản xem thử workspace TypeScript
description: Control plane đầu tiên không cần Python, thiết kế mới, khả năng đã có và ranh giới chuyển đổi.
---

OMM đang bổ sung **control plane TypeScript/Node.js** với thiết kế workspace
Resonance dùng chung. Backend chạy trực tiếp bằng Node, không proxy hoặc khởi
động Python. Đây là bước chuyển đổi tùy chọn, **chưa ngang tính năng bản hiện có**.

## Đã hoạt động

- Task workspace, thư viện workflow và màn hình runtime/giới hạn responsive.
- Giao diện sáng/tối, điều khiển bàn phím và export draft cục bộ.
- API Node tạo, cập nhật và xóa draft có xác thực, kiểm tra revision.
- Thay file nguyên tử riêng tư, báo xung đột rõ ràng, giới hạn request/storage.
  Save chậm không xóa phần vừa gõ; read cũ không ghi đè nội dung mới.
- Mười workflow hướng dẫn, có bài kiểm tra đồng bộ với registry hiện có.
  Chọn recipe không cấp quyền thực thi.

## Chạy cục bộ

Cần Node.js **22.23.4** trở lên. Bản preview này không cần cài Python.
Từ gốc repository:

```sh
cd ohmymolik/control-plane
npm ci --ignore-scripts
npm test
```

Để mở **bản xem thiết kế công khai chỉ đọc**, chủ động chạy:

```sh
OMM_DESIGN_PREVIEW=1 npm start
```

Mở cổng 8094. Chế độ này không mở kho draft trên đĩa; UI và server đều từ chối
lưu/xóa. Không nhập secret. Có thể soạn nội dung, thêm checklist và export cục bộ,
không gọi provider.

Muốn lưu draft có xác thực, đặt riêng tư `OMM_ADMIN_TOKEN` mới dài 32–256 ký tự
URL-safe, không bật `OMM_DESIGN_PREVIEW=1`, rồi chạy `npm start`. Basic login dùng
username `omm`, password là token đó. Đặt `HOST=127.0.0.1` nếu chỉ dùng cục bộ;
mặc định `0.0.0.0` phù hợp reverse proxy. Service dùng HTTP: nếu công khai phải có
HTTPS reverse proxy đáng tin cậy. Không đặt token trong URL, source hay log chia
sẻ. [Hướng dẫn sinh token bằng Node](../render/#sinh-token-riêng-tư) chạy trên máy
của bạn; không dùng chung credential giữa các edition.

Draft nằm trong `OMM_DATA_DIR`, mặc định `.omm-control-plane` theo thư mục làm
việc hiện tại. Bảo vệ và backup thư mục này. Đây là storage một process, chưa mã
hóa, không phải distributed database hay sandbox đa người dùng. Giới hạn: 32
draft, 80 ký tự tiêu đề, 16.000 ký tự tác vụ, body request 96 KiB và store file
4 MiB. Export nội dung cục bộ trước khi tự hòa giải xung đột revision.

## Backup và khôi phục draft đã lưu

Trong bản TypeScript, mở **Runtime & limits → Backups & recovery**.

1. Save phần đang sửa trước hoặc export text trong editor. Backup server chỉ
   chứa **draft đã lưu**, không chứa nội dung chưa save.
2. Chọn **Download draft backup**, giữ JSON riêng tư. Đây là tác vụ dạng văn bản
   thuần, có thể chứa thông tin nhạy cảm bạn từng nhập.
3. Trong **workspace TypeScript có xác thực và danh sách server rỗng**, chọn JSON
   portable. Trình duyệt kiểm tra và hiển thị tiêu đề cục bộ, chưa upload. Xem lại,
   tích đồng ý rõ ràng rồi chọn **Restore draft copies**.
4. Server kiểm tra lại toàn bộ rồi commit một batch nguyên tử. Không thay thế
   danh sách có sẵn: nếu tab khác save xen vào, trả 409, không ghi đè. Nên dùng
   store riêng mới; đừng xóa công việc chỉ để vượt điều kiện. Export trước khi
   chủ động xóa bất kỳ draft nào.
5. Bản khôi phục có ID mới/revision 1. Nội dung editor hiện tại được giữ nguyên
   thành draft cục bộ chưa lưu; chỉ mở bản khôi phục khi bạn tự chọn.

Định dạng portable v1 cho phép 1–32 draft, theo giới hạn field hiện có. Body
restore tối đa 4 MiB, chỉ nhận một restore mỗi lúc; ghi draft thông thường vẫn
96 KiB. UTF-8/JSON lỗi, version không hỗ trợ, workflow/field lạ hoặc bất kỳ entry
không hợp lệ nào làm từ chối toàn bộ import. Nếu response bị ngắt, refresh danh
sách trước khi thử lại: import đã được nhận không thể lặp vào danh sách có dữ
liệu. Không tự retry hoặc upload định kỳ.

Đây **không phải** backup project file, provider, credential, agent session cũ
hay bản coding Render gốc. Không import `drafts.json` hoặc `.env.render.local`.
OMM không mã hóa/ký backup. Public preview không được restore hoặc lộ draft đã
lưu. Store hỏng vẫn fail closed; khôi phục backup portable hợp lệ vào data dir
riêng mới, giữ file bị từ chối nguyên trạng offline. Export trước redeploy: ổ
đĩa Render free vẫn tạm thời, không thể tái tạo phần việc chưa từng backup.

## Chưa chuyển đổi

**Coding session, cấu hình provider/credential, chạy agent thật, streaming,
approval prompt, cancellation, sửa workspace và upload** vẫn ở edition hiện có.
Python runtime coding vẫn được hỗ trợ đến khi có bản thay thế vượt qua kiểm tra
hợp đồng. Draft tác vụ đã lưu không phải agent session. Preview không nhận
provider secret và không gọi mô hình.

Render Blueprint/image coding gốc không đổi. Có Blueprint Node tùy chọn tại
`ohmymolik/control-plane/deploy/render.yaml`: trong Render chọn **New → Blueprint
→ Advanced → Blueprint Path**, nhập đường dẫn đó trong fork. Không cần Docker
hay Python. Free plan có **draft storage tạm thời**: export trước restart/redeploy.
Mặc định bật xác thực, deploy thủ công. Cấu hình này chưa được kiểm tra bằng
deployment trên tài khoản Render thật; đọc hướng dẫn vận hành trong source. Không thay deployment coding đang
hoạt động bằng preview chỉ có draft rồi kỳ vọng ngang tính năng. Không tự cài
công cụ, deploy cloud, tạo tài nguyên tính phí hoặc chuyển dữ liệu production.
Đổi ngôn ngữ không tự chứng minh hiệu năng nhanh hơn.

Xem [hướng dẫn vận hành và các cổng chuyển đổi trong source](https://github.com/MoLik-Labs/OMM/tree/main/ohmymolik/control-plane)
để biết API, ranh giới xác thực và test. Các màn hình tiếp theo cần dùng chung
shell và đồng bộ với hợp đồng API cùng tài liệu.
