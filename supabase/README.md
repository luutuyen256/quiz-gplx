# Đồng bộ Quiz GPLX

Website tĩnh, dùng HTTPS hoặc localhost. Không phục vụ thư mục làm việc có `supabase.txt`, `.env`, bản sao hay tệp cá nhân. Chỉ triển khai nội dung Git đã kiểm tra. Cần hỗ trợ MIME JavaScript cho `.mjs`.

## Kích hoạt một lần

1. Đối chiếu project với URL ở `sync/config.mjs`. Frontend chỉ dùng publishable key. Trong SQL Editor của đúng project, chạy `migrations/202612140001_quiz_sync.sql` một lần nếu bảng và RPC chưa có. Không xóa hoặc thay bảng cũ nếu gặp lỗi trùng tên.
2. Kiểm tra `select relrowsecurity from pg_class where oid='public.gplx_progress_v1'::regclass;` trả về true, `select to_regprocedure('public.gplx_save_v1(bigint,jsonb)');` không null. Không mở quyền anon. Dùng tài khoản Auth hiện có; không đăng ký tự động. OTP cần mẫu thư có mã, nếu không dùng đăng nhập mật khẩu.
3. Thử bằng tài khoản kiểm thử: đăng nhập ở hai trình duyệt độc lập, làm vài câu ở A, chờ **Đã đồng bộ**, chọn **Đồng bộ ngay** và **Tiếp tục** ở B. Đối chiếu thứ tự, đáp án, vị trí rồi nộp ở B và kiểm tra lịch sử ở A. Kiểm tra bằng tài khoản thứ hai không thấy bài. Không dùng dữ liệu thật trước khi xác minh.

## Hợp nhất từng nguồn

- Mở đúng địa chỉ, trình duyệt và profile từng dùng. Trong **Tiến độ của tôi**, đặt tên máy và **Xuất bản sao cũ**. Lưu riêng từng tệp. Bản sao cũ chỉ chứa 5 khóa học tập gốc, không chứa thông tin đăng nhập. Không xóa dữ liệu trang.
- Đăng nhập cùng tài khoản, chọn **Xem trước dữ liệu máy này** hoặc chọn tệp cũ rồi **Xem trước nhập**. Soát nguồn, số câu và mục trùng. Không chắc thì bỏ qua hoặc giữ riêng. Chọn **Nhập theo lựa chọn**. Đợi **Đã đồng bộ**, tải lại trên máy khác để đối chiếu trước khi chuyển nguồn. Nhập lại cùng bản sao không tạo thêm lượt.
- **Nhập dữ liệu khách** riêng cho các lượt mới làm khi chưa đăng nhập trên thiết bị này. Các tệp xuất khách và tài khoản là bản chụp để đối chiếu, không phải tệp nhập dữ liệu cũ. Bản cũ bị trình duyệt ghi đè trước khi sao lưu không thể phục hồi.
- Mỗi tài khoản có một bản chụp JSONB (tối đa 4 MiB trên máy chủ), ghi theo revision và đọc lại xác minh. Khi có xung đột, dùng **Giữ cả hai** nếu chưa rõ. Vẫn làm được bài đang mở khi mất mạng; không đảm bảo tải trang mới khi offline. Không xóa bộ nhớ trình duyệt khi đang chờ đồng bộ.

## Kiểm thử cục bộ, không dùng dữ liệu thật

```sh
node tests/bank.mjs
node --test tests/*.test.mjs
npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3
node tests/rls.mjs
uv run --with playwright python tests/bridge_browser.py
uv run --with playwright python tests/sync_browser.py
```

Cần Chrome. Kiểm thử RLS dùng PostgreSQL cục bộ qua PGlite và vai trò Auth kiểm thử; kiểm thử trình duyệt dùng máy chủ HTTP giả lập. Không thay thế kiểm tra project thật. `sync/vendor/auth.mjs` đóng gói từ `@supabase/auth-js` 2.120.0, giấy phép kèm bên cạnh. Khi thay bộ câu hỏi, kiểm tra tương thích ID và lựa chọn trước khi chạy `node tests/bank.mjs --write`.
