'use client';

import { Button, PageHeaderExtra, pathOf, Popover, PopoverContent, PopoverTrigger, TabLinks } from '@home/ui';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';

type Tab = { href: string; label: string };

// The pm menu holds exactly the Khối's own QLDA items (docs/qlda-parity/menu-1-1.md). A screen they show as a tab row is a
// tab row here too (`tabs`, labels as theirs); a screen the Khối's documents ask for that their app lacks (`more`) sits in
// the «Khác» menu of the page header of the screen it belongs to (`host`), so the page itself looks like theirs.
const PM: { host: Tab; tabs?: Tab[]; more: Tab[] }[] = [
  { host: { href: '/du-an', label: 'Bảng điều hành Tập đoàn' }, more: [{ href: '/tai-nhan-su', label: 'Tải nhân sự liên dự án' }, { href: '/tao-du-an', label: 'Tạo dự án từ khuôn' }, { href: '/hoi-dap', label: 'Hỏi đáp dữ liệu' }] },
  { host: { href: '/canh-bao-du-an', label: 'Rủi ro và cảnh báo' }, more: [{ href: '/rui-ro', label: 'Sổ rủi ro dự án' }] },
  { host: { href: '/bao-cao-tuan', label: 'Báo cáo tuần' }, more: [{ href: '/bao-cao-thang', label: 'Báo cáo tháng' }, { href: '/giao-ban', label: 'Biên bản giao ban' }] },
  { host: { href: '/tong-quan', label: 'Tổng quan dự án' }, more: [{ href: '/ban-do', label: 'Bản đồ vòng đời' }, { href: '/danh-ba', label: 'Danh bạ liên hệ' }] },
  { host: { href: '/ke-hoach-thi-cong', label: 'Kế hoạch thi công' }, more: [{ href: '/tien-do-goi', label: 'Tiến độ gói thầu' }] },
  { host: { href: '/nhat-ky-cong-truong', label: 'Nhật ký công trường' }, more: [{ href: '/bao-cao-ngay', label: 'Báo cáo ngày' }, { href: '/an-toan', label: 'An toàn, môi trường' }] },
  // Their T1 frame: the pages of «Kế hoạch và Tiến độ» share one tab row.
  {
    host: { href: '/tien-do', label: 'Tiến trình' },
    tabs: [
      { href: '/tien-do', label: 'Tiến trình' },
      { href: '/tien-do/wbs', label: 'Cơ cấu công việc' },
      { href: '/moc', label: 'Mốc' },
      { href: '/tien-do/cap-nhat', label: 'Cập nhật tiến độ' },
      { href: '/tien-do/ho-so-co-quan', label: 'Hồ sơ nộp cơ quan' },
    ],
    more: [{ href: '/ke-hoach', label: 'Kế hoạch chi tiết' }, { href: '/bao-cao-co-quan', label: 'Báo cáo gửi cơ quan nhà nước' }],
  },
  { host: { href: '/phap-ly/tong-quan', label: 'Tổng quan pháp lý' }, more: [{ href: '/khoi-cong', label: 'Điều kiện khởi công' }, { href: '/su-dung-dat', label: 'Cơ cấu sử dụng đất' }] },
  { host: { href: '/phap-ly/ke-hoach', label: 'Kế hoạch pháp lý' }, more: [{ href: '/quy-trinh', label: 'Quy trình theo bước' }] },
  {
    host: { href: '/thiet-ke/ho-so', label: 'Hồ sơ thiết kế' },
    more: [
      { href: '/thiet-ke', label: 'Tổng quan thiết kế' },
      { href: '/thiet-ke/nhiem-vu', label: 'Nhiệm vụ quy hoạch – thiết kế' },
      { href: '/thiet-ke/ban-ve', label: 'Danh mục bản vẽ và phiên bản' },
      { href: '/thiet-ke/hoan-cong', label: 'Hồ sơ hoàn công' },
      { href: '/tieu-chuan-cat-tuong', label: 'Sổ tay Tiêu chuẩn Cát Tường' },
    ],
  },
  { host: { href: '/thay-doi-thiet-ke', label: 'Thay đổi thiết kế' }, more: [{ href: '/yeu-cau-lam-ro', label: 'Yêu cầu làm rõ kỹ thuật' }] },
  { host: { href: '/goi-thau-nha-thau', label: 'Gói thầu và nhà thầu' }, more: [{ href: '/goi-thau', label: 'Gói thầu theo kế hoạch' }, { href: '/danh-gia-nha-thau', label: 'Đánh giá nhà thầu' }] },
  // Their «Biên bản nghiệm thu» is the contract register on its «Nghiệm thu» columns; our site acceptance goes to «Khác».
  { host: { href: '/so-hop-dong', label: 'Danh sách hợp đồng' }, more: [{ href: '/so-hop-dong?tab=so-du-an', label: 'Sổ hợp đồng dự án' }, { href: '/so-hop-dong?tab=thi-cong', label: 'Hợp đồng thi công theo gói' }, { href: '/ma-chi-phi', label: 'Mã chi phí' }, { href: '/nghiem-thu', label: 'Kiểm tra, nghiệm thu hiện trường' }, { href: '/vat-lieu', label: 'Vật liệu đầu vào' }, { href: '/kiem-tra-can', label: 'Kiểm tra căn trước bàn giao' }] },
  // Their T3 frame under «Tổng mức đầu tư».
  {
    host: { href: '/tong-muc-dau-tu', label: 'Tổng mức đầu tư' },
    tabs: [{ href: '/tong-muc-dau-tu', label: 'Phiên bản TMĐT' }, { href: '/kiem-soat-chi-phi', label: 'Kiểm soát chi phí' }, { href: '/kiem-soat-chi-phi/du-bao', label: 'Dự báo, dự phòng' }, { href: '/canh-bao-chi-phi', label: 'Cảnh báo chi phí' }],
    more: [],
  },
  // Their T4 frame under «Kế hoạch giao thầu».
  {
    host: { href: '/ke-hoach-giao-thau', label: 'Kế hoạch giao thầu' },
    tabs: [{ href: '/ke-hoach-giao-thau', label: 'Kế hoạch giao thầu' }, { href: '/goi-dang-lua-chon', label: 'Gói đang lựa chọn' }, { href: '/mau-hsyc', label: 'Mẫu HSYC' }, { href: '/do-tu-dong', label: 'Đo tự động hóa' }],
    more: [{ href: '/ho-so-goi-thau', label: 'Hồ sơ gói thầu 15 bước' }],
  },
  { host: { href: '/ho-so-quyet-toan', label: 'Hồ sơ quyết toán' }, more: [{ href: '/quyet-toan', label: 'Quyết toán hợp đồng' }, { href: '/bao-hanh', label: 'Bảo hành' }, { href: '/ban-giao-ha-tang', label: 'Bàn giao hạ tầng' }] },
  // Their T5 frame under «Hợp đồng thu, NOXH».
  {
    host: { href: '/van-ban-phap-ly', label: 'Hợp đồng thu, NOXH' },
    tabs: [
      { href: '/van-ban-phap-ly', label: 'Sổ văn bản pháp lý' },
      { href: '/so-hoa', label: 'Số hóa' },
      { href: '/chung-tu-hop-dong', label: 'Chứng từ hợp đồng' },
      { href: '/kiem-mau-hop-dong', label: 'Kiểm mẫu hợp đồng' },
      { href: '/gpmb-tong-hop', label: 'GPMB tổng hợp' },
      { href: '/hop-dong-ban', label: 'HĐ thu NOXH' },
    ],
    more: [],
  },
  {
    host: { href: '/van-ban', label: 'Sổ văn bản' },
    more: [
      { href: '/ho-so', label: 'Cây thư mục hồ sơ' },
      { href: '/hop-nap', label: 'Hộp nạp tài liệu' },
      { href: '/ai/hang-cho', label: 'Hàng chờ đề xuất AI' },
      { href: '/cong-van', label: 'Sổ công văn đi, đến' },
    ],
  },
  // Their «Văn bản pháp luật và hiệu lực» (SCR-T5-19) with its two tabs.
  { host: { href: '/tra-cuu-phap-luat', label: 'Văn bản pháp luật và hiệu lực' }, tabs: [{ href: '/tra-cuu-phap-luat', label: 'Danh mục' }, { href: '/van-ban-dang-duoc-dan', label: 'Đang được dẫn' }], more: [] },
  { host: { href: '/bao-ve-du-lieu-ca-nhan', label: 'Bảo vệ dữ liệu cá nhân' }, more: [{ href: '/du-lieu-ca-nhan', label: 'Dữ liệu cá nhân, phần mềm, AI' }] },
  { host: { href: '/hop-viec', label: 'Hộp duyệt tập trung' }, more: [{ href: '/phe-duyet', label: 'Phê duyệt theo ma trận' }] },
  { host: { href: '/master-data', label: 'Danh mục dùng chung' }, more: [{ href: '/thu-vien', label: 'Thư viện cấp khối' }, { href: '/doi-chieu-nguon', label: 'Đối chiếu nguồn dữ liệu' }] },
  // Their «Phân công vai trò và quyền» frame.
  {
    host: { href: '/phan-cong', label: 'Phân công vai trò và quyền' },
    tabs: [{ href: '/phan-cong', label: 'Phân công' }, { href: '/ma-tran-phan-quyen', label: 'Ma trận quyền' }, { href: '/ra-soat-quyen', label: 'Rà soát quyền' }],
    more: [],
  },
  { host: { href: '/luong-duyet', label: 'Luồng duyệt và cấu hình' }, more: [{ href: '/cong-kiem-soat', label: 'Cổng kiểm soát' }] },
  { host: { href: '/quan-tri/tro-ly-ai', label: 'Quản trị Trợ lý AI' }, more: [{ href: '/ai/bo-cau-hoi', label: 'Bộ câu hỏi chuẩn' }, { href: '/ai/chi-muc', label: 'Chỉ mục tri thức' }] },
];

