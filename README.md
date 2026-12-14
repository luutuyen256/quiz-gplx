# GPLX – ôn thi lý thuyết (web tĩnh)

Bản dựng sẵn, chỉ gồm tài nguyên tĩnh (không có mã nguồn công cụ):

- `index.html` – menu
- `quiz.html` – quiz 600 câu · `quiz-visual.html` – quiz các câu cần xem hình (không có audio)
- `standard.html` – cẩm nang độ tuổi & tốc độ (audio trong `audio/standard/`)
- `audio/` – trình nghe audio (mp3 trong `audio/mp3/`)

Chạy thử local: `python -m http.server 8080` rồi mở http://localhost:8080/

Triển khai: GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

Các file ở đây được sinh bởi `tools/publish_site.py` của repo nguồn; không sửa tay.

## Điểm luyện tập và lưu bài

Mỗi đáp án được lưu theo mã lượt làm và mã câu trong IndexedDB. Với hồ sơ đã kết nối, mỗi thay đổi đáp án hoặc nộp bài khởi động đồng bộ Supabase ngay. Chỉ coi là lưu từ xa khi hiện **Đã đồng bộ**. Nếu chỉ lưu trên máy, mở liên kết riêng và nhập bài khách ở Tiến độ theo [hướng dẫn](supabase/README.md). Không xóa dữ liệu máy khi chưa đồng bộ.

Điểm tính lại từ các đáp án đã lưu, không cộng lần nữa khi tải lại hoặc đồng bộ. Mỗi bài mới bắt đầu từ lần 1; làm lại theo bài cha chỉ đếm các lần đã chọn đáp án cho chính câu đó. Đúng lần 1/2/3/4 trở đi cộng 400/200/100/50 điểm; sai cộng 1, bỏ trống 0. Đề tự sinh lọc theo phạm vi trước, chọn từ điểm tích lũy thấp đến cao và xáo ngẫu nhiên trong từng mức. Đề tự chọn giữ nguyên thứ tự.
