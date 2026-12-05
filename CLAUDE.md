# Luật làm việc trong repo này (cho người và cho AI)

Tệp này được Claude Code đọc tự động; `AGENTS.md` là bản giống hệt cho Codex, Cursor và các công cụ AI khác.
Sửa luật thì sửa cả hai tệp. Đọc [README.md](README.md) trước: cấu trúc, phân hệ nào ở thư mục nào, nhánh nào.

## 1. Trước khi sửa

- Xác định phân hệ của việc cần làm, làm trên **nhánh của phân hệ đó** (`kinh-doanh`, `phap-che-ksnb`,
  `hanh-chinh-nhan-su`, `quan-ly-du-an`, `ke-toan-tai-chinh`). Không sửa trực tiếp `dev`, `staging`,
  `production`.
- Lấy mã mới của `dev` về trước: `git merge dev`.
- Đọc mã đang có của màn hình hoặc API cần sửa, và tìm mọi chỗ gọi tới hàm định sửa (`grep`). Một thay đổi
  không được làm hỏng chỗ khác đang chạy đúng.
- Có thành phần dùng chung thì dùng lại (`@home/ui`, `packages/server-kit`, các helper trong `apps/*/src/lib`).
  Không viết bản sao.
- Sửa thư mục dùng chung (xem README, dòng «Dùng chung») thì ghi rõ trong commit, vì mọi phân hệ đều chịu ảnh hưởng.

## 2. Tiếng Anh trong mã, tiếng Việt trên màn hình

- Tiếng Anh: tên tệp, tên hàm/biến/kiểu, test, biến môi trường, khoá JSON, cột CSDL, chú thích trong mã,
  **commit message, tên nhánh**.
- Tiếng Việt: mọi chữ người dùng đọc (nhãn, nút, thông báo, lỗi hiện ra màn hình).
- Đường dẫn màn hình là tiếng Việt không dấu: `/hop-dong-ban`, `/muc-tieu-nam`.

## 3. Commit

Định dạng: `type(scope): summary`, tiếng Anh, chữ thường, tối đa 72 ký tự, không có dấu chấm cuối.

- `type`: `feat` (tính năng mới), `fix` (sửa lỗi), `refactor`, `test`, `docs`, `chore`, `perf`.
- `scope`: phân hệ hoặc phần sửa: `sale`, `legal`, `control`, `ops`, `pm`, `finance`, `approvals`, `ui`, `api`,
  `web`, `auth`, `docs`.

Ví dụ:

```
feat(sale): pick let or sale plan per unit on lease notices
fix(finance): show approved requests first on the payment screen
```

Mỗi commit làm một việc. Không gộp sửa lỗi với đổi tên hàng loạt. Không commit `.env`, khoá, mật khẩu, tệp tạm.

## 4. Chú thích chỉ khi cần

Giải thích **vì sao**, không giải thích **làm gì**. Không để mã bị comment-out, không banner trang trí, không
`TODO` thiếu tên người và ngày.

## 5. Quyền do API quyết định

- Quyền gắn với **vị trí** (mã `HOME-xxx-nn`), không gắn với người. Danh sách quyền ở
  `apps/api/src/access/permissions.ts`; endpoint khai báo quyền bằng `@Need('…')`.
- API phải tự chặn, kể cả khi màn hình đã ẩn nút: người lập không tự duyệt chứng từ của mình; Kiểm soát nội bộ
  chỉ xem, không ghi; quyền tài chính không trao cho vị trí IT.
- Thêm màn hình mới thì thêm quyền xem tương ứng và mục menu trong `apps/web/src/lib/modules.tsx`.

## 6. Màn hình và API theo quy ước chung

Đọc [docs/conventions.md](docs/conventions.md) trước khi thêm endpoint hoặc màn hình:

- Danh sách: phân trang, tìm kiếm, «Xuất Excel», thao tác trên từng dòng (sửa, xoá, ngừng…).
- Mở một bản ghi bằng `RecordSheet`; đủ bộ thêm / sửa / xoá.
- Dựng giao diện từ `@home/ui` theo [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md). Chọn thay cho gõ khi có danh mục;
  nút đang xử lý phải có trạng thái chờ.
- `npm run check:design` phải xanh.

## 7. Cơ sở dữ liệu

- Đổi lược đồ ở `apps/api/prisma/schema.prisma`, tạo migration mới trong `apps/api/prisma/migrations/`
  (tên `YYYYMMDDHHMMSS_mo_ta_ngan`). **Không sửa migration đã lên production.**
- Migration làm thay đổi dữ liệu đang có phải giữ được dữ liệu cũ (ví dụ: cột mới có giá trị mặc định, cập nhật
  bản ghi cũ trong cùng migration).
- Số tiền, mức duyệt là tham số cấu hình, không viết cứng trong mã.

## 8. Test

- Logic mới có nhánh rẽ, tính tiền, quyền hoặc ghi dữ liệu thì phải có test e2e trong `apps/api/test/`.
- Chạy `cd apps/api && npm run test:affected` (cần `TEST_DATABASE_URL` trỏ tới CSDL được phép xoá) và kiểm tra
  kiểu (`npx tsc --noEmit -p .` ở `apps/api` và `apps/web`) trước khi mở Pull Request.
- Không dùng dữ liệu thật của khách hàng trong test.

## 9. Hướng dẫn sử dụng đi cùng màn hình

`docs/user-guide/guide.md` là hướng dẫn người dùng đọc. Đổi màn hình, nút, nhãn hay luồng thì sửa đúng mục
trong hướng dẫn trong cùng lượt thay đổi. Bản Word và PDF dựng lại bằng `python3 scripts/build-guide.py` và
`node scripts/build-guide-pdf.mjs`.

## 10. Sửa theo kiểu lỗi, không sửa từng dòng

Mỗi lỗi người dùng báo là một **kiểu lỗi** (ví dụ «danh sách không có Xuất Excel»):

1. Gọi tên kiểu lỗi, không chỉ tên màn hình.
2. Sửa ở thành phần dùng chung nếu có (`packages/ui`…), để mọi màn hình cùng được sửa; nếu không thì tìm và sửa
   hết các màn hình cùng kiểu trong một lần.
3. Nếu được, thêm luật vào `scripts/check-design.sh` để màn hình mới mắc lại kiểu lỗi đó thì kiểm tra báo đỏ.

## 11. Bảo mật

- Không bao giờ in, commit hay gửi lên dịch vụ ngoài giá trị trong `.env`, khoá, mật khẩu, token.
- Mật khẩu tài khoản thử đặt bằng biến môi trường `TRIAL_PASSWORD`.
- Script nạp dữ liệu chạy trên production phải có bước chạy thử (không `--apply`) và sao lưu trước khi ghi.
