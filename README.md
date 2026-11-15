# Sổ Tiêu

Ứng dụng thu chi cá nhân tiếng Việt, tham khảo giao diện và các luồng của CapMoney. Thiết kế ưu tiên màn hình iPhone 11. Có thể thêm vào màn hình chính từ Safari.

## Mở trên iPhone

1. Mở đường dẫn bản phát hành trong Safari. Nếu được hỏi, đăng nhập bằng tài khoản ChatGPT sở hữu bản phát hành.
2. Chạm nút **Chia sẻ** rồi chọn **Thêm vào MH chính**. Nếu có **Mở dưới dạng ứng dụng web**, bật mục đó và chạm **Thêm**.
3. Mở **Sổ Tiêu** từ biểu tượng trên màn hình chính. Mở khi có mạng lần đầu để ứng dụng tải bộ nhận diện hóa đơn. Sau đó, sổ và bộ quét đã tải có thể chạy khi mất mạng.

## Tài khoản và sổ trên thiết bị

- **Tạo tài khoản** bằng tên hiển thị, email và mật khẩu. **Đăng nhập** bằng email và mật khẩu đã tạo. Bản này chưa gửi email xác minh hoặc đặt lại mật khẩu.
- Trong **Công cụ → Tài khoản**, xem email hoặc đăng xuất. Mỗi tài khoản có sổ riêng trên từng thiết bị. Đăng nhập dùng mạng. Sổ của phiên đã đăng nhập có thể mở ngoại tuyến.
- **Tiếp tục với sổ trên máy** mở sổ khách, bao gồm dữ liệu từ phiên bản cũ. Để chuyển sổ cũ vào tài khoản, sao lưu từ sổ khách, đăng nhập rồi khôi phục. Khôi phục thay nội dung sổ đang mở.
- Dữ liệu thu chi và ảnh ở lại trên thiết bị, kể cả khi đăng nhập. Máy chủ lưu hồ sơ tài khoản, thông tin xác thực và phiên đăng nhập. Email đăng ký và tài khoản Apple dùng hai cách xác thực độc lập.

## Dùng sổ

- **Quét biên lai** mở camera hoặc ảnh trong thư viện. Sổ thử điền tổng tiền, ngày, giờ và nội dung. Kiểm tra các trường, chọn ví và danh mục rồi lưu. Có thể dán chữ đã sao chép từ Live Text nếu cần.
- **Sổ thu chi** cho xem ngày/tháng và tìm kiếm. Nút **Ảnh giao dịch** mở thư viện ảnh của tháng. Tab **Lịch** hiện ảnh thu nhỏ theo ngày.
- **Ví** quản lý số dư ban đầu, thu chi và chuyển tiền nội bộ. Chuyển tiền nội bộ chỉ cập nhật số dư hai ví.
- **Ngân sách** có hạn mức tháng hoặc danh mục, cảnh báo trong ứng dụng và chi tiêu còn lại mỗi ngày.
- **Công cụ** có chia bill, tiết kiệm, vay nợ, lịch định kỳ, chuyến đi và sổ đầu tư nhập tay. Giao dịch định kỳ được ghi bù khi mở lại ứng dụng.
- **Công cụ → Xuất Excel** tải giao dịch và chuyển ví. **Sao lưu** tạo tệp JSON có cả ảnh. **Khôi phục** thay dữ liệu hiện tại bằng tệp sao lưu đã chọn.

Giao dịch và ảnh nằm trong bộ nhớ của ứng dụng trên thiết bị. Trình duyệt, máy tính và biểu tượng Sổ Tiêu trên iPhone có thể có các sổ riêng. Dùng tệp sao lưu để chuyển sổ giữa các thiết bị. Giữ bản sao lưu trước khi xóa dữ liệu Safari hoặc gỡ ứng dụng.

Bản này là ứng dụng web cài qua Safari. Widget iOS, chụp nhanh từ màn hình khóa, tự nhập giao dịch ngân hàng và ví chung đồng bộ giữa nhiều người hiện chưa có.

## Mở dự án trong VS Code

Mở thư mục chứa tệp này. Dùng Node.js 22.18 trở lên. Trong terminal của VS Code, chạy:

```sh
npm start
```

Mở `http://localhost:4173/`. Máy chủ thử chỉ nghe trên máy tính này. Tài khoản thử được lưu trong `.local/accounts.sqlite`. Để thử cài đặt trên iPhone, dùng bản HTTPS.

Chạy `npm test` để kiểm tra API, phiên và xác minh mã Apple bằng bộ kiểm thử giả lập. `npm run build` tạo giao diện trong `dist/client/` và máy chủ đăng nhập trong `dist/server/`. Bản HTTPS dùng Cloudflare Workers với D1, binding `DB` và các thay đổi cơ sở dữ liệu trong `drizzle/`. Cấu hình phát hành phải dùng ID D1 của môi trường đó. Thông tin nguồn và giấy phép bộ OCR nằm trong `ocr-assets/`.

## Kích hoạt Đăng nhập với Apple

1. Trong Apple Developer, bật **Sign in with Apple** cho App ID chính, tạo **Services ID** cho web rồi liên kết với App ID đó.
2. Đăng ký tên miền HTTPS của bản phát hành và URL quay về chính xác, ví dụ `https://ten-mien-cua-ban/`. Apple dùng URL này khi khởi tạo cửa sổ đăng nhập.
3. Tạo khóa **Sign in with Apple** trong Apple Developer. Trong cấu hình bí mật trên máy chủ, điền `APPLE_CLIENT_ID` bằng Services ID, `APPLE_TEAM_ID` bằng Team ID, `APPLE_KEY_ID` bằng Key ID, `APPLE_PRIVATE_KEY` bằng nội dung tệp `.p8` và `APPLE_REDIRECT_URI` bằng URL quay về. Giữ khóa trong trình quản lý bí mật của máy chủ.
4. Mở bản HTTPS bằng Safari, thử nút **Đăng nhập với Apple**, rồi thử lại sau khi đăng xuất. Apple yêu cầu tên miền HTTPS đã đăng ký, nên nút này chưa hoạt động trên localhost.

[Hướng dẫn cấu hình web của Apple](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/)

## Đối chiếu CapMoney

- [App Store Việt Nam, CapMoney của Lam Le](https://apps.apple.com/vn/app/capmoney-money-tracker/id6757230737)
- [Trang tính năng của tác giả](https://bigdog156.github.io/)
- [Luồng quét nhanh chuyển khoản](https://bigdog156.github.io/guide-quet-nhanh-chuyen-khoan.html)
- [Ảnh lịch tháng](https://cdn.j2team.dev/products/screenshots/zLMiUXDx3whoKclZVyftOhYFDZBptvET1zhSS89S.png) và [ảnh ngân sách](https://cdn.j2team.dev/products/screenshots/OBt22rMYWB5fzuRUtRl0VTi84JXHoiZZQqyc9oJe.png)
