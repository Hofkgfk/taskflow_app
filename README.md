# TaskFlow

TaskFlow là ứng dụng desktop Windows để ghi việc cần làm, sắp xếp theo lịch, phân loại bằng tag và theo dõi tiến độ. Giao diện hiện có tiếng Việt; task và tag được lưu trên máy đang chạy ứng dụng, không đồng bộ lên đám mây.

## Bắt đầu sử dụng

Trong màn hình **Task hiện có**, nhập nội dung vào ô **Thêm công việc** rồi nhấn **Enter** hoặc **Thêm**. Task có thể chỉ gồm tiêu đề, hoặc thêm ngày, giờ, tag và từ khóa `DL`/`deadline`.

TaskFlow nhận biết một số cách ghi ngày giờ tiếng Việt. Ví dụ:

| Nhập | Kết quả |
| --- | --- |
| `Nộp báo cáo deadline tối nay 20h` | Tạo task cho tối nay lúc 20:00 và đánh dấu cần chú ý |
| `Gửi hồ sơ ngày mai 9:30` | Tạo task cho ngày mai lúc 09:30 |
| `Dọn nhà 14/12 - 18/12` | Tạo task trong khoảng ngày 14–18/12 |
| `Lịch học thứ 2 và thứ 4` | Tạo task vào các ngày thứ Hai và thứ Tư sắp tới |

Bạn cũng có thể dùng các nút lịch, giờ và tag cạnh ô nhập để chọn thủ công. Xem phần xem trước dưới ô nhập để kiểm tra ngày, giờ, tag và nội dung trước khi thêm. Nếu ngày chưa đúng, chọn lại bằng lịch.

### Công việc lặp lại

Khi tạo task nhanh, hãy ghi rõ tần suất và cách kết thúc chuỗi. Ví dụ:

```text
Uống thuốc mỗi ngày, lặp 5 lần
Họp nhóm mỗi tuần vào thứ 2 và thứ 4, lặp 4 lần
Tập thể dục mỗi lần cách nhau 3 ngày, lặp 4 lần
Ôn bài lặp T2 đến 30/12/2026
```

Task lặp cũng có thể được cấu hình trong biểu mẫu chi tiết: chọn **Lặp lại công việc**, đặt tần suất ngày/tuần/tháng, ngày trong tuần (nếu cần), rồi chọn số lần hoặc ngày kết thúc. Khi sửa một task trong chuỗi, chọn áp dụng cho task hiện tại, toàn bộ chuỗi hoặc task hiện tại và các task sau.

## Quản lý task

- **Hoàn thành:** nhấn ô đánh dấu bên trái task. Với task lặp, hoàn thành một lần có thể tạo lần tiếp theo trong chuỗi.
- **Chỉnh sửa:** nhấn vào tiêu đề task để sửa nội dung, ngày, giờ, tag, trạng thái hoàn thành hoặc thiết lập lặp.
- **Xóa:** dùng nút xóa trên task hoặc trong biểu mẫu chỉnh sửa. Có thể chọn **Hoàn tác** trong thông báo ngay sau khi xóa để khôi phục.
- **Tìm và lọc:** tìm theo tên task; lọc thêm theo tag hoặc ngày. Các bộ lọc nhanh gồm **Tất cả**, **Cần chú ý**, **Hôm nay**, **Chưa xong** và **Đã xong**. Dùng **Xóa lọc** để bỏ từ khóa và bộ lọc tag/ngày.
- **Sắp xếp:** theo trạng thái, mức cần chú ý, hạn chót, thời điểm tạo hoặc bảng chữ cái.
- **Thao tác nhiều task:** nhấn **Chọn**, chọn các task trong danh sách, rồi dùng **Tick tất cả** hoặc **Xóa tất cả**. Xóa nhiều task cũng có thể hoàn tác từ thông báo.

## Lịch trình

Mở tab **Lịch trình** để xem task theo **Tuần** hoặc **Tháng**. Dùng nút trước/sau, **Hôm nay** hoặc bộ chọn ngày để di chuyển trong lịch. Nhấn vào task để chỉnh sửa; nhấn một ô lịch còn trống để tạo task tại ngày/giờ đó.

## Tag

Mở **Quản lý Tag** để tạo tag, chọn màu và thêm các từ khóa, phân tách bằng dấu phẩy (ví dụ `báo cáo, nộp bài, slide`). Khi nhập task nhanh, tên tag hoặc một từ khóa khớp với nội dung sẽ tự gán tag đó; bạn cũng có thể chọn tag thủ công. Nhấn một tag để xem các task thuộc tag, hoặc dùng chức năng chỉnh sửa/xóa trên tag. Xóa tag cũng gỡ tag đó khỏi các task đang dùng.

## Cài đặt

Nhấn biểu tượng bánh răng ở góc trên để mở cài đặt:

- Bật/tắt âm thanh khi tạo, hoàn thành hoặc xóa task.
- Trên bản Windows đã cài đặt, bật/tắt tự mở TaskFlow khi đăng nhập Windows. Tùy chọn này mặc định tắt.
- Dùng nút hình trăng ở đầu màn hình để chuyển giao diện sáng/tối.

## Cài đặt và chạy từ mã nguồn

Cần cài Node.js và npm. Mở terminal tại thư mục dự án rồi chạy:

```powershell
npm install
npm start
```

Chạy kiểm thử:

```powershell
npm test
```

## Đóng gói hoặc cập nhật ứng dụng Windows

Tạo bộ cài và giữ kết quả trong thư mục `package-win`:

```powershell
npm run dist
```

Bộ cài tạo shortcut trên Desktop và trong Start Menu, đồng thời cho phép chọn thư mục cài đặt.

Để tạo bộ cài cập nhật trong thư mục tạm và mở bộ cài đó:

```powershell
npm run update
```

Đóng TaskFlow trước khi cập nhật và chọn cùng thư mục cài đặt hiện tại để tiếp tục dùng dữ liệu task/tag đã lưu.