const frameOf = (pathname: string) => PM.find((f) => [f.host, ...(f.tabs ?? []), ...f.more].some((t) => pathOf(t.href) === pathname));

// Other subsystems still show the screens their menu lacks as a tab row under the page header.
const GROUPS: Tab[][] = [
  // Tài chính – Kế toán (docs/finance-parity/menu-1-1.md).
  [{ href: '/tai-chinh', label: 'Bảng điều khiển' }, { href: '/bao-cao-tai-chinh', label: 'Báo cáo tài chính tháng, quý' }],
  [{ href: '/ke-hoach-nam', label: 'KH năm từng đơn vị' }, { href: '/ngan-sach', label: 'Ngân sách dự án, hoạt động' }, { href: '/nap-du-lieu', label: 'Nạp dữ liệu từ Excel' }],
  [{ href: '/chi-tien', label: 'Thanh toán' }, { href: '/lenh-chuyen-tien', label: 'Lệnh chuyển tiền' }, { href: '/trao-doi-misa', label: 'Trao đổi MISA' }],
  [{ href: '/han-muc-tin-dung', label: 'Khai báo hạn mức tín dụng' }, { href: '/bao-lanh', label: 'Bảo lãnh' }],
  [{ href: '/master-data', label: 'Danh mục' }, { href: '/nhom-dong-tien', label: 'Nhóm dòng tiền' }],
  // Hành chính - Nhân sự (docs/ops-parity/menu-1-1.md): Phụ lục A competencies under training, succession under the staff file.
  [{ href: '/dao-tao', label: 'Lịch đào tạo' }, { href: '/khung-nang-luc', label: 'Khung năng lực' }, { href: '/danh-gia-nang-luc', label: 'Đánh giá năng lực' }],
  [{ href: '/ho-so-nhan-su', label: 'Hồ sơ nhân sự' }, { href: '/ke-nhiem', label: 'Kế nhiệm' }],
];

