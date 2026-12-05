# ERP Khối Home – Cát Tường Group

Một hệ thống ERP cho Khối Home, gồm 5 phân hệ chạy trên cùng một bộ dữ liệu: Kinh doanh, Pháp chế – KSNB,
Hành chính – Nhân sự (BSC), Quản lý dự án, Kế toán – Tài chính. Phiên bản hiện tại: **0.38.0**, cũng là bản
đang chạy trên production.

Người (và AI) sửa mã: đọc hết tệp này, rồi đọc [CLAUDE.md](CLAUDE.md) (luật viết mã và commit), trước khi sửa
bất cứ thứ gì.

## Công nghệ và cấu trúc

| Thư mục | Nội dung |
|---|---|
| `apps/api` | Máy chủ: NestJS 12 (ESM), Prisma 7, PostgreSQL 18, cổng 3040 |
| `apps/web` | Giao diện: Next.js 16 (App Router), React 19, cổng 3041 |
| `packages/ui` | Bộ giao diện dùng chung `@home/ui` (bảng, form, nút, hộp thoại…), quy tắc ở [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) |
| `packages/auth` | Mã truy cập (token) và quyền, dùng chung cho api và web |
| `packages/server-kit` | Kiểm tra dữ liệu vào, tìm kiếm, xuất/nhập Excel cho api |
| `apps/api/prisma` | Lược đồ CSDL (`schema.prisma`), migration, dữ liệu khởi tạo (seed) |
| `apps/api/scripts` | Script nạp dữ liệu, tạo tài khoản, dữ liệu mẫu |
| `services/cad` | Dịch vụ đọc bản vẽ CAD (Python) |
| `docs` | Tài liệu: kế hoạch tính năng (`plan.md`), quy ước (`conventions.md`), cài đặt (`setup.md`), hướng dẫn sử dụng (`user-guide/`) |

## Mã của từng phân hệ

Mỗi phân hệ có thư mục riêng trong `apps/api/src`. Màn hình nằm ở `apps/web/src/app/(app)/<đường-dẫn>`, và
màn nào thuộc phân hệ nào thì xem trong menu `apps/web/src/lib/modules.tsx`.

| Phân hệ | Nhánh | Thư mục API chính (`apps/api/src/…`) |
|---|---|---|
| Kinh doanh | `kinh-doanh` | `sale`, `zalo` |
| Pháp chế – KSNB | `phap-che-ksnb` | `legal`, `legal-entities`, `legal-plan`, `control` |
| Hành chính – Nhân sự (BSC) | `hanh-chinh-nhan-su` | `ops`, `positions`, `departments`, `accounts`, `delegations`, `digital-staff` |
| Quản lý dự án | `quan-ly-du-an` | `schedule`, `milestones`, `site`, `dossier`, `estimate`, `design`, `bim`, `contracts`, `procurement`, `cost`, `catalog`, `intake`, `register`, `qlda-admin` |
| Kế toán – Tài chính | `ke-toan-tai-chinh` | `finance` |
| Dùng chung (mọi phân hệ) | sửa ở nhánh của phân hệ cần, ghi rõ trong commit | `access`, `auth`, `approvals`, `notifications`, `files`, `drive`, `search`, `chat`, `assistant`, `audit`, `alerts`, `common`, `knowledge`; `packages/*` |

## Nhánh và quy trình đưa code

| Nhánh | Dùng để |
|---|---|
| `production` | Mã đang chạy cho người dùng thật. Chỉ nhận merge từ `staging` sau khi đã kiểm tra xong |
| `staging` | Bản chạy thử trước khi lên production. Nhận merge từ `dev` |
| `dev` | Gom thay đổi của mọi phân hệ, chạy chung để phát hiện va chạm |
| `kinh-doanh`, `phap-che-ksnb`, `hanh-chinh-nhan-su`, `quan-ly-du-an`, `ke-toan-tai-chinh` | Nhánh làm việc của từng phân hệ |

Một thay đổi đi theo thứ tự:

1. Lấy mã mới nhất của `dev` về nhánh phân hệ: `git checkout kinh-doanh && git merge dev`.
2. Sửa và commit trên nhánh phân hệ (luật commit ở [CLAUDE.md](CLAUDE.md)).
3. Chạy kiểm tra (mục «Kiểm tra trước khi gửi» bên dưới); tất cả phải xanh.
4. Mở Pull Request từ nhánh phân hệ vào `dev`. Có người xem lại thì mới merge.
5. Gom đủ một đợt thì merge `dev` → `staging`, chạy thử. Ổn thì merge `staging` → `production`.

Không commit thẳng lên `dev`, `staging`, `production`. Không dùng `git push --force` lên các nhánh dùng chung.

## Chạy trên máy

Cần Node ≥ 22.12 và Docker.

```sh
npm install
npm run db:up                                  # PostgreSQL ở cổng 5440
cp apps/api/.env.example apps/api/.env         # điền AUTH_PRIVATE_KEY (lệnh tạo có trong tệp) và SEED_ADMIN_PASSWORD
cp apps/web/.env.example apps/web/.env.local
(cd apps/api && npx prisma migrate deploy && npm run seed)
npm run dev                                    # api :3040, web :3041
```

Mở http://localhost:3041 và đăng nhập `admin` bằng mật khẩu đã đặt ở `SEED_ADMIN_PASSWORD`. Dừng bằng Ctrl-C,
rồi `npm run db:down`. Các bước nạp dữ liệu mẫu và tài khoản thử nằm trong [docs/setup.md](docs/setup.md).

## Kiểm tra trước khi gửi

| Lệnh | Kiểm tra gì |
|---|---|
| `npm run check:design` | Màn hình đúng quy tắc giao diện: danh sách có phân trang, tìm kiếm, xuất Excel, thao tác trên dòng |
| `cd apps/api && npx tsc --noEmit -p .` và `cd apps/web && npx tsc --noEmit -p .` | Không lỗi kiểu dữ liệu |
| `cd apps/api && npm run test:affected` | Test của phần vừa sửa. Cần `TEST_DATABASE_URL` trỏ tới một CSDL được phép xoá sạch |
| `npm test` | Toàn bộ test (chạy trước khi merge vào `staging`) |

## Đưa lên máy chủ

Mỗi lần ra bản: tăng số phiên bản trong `apps/api/package.json` và `apps/web/package.json`; trên máy chủ chạy
`npx prisma migrate deploy` rồi `npm run seed` trước khi api mới khởi động (seed chỉ thêm phần còn thiếu, không
ghi đè chỉnh sửa). Biến môi trường cần có: `apps/api/.env.example`, `apps/web/.env.example`. Chi tiết ở
[docs/setup.md](docs/setup.md), mục 3.

## Bảo mật

- Không bao giờ commit tệp `.env`, khoá, mật khẩu, token. Chỉ `.env.example` (không có giá trị thật) được nằm
  trong repo.
- Mật khẩu tài khoản thử đặt qua biến môi trường `TRIAL_PASSWORD` khi chạy script, không viết vào mã.
- Không đưa dữ liệu thật của khách hàng (CCCD, số điện thoại, hợp đồng) vào test, seed hay tài liệu.
