import type { ContractKind, PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { WorkCalendar } from '../schedule/calendar';
import { day } from '../schedule/schedule.service';

/** QC-05 Điều 1. */
export const GROUPS = { A: 'Nhóm A – hợp đồng đầu ra', B: 'Nhóm B – hợp đồng đầu vào dự án', C: 'Nhóm C – hợp đồng vận hành', D: 'Nhóm D – hợp đồng vốn' } as const;
export type Group = keyof typeof GROUPS;
export const GROUP_KEYS = Object.keys(GROUPS) as Group[];

export const KINDS: Record<Group, Record<string, string>> = {
  A: { DEPOSIT: 'Thỏa thuận đặt cọc', SPA: 'Hợp đồng mua bán', APPENDIX: 'Phụ lục hợp đồng mua bán', TRANSFER: 'Chuyển nhượng', RESERVE: 'Giữ chỗ', DISTRIBUTION: 'Phân phối, môi giới' },
  B: { CONSULTING: 'Tư vấn', CONSTRUCTION: 'Thi công', SUPPLY: 'Cung ứng vật tư, thiết bị', TESTING: 'Thí nghiệm, kiểm định', INFRA: 'Hạ tầng' },
  C: { SERVICE: 'Dịch vụ', LEASE: 'Thuê', SOFTWARE: 'Phần mềm', LABOUR: 'Lao động' },
  D: { LOAN: 'Vay', GUARANTEE: 'Bảo lãnh', INVESTMENT: 'Hợp tác đầu tư' },
};

/** The construction contract kinds of PM-14 are all group B. */
export const CONTRACT_KIND_TEMPLATE: Record<ContractKind, string> = { CONSTRUCTION: 'CONSTRUCTION', CONSULTING: 'CONSULTING', INSPECTION: 'TESTING', OTHER: 'SUPPLY' };

export async function legalSetting(db: PrismaClient) {
  return (await db.legalSetting.findUnique({ where: { id: 1 } })) ?? db.legalSetting.create({ data: { id: 1 } });
}

/** QC-05 Điều 3: every A and D contract, B and C from the threshold. */
export function needsReview(group: string | null | undefined, value: bigint | null, reviewFrom: bigint): boolean {
  if (group === 'A' || group === 'D') return true;
  return (group === 'B' || group === 'C') && value !== null && value >= reviewFrom;
}

/** Review time limits are in working days of the office: Monday to Friday, minus the Khối's holidays. */
export async function officeCalendar(db: PrismaClient) {
  const holidays = await db.holiday.findMany({ select: { day: true } });
  return new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
}

export const today = (now = new Date()) => vnDay(now);

/** Placeholders a group B–D template may carry; group A uses the sales ones. */
export const CONTRACT_PLACEHOLDERS: [string, string][] = [
  ['du_an', 'Dự án'], ['goi_thau', 'Gói thầu'], ['so_hop_dong', 'Số hợp đồng'], ['ten_hop_dong', 'Tên hợp đồng'], ['nha_thau', 'Nhà thầu / đối tác'],
  ['dai_dien', 'Người đại diện đối tác'], ['ma_so_thue', 'Mã số thuế đối tác'], ['dia_chi', 'Địa chỉ đối tác'], ['tai_khoan', 'Tài khoản ngân hàng đối tác'],
  ['gia_tri', 'Giá trị hợp đồng'], ['loai_gia', 'Loại giá'], ['tam_ung', 'Tỷ lệ tạm ứng'], ['thu_hoi', 'Tỷ lệ thu hồi tạm ứng'], ['giu_lai', 'Tỷ lệ giữ lại'],
  ['dieu_khoan_thanh_toan', 'Điều khoản thanh toán'], ['phat_cham', 'Phạt chậm'], ['ngay_bat_dau', 'Ngày bắt đầu'], ['ngay_ket_thuc', 'Ngày kết thúc'], ['bao_hanh', 'Thời gian bảo hành (tháng)'],
];

/**
 * Line-level differences of a draft against its template, for Pháp chế and AI-03. A template line with fields ({{x}}) matches
 * any filling of them, so only real departures show: lines added, and template lines that went missing.
 */
export function diffLines(template: string, draft: string): { added: string[]; removed: string[] } {
  const norm = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
  // Spaces are loose: a field filled with nothing leaves «Số:» or «đại diện ,», which trimming would otherwise set apart.
  const pattern = (l: string) => (l.includes('{{') ? new RegExp(`^${l.split(/\{\{\s*[a-z_]+\s*\}\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')).join('.*')}$`) : null);
  const left = norm(template).map((l) => ({ l, re: pattern(l), used: false }));
  const added: string[] = [];
  for (const d of norm(draft)) {
    const hit = left.find((t) => !t.used && t.l === d) ?? left.find((t) => !t.used && t.re?.test(d));
    if (hit) hit.used = true;
    else added.push(d);
  }
  return { added, removed: left.filter((t) => !t.used).map((t) => t.l) };
}

/** The default checklist of QT-PC-01 step 2; Pháp chế ticks each line. */
export const REVIEW_CHECKLIST = [
  'Tư cách pháp lý của đối tác, người ký đúng thẩm quyền',
  'Đối tượng, phạm vi, khối lượng rõ ràng',
  'Giá, loại giá, điều kiện điều chỉnh giá',
  'Tạm ứng, thanh toán, thu hồi tạm ứng, giữ lại bảo hành',
  'Bảo lãnh thực hiện, tạm ứng, bảo hành; bảo hiểm',
  'Tiến độ, phạt vi phạm, bồi thường, chấm dứt hợp đồng',
  'Nghiệm thu, bàn giao, bảo hành',
  'Bất khả kháng, giải quyết tranh chấp, luật áp dụng',
  'Điều khoản sửa khác mẫu đã được Pháp chế chấp thuận',
  'Phù hợp quy định pháp luật hiện hành và quy chế Khối',
];