/** The tab row of the screen this page belongs to, where the Khối's app has one; nothing elsewhere. */
export function ScreenTabs() {
  const pathname = usePathname();
  const frame = frameOf(pathname);
  if (frame) return frame.tabs ? <TabLinks tabs={frame.tabs} /> : null;
  const tabs = GROUPS.find((g) => g.some((t) => pathOf(t.href) === pathname));
  return tabs ? <TabLinks tabs={tabs} /> : null;
}

/** «Khác»: the screens of this page's group outside the Khối's menu (and the host, from one of them), that this person may open. */
function ScreenMore({ allowed }: { allowed: Set<string> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const frame = frameOf(pathname);
  if (!frame) return null;
  const inMore = frame.more.some((t) => pathOf(t.href) === pathname);
  const links = [...(inMore ? [frame.host] : []), ...frame.more].filter((t) => t.href !== pathname && allowed.has(t.href));
  if (!links.length) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" aria-haspopup="menu">Khác<ChevronDown /></Button>
      </PopoverTrigger>
      <PopoverContent align="end" role="menu" className="w-64">
        {links.map((t) => (
          <Link key={t.href} href={t.href} role="menuitem" onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-base text-text hover:bg-surface-2 hover:text-navy">
            {t.label}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Puts «Khác» into every page header; `allowed` = the pm screens this person may open (menu and hidden items). */
export function ScreenMoreProvider({ allowed, children }: { allowed: string[]; children: ReactNode }) {
  const key = allowed.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const More = useMemo(() => { const set = new Set(allowed); return function More() { return <ScreenMore allowed={set} />; }; }, [key]);
  return <PageHeaderExtra.Provider value={More}>{children}</PageHeaderExtra.Provider>;
}
