---
title: Triển khai OMM lên Render
description: Hướng dẫn Blueprint và Docker service có sẵn, cấu hình secret an toàn, phiên coding đầu tiên và xử lý lỗi khởi động.
---

Chạy web control plane OMM và Codex coding runtime đi kèm trên Render. Trình duyệt
kết nối tới máy chủ: thư mục dự án trên Render **không phải thư mục trên máy tính
hay điện thoại của bạn**. Python là backend được hỗ trợ; image có Git và runtime
Codex cho phiên coding trên web, không có bộ công cụ ngôn ngữ tùy chọn hoặc
browser adapter OpenCode.

## Tự động hóa được khuyến nghị cho gói free

Với service free mới, dùng Blueprint gốc cho bản coding: Render tự sinh các OMM
token mạnh riêng biệt, bật xác thực, dùng `/health`, bind `0.0.0.0` và tự deploy
`main`. Không bị chặn setup bởi câu hỏi provider key; cấu hình provider bạn chọn
riêng tư sau khi đăng nhập. Mặc định cho free: `PROVIDER_MAX_CONCURRENCY=1`,
`PROVIDER_MAX_ATTEMPTS=3`, `FCC_OPEN_BROWSER=false`. Giới hạn admission provider
không phải giới hạn toàn cục cho Codex process/session/RAM. Chỉ dùng một coding
session hoạt động mỗi lúc; đây là lựa chọn thận trọng, không phải số đo tăng tốc.

Với **service thủ công/đang có**, chạy chủ động trên máy bạn từ gốc repo:

```sh
node deploy/render/setup.mjs
```

