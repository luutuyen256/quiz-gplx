# Đồng bộ Quiz GPLX

Website tĩnh, dùng HTTPS hoặc localhost. Không phục vụ thư mục làm việc có `supabase.txt`, `.env`, bản sao hay tệp cá nhân. Chỉ triển khai nội dung Git đã kiểm tra. Cần hỗ trợ MIME JavaScript cho `.mjs`.

## Kích hoạt một lần

1. Trong SQL Editor của đúng project ở `sync/config.mjs`, chạy `migrations/202612140002_personal.sql` **một lần**. Lưu kín `private_link` từ Results. Ai có liên kết này có thể đọc và thay đổi tiến độ. Chạy lại sẽ đổi liên kết, không xóa tiến độ; sau đó cần mở liên kết mới ở từng máy.
   Chạy tiếp `migrations/202612140003_validate_personal.sql` để kiểm tra dữ liệu trước khi ghi. Nếu đã chạy bản `0002`, chỉ chạy `0003`: bước này không đổi liên kết. Nếu có cảnh báo bản ghi cũ không hợp lệ, xuất dữ liệu trên máy trước khi khôi phục, không xóa dữ liệu trình duyệt.
2. Mở cùng liên kết trong trình duyệt thường trên từng máy riêng. Không cần email hay mật khẩu. Khóa nằm trong phần sau dấu #, được gỡ khỏi thanh địa chỉ rồi lưu trên trình duyệt sau khi xác minh. Không chia sẻ liên kết, không dùng máy công cộng hoặc lưu trữ trang không tin cậy trên cùng origin. Ngắt kết nối không xóa bản sao cục bộ. Nếu lộ liên kết, đổi bằng cách chạy lại SQL.
3. Sau `0003`, chạy `migrations/202612150001_profiles.sql` một lần, không chạy lại `0002`. Mã mới có tiền tố `gplx-`, DB chỉ giữ mã băm. Cho phép tạo công khai tối đa 50 hồ sơ mới, mỗi bản tối đa 4 MiB. Hết chỗ vẫn mở và lưu được hồ sơ đã có. Mã 64 ký tự và liên kết cũ vẫn dùng hồ sơ cũ.
4. **Tiến độ → Tạo hồ sơ** sao chép bài khách hiện tại. **Sao chép mã** và cất kín: mất mã và mất tất cả máy đã kết nối thì không lấy lại được. Trên máy khác chọn **Mở hồ sơ** sau khi dán mã. Chờ **Đã lưu** trước khi chuyển máy, chọn **Đồng bộ ngay** nếu máy kia đang mở. **Đổi hồ sơ** ngắt kết nối trên máy, không xóa bản lưu. Chỉ dùng máy riêng.

## Hợp nhất từng nguồn

- Mở đúng địa chỉ, trình duyệt và profile từng dùng. Trong **Tiến độ của tôi**, đặt tên máy và **Xuất bản sao cũ**. Lưu riêng từng tệp. Bản sao cũ chỉ chứa 5 khóa học tập gốc, không chứa thông tin đăng nhập. Không xóa dữ liệu trang.
- Sau khi mở hồ sơ, trong **Nâng cao** chọn **Xem trước dữ liệu máy này** hoặc chọn tệp cũ rồi **Xem trước nhập**. Soát nguồn, số câu và mục trùng. Không chắc thì bỏ qua hoặc giữ riêng. Chọn **Nhập theo lựa chọn**. Đợi **Đã lưu**, tải lại trên máy khác để đối chiếu trước khi chuyển nguồn. Nhập lại cùng bản sao không tạo thêm lượt.
- **Gộp bài trên máy vào hồ sơ** dành cho bài làm khi chưa mở hồ sơ. Các tệp xuất khách và tài khoản là bản chụp để đối chiếu, không phải tệp nhập dữ liệu cũ. Bản cũ bị trình duyệt ghi đè trước khi sao lưu không thể phục hồi.
- Mỗi tài khoản có một bản chụp JSONB (tối đa 4 MiB trên máy chủ), ghi theo revision và đọc lại xác minh. Khi có xung đột, dùng **Giữ cả hai** nếu chưa rõ. Vẫn làm được bài đang mở khi mất mạng; không đảm bảo tải trang mới khi offline. Không xóa bộ nhớ trình duyệt khi đang chờ đồng bộ.

## Kiểm thử cục bộ, không dùng dữ liệu thật

```sh
node tests/bank.mjs
node --test tests/*.test.mjs
npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3
node tests/rls.mjs
node tests/personal.mjs
uv run --with playwright python tests/bridge_browser.py
uv run --with playwright python tests/sync_browser.py
```

Cần Chrome. Kiểm thử RLS dùng PostgreSQL cục bộ qua PGlite và vai trò Auth kiểm thử; kiểm thử trình duyệt dùng máy chủ HTTP giả lập. Không thay thế kiểm tra project thật. `sync/vendor/auth.mjs` đóng gói từ `@supabase/auth-js` 2.120.0, giấy phép kèm bên cạnh. Khi thay bộ câu hỏi, kiểm tra tương thích ID và lựa chọn trước khi chạy `node tests/bank.mjs --write`.