Helper chỉ dùng Node, sinh các token mạnh riêng biệt vào file riêng tư
`.env.render.local`, không in giá trị secret. Import file trong Environment của
đúng service rồi save/redeploy. Không ghi đè file có sẵn, cài công cụ, gọi Render
hay tự thay đổi tài khoản cloud. Đây là thay mới OMM credential: xóa
`OMM_API_TOKEN` có sẵn trước vì file dùng tên tương thích `ANTHROPIC_AUTH_TOKEN`;
cập nhật client sau import. Không đưa file vào chat/source/ảnh; giữ riêng tư hoặc
xóa khi không cần nữa. Service tạo thủ công không tự biến thành Blueprint-managed.
Xem [hướng dẫn helper đầy đủ](https://github.com/MoLik-Labs/OMM/tree/main/deploy/render).

**Gói free vẫn sleep, cold start, ổ đĩa tạm và giới hạn RAM.** Export công việc
quan trọng trước restart/redeploy. Không có ping giữ thức, tài nguyên trả phí tự
tạo, credit provider hay tự cấp quyền Full access. Bản TypeScript riêng vẫn chỉ
là workspace draft, chưa ngang tính năng coding.

## Không có tài khoản/key Anthropic vẫn mở được Admin

**`ANTHROPIC_AUTH_TOKEN` là mật khẩu bạn tự sinh cho client kết nối OMM, không
phải API key do Anthropic cấp.** Không cần tài khoản Anthropic để deploy, đăng
nhập Admin hay nhập key của provider khác.

Với image hiện có trong log:

1. Dùng lệnh Node ở mục sinh token bên dưới để tạo riêng tư hai giá trị ngẫu nhiên
   khác nhau. Không gửi kết quả vào chat, ảnh hay Git.
2. Trong Render Environment, đặt một giá trị vào `OMM_ADMIN_TOKEN`, giá trị còn
   lại vào `ANTHROPIC_AUTH_TOKEN`; đặt `PROXY_AUTH_ENABLED=true`.
3. Save/redeploy. Mở `/admin/code`, đăng nhập username `omm`, password là
   **Admin token**, không phải model/client token.
4. Cấu hình provider bạn chọn trong Admin. Chỉ provider thực sự sử dụng mới có
   thể cần tài khoản/API key riêng. Token OMM không tạo quyền gọi provider hay
   credit miễn phí.

Coding container được cập nhật cũng nhận **`OMM_API_TOKEN` thay cho
`ANTHROPIC_AUTH_TOKEN`**. Alias này áp dụng tại container entrypoint, không phải
mọi native launcher hay bản TypeScript preview. Image cũ vẫn cần tên legacy
trước khi rebuild. Chỉ đặt một tên; nếu có cả hai thì giá trị phải trùng nhau.
Blueprint giữ biến legacy tự sinh để không làm hỏng client đang dùng khi nâng cấp.

Dòng `listening on 0.0.0.0:10000` rồi các request status thành công cho thấy process
đó đã mở cổng. Các dòng shutdown bình thường/port timeout trước đó chưa đủ để
kết luận Render dừng instance cũ vì sao. Kiểm tra deployment events và đặt public
health check là **`/health`**, không phải `/admin/api/status`.

## Chọn cách triển khai

### A. Tạo service mới bằng Blueprint

1. Đăng nhập Render. Dùng [nút Deploy to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FMoLik-Labs%2FOMM), hoặc chọn **New → Blueprint** rồi chọn fork hay dán `https://github.com/MoLik-Labs/OMM`.
2. Xem lại `render.yaml` trước khi xác nhận. Cấu hình chọn Docker, `Dockerfile`
   tại gốc repository, nhánh `main`, một instance và health check công khai `/health`.
   Gói mặc định là bản xem thử miễn phí, dữ liệu tạm thời; không kèm persistent disk.
3. Blueprint yêu cầu sinh độc lập các secret `OMM_ADMIN_TOKEN`,
   `ANTHROPIC_AUTH_TOKEN`, `OMM_READ_TOKEN` và đặt `PROXY_AUTH_ENABLED=true`.
   Kiểm tra riêng tư trong **Environment** của service. Không đưa giá trị secret
   vào chat, issue hay ảnh chụp màn hình.
4. Deploy và chờ service vượt qua `/health`, sau đó làm theo phần
   [đăng nhập và phiên đầu tiên](#đăng-nhập-và-phiên-đầu-tiên).

Blueprint mặc định theo `main`, không tự deploy thay đổi trên nhánh PR chưa merge.
Fork cũng phải chứa phiên bản bạn định chạy. Build hoặc CI thành công không chứng
minh service Render thực tế của bạn đã triển khai thành công.

### B. Service có sẵn hoặc tạo Docker service thủ công

**Build image thành công không tự thêm biến môi trường vào service có sẵn.**
`generateValue: true` trong `render.yaml` là chỉ dẫn cho Blueprint, không phải giá
trị để dán vào secret thủ công. Chỉ cập nhật Dockerfile sẽ không sinh credential
hay tự đồng bộ cấu hình service cũ.

1. Mở đúng service trong Render. Kiểm tra repository/branch đang dùng. Chọn Docker
   với `Dockerfile` tại gốc repository, Docker context `.` và một instance.
2. Mở **Environment**, thêm hoặc cập nhật các biến trong bảng bên dưới. Mỗi token
   phải là một giá trị ngẫu nhiên riêng; không dùng lại API key của nhà cung cấp.
3. Giữ lệnh khởi động mặc định của image. Không đổi thành `fcc-server` để bỏ qua
   bước kiểm tra credential. Health check phải là `/health`; `/admin/api/status`
   yêu cầu xác thực nên không dùng làm liveness probe công khai.
4. Lưu thay đổi rồi deploy/redeploy để process mới nhận môi trường. Nếu dùng
   environment group, phải liên kết group với đúng service. Biến của service khác
   không có tác dụng ở đây.
5. Nếu vẫn bị từ chối khởi động, xem [bảng xử lý lỗi](#xử-lý-lỗi-khởi-động).

## Các biến môi trường

| Biến | Bắt buộc với container này? | Ý nghĩa |
| --- | --- | --- |
| `OMM_ADMIN_TOKEN` | Có | Toàn quyền Admin, gồm thao tác coding. Dùng token ngẫu nhiên và giữ bí mật. |
| `ANTHROPIC_AUTH_TOKEN` | Có | Credential client cho **model API của OMM**, phải khác token Admin. Dù tên có Anthropic, đây **không phải API key Anthropic upstream**. |
| `PROXY_AUTH_ENABLED` | Có | Đặt `true`; không tắt xác thực model proxy. |
| `OMM_READ_TOKEN` | Tùy chọn khi cấu hình thủ công; Blueprint sinh sẵn | Quyền đọc API giới hạn. Nếu có, token phải mạnh và khác hai token còn lại. Không dùng để đăng nhập Admin. |
| `HOST` | Mặc định đã phù hợp | Image lắng nghe trên `0.0.0.0`. Nếu tự đặt, dùng đúng `0.0.0.0`. |
| `PORT` | Render cung cấp | Để Render truyền cổng. Nếu tự cấu hình, phải là số nguyên 1–65535 khớp listener của service. |
| `OPENAI_API_KEY` | Tùy chọn | Credential nhà cung cấp upstream khi phù hợp. Không thay thế hai token OMM bắt buộc. Cấu hình đúng provider trong Admin. |

Mỗi token phải dài **32–256 ký tự**, chỉ gồm `A–Z`, `a–z`, `0–9`, `_`, `-`.
Không có khoảng trắng, dấu ngoặc kép bao quanh, tiền tố `Bearer ` hay xuống dòng.
Mọi token được cung cấp phải khác nhau. Không dùng tên biến, placeholder hay chuỗi
`generateValue: true` làm giá trị secret.

### Build thành công nhưng token sai định dạng

Nếu image build xong nhưng startup báo
`Container credentials must each contain 32-256 URL-safe ASCII characters`,
hãy sửa **Environment của service**, không phải Docker cache. Mật khẩu quá ngắn,
ký tự `#`, `=`, dấu nháy, khoảng trắng hay xuống dòng cuối chuỗi đều không hợp lệ.
Dùng lệnh Node cục bộ bên dưới để sinh token mới riêng cho từng vai trò. Token
đã lộ trong ảnh/chat phải được thay mới; không gửi giá trị thay thế lên đây.

Image mới ghi thêm **tên biến bị lỗi**, không bao giờ ghi giá trị. Image cũ chỉ
báo chung: kiểm tra `OMM_ADMIN_TOKEN`, `OMM_API_TOKEN`/`ANTHROPIC_AUTH_TOKEN`
đang dùng, và `OMM_READ_TOKEN` nếu có. Nếu không dùng `OMM_READ_TOKEN`, xóa hẳn
biến thay vì để rỗng. Đặt `PROXY_AUTH_ENABLED=true`, save rồi redeploy. Xem log
của **deployment mới**, không đọc lại lịch sử deployment thất bại trước đó.

### Sinh token riêng tư

Dùng trình quản lý mật khẩu đáng tin cậy hỗ trợ đúng định dạng, hoặc chạy **một
trong hai lệnh** dưới đây trên máy của bạn, **một lần cho mỗi token**. Mỗi lần chạy
sinh một giá trị URL-safe mới dài 64 ký tự. Không cần cài cả hai ngôn ngữ.

Node.js:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Python:

```sh
python3 -c "import secrets; print(secrets.token_urlsafe(48))"
```

Dán trực tiếp từng kết quả vào ô secret tương ứng trên Render. Đầu ra terminal là
secret thật: không chia sẻ, không đưa vào log công khai hay commit. Nếu bị lộ,
sinh giá trị mới. OMM không tự sinh hoặc in credential triển khai khi khởi động.

## Đăng nhập và phiên đầu tiên

1. Mở `https://YOUR-SERVICE.onrender.com/admin/code` bằng HTTPS. Tại hộp thoại Basic
   authentication của trình duyệt, nhập username **`omm`**, password là
   **`OMM_ADMIN_TOKEN`** riêng của bạn. Không đặt credential trong URL.
2. Cấu hình provider và mô hình khả dụng trong Admin. Đăng nhập được không có nghĩa
   provider key, quyền mô hình, số dư hoặc kết nối đã hợp lệ. Provider secret và
   token truy cập OMM có mục đích khác nhau.
3. Tạo Code session với thư mục máy chủ **`/home/omm/workspace`**. Upload file hoặc
   chuẩn bị repository ở đó; đây là thư mục trên Render, không phải thiết bị của bạn.
4. Chọn model và chế độ quyền, xem lại tác vụ rồi Send một tác vụ nhỏ được phép.
   Kiểm tra kết quả trước khi dùng cho việc quan trọng. Hai session dùng cùng
   thư mục không được cách ly file.

### Kiểm tra ranh giới truy cập

Thay hostname bằng service của bạn. Hai lệnh không xác thực sau cần trả về `200`
cho liveness và `401` cho Admin status được bảo vệ:

```sh
curl -sS -o /dev/null -w '%{http_code}\n' https://YOUR-SERVICE.onrender.com/health
curl -sS -o /dev/null -w '%{http_code}\n' https://YOUR-SERVICE.onrender.com/admin/api/status
```

Trong terminal tương tác, để curl hỏi mật khẩu thay vì nhúng secret vào lệnh:

```sh
curl --user omm -sS -o /dev/null -w '%{http_code}\n' https://YOUR-SERVICE.onrender.com/admin/api/status
```

Nhập `OMM_ADMIN_TOKEN` tại lời nhắc password; service khỏe và cấu hình đúng cần trả
về `200`. Không bật log credential chi tiết hoặc dán token thật vào câu lệnh.
`200` ở `/health` chỉ chứng minh process sống, không chứng minh coding thành công,
dữ liệu bền vững hay sandbox hiệu quả.

## Xử lý lỗi khởi động

| Log hoặc biểu hiện | Ý nghĩa và cách xử lý |
| --- | --- |
| `Set separate OMM_ADMIN_TOKEN and ANTHROPIC_AUTH_TOKEN secrets before starting the coding container` | Ít nhất một token bắt buộc bị thiếu hoặc rỗng. Đặt **cả hai** trên đúng service rồi redeploy. Build thành công không có nghĩa đã có biến môi trường. |
| `Container credentials must each contain 32-256 URL-safe ASCII characters` | Token sai định dạng. Thay giá trị riêng tư; bỏ khoảng trắng, dấu ngoặc và tiền tố. Kiểm tra cả read token nếu có. |
| `Admin, model API and optional read-only credentials must be distinct` | Dùng trùng token. Sinh giá trị riêng, redeploy rồi cập nhật client liên quan. |
| `PROXY_AUTH_ENABLED must be true for the coding container` | Đặt `PROXY_AUTH_ENABLED=true`. Không tắt guard để ép deploy thành công. |
| `The coding container must bind HOST=0.0.0.0` | Bỏ HOST ghi đè sai hoặc đặt `0.0.0.0`; không bind localhost. |
| `PORT must be an integer between 1 and 65535` | Bỏ PORT sai và dùng cổng Render truyền vào. |
| Build thành công nhưng process thoát status 1 | Đọc dòng **đầu tiên** có `OMM container refused startup:`. Restart lặp lại cùng lỗi cấu hình; chỉ rebuild image không sửa secret bị thiếu. |
| Health check trả 401 | Dùng `/health`, không dùng `/admin/api/status`. Giữ nguyên bảo vệ Admin. |
| Đăng nhập Admin trả 401 | Username là `omm`, password là token Admin, không phải model/read/provider key. Nhập lại mật khẩu mới sau khi đổi token; không gửi secret để chẩn đoán. |
| Admin hoạt động nhưng model/coding lỗi | Kiểm tra riêng cấu hình provider, model, quyền truy cập, giới hạn và log runtime. Không đổi danh tính để né giới hạn provider. |

Container chủ động fail-closed. Không bỏ qua entrypoint, công khai service không
xác thực, tắt kiểm tra TLS hay đăng file `.env` để chữa lỗi. Cài đặt native/source
có mặc định legacy khác; đó không phải đường tắt an toàn cho coding service công khai.

## Dữ liệu, quyền và cập nhật

Blueprint miễn phí là **bản xem thử với dữ liệu tạm thời**. File dự án, lịch sử
native session và cấu hình provider/Admin đã lưu có thể mất khi instance bị thay,
restart hoặc redeploy. Workspace ở `/home/omm/workspace`, cấu hình ở
`/home/omm/.fcc`. Render quản lý environment secret riêng với filesystem đó.
Export/download công việc quan trọng trước khi thay instance.

Service miễn phí có thể ngủ; coding có thể vượt bộ nhớ. Để dùng lâu dài, chủ động
chọn gói trả phí phù hợp, cấu hình lưu trữ bền vững, backup và quyền sở hữu cho
container UID **10001**. Repository không tự tạo tài nguyên tính phí. Hãy thử tính
bền vững bằng file vô hại và cấu hình đã lưu trước khi tin cậy.

Admin token cấp quyền thực thi code cho người vận hành được tin cậy; đây không
phải sandbox đa người dùng. Giới hạn kernel của host có thể ảnh hưởng native
sandbox. Xem kỹ quyền, không chọn Full access chỉ để dập lỗi. Giữ một instance trừ
khi kiến trúc storage/session đã được thay đổi và kiểm chứng.

Xem [runbook Render/Docker trong repository](https://github.com/MoLik-Labs/OMM/blob/main/deploy/README.md)
để biết chi tiết image, điều kiện nâng cấp và probe triển khai GET-only có giới
hạn. CI build/boot image không chứng minh service Render, provider key hay tác vụ
coding thực tế của bạn thành công.
