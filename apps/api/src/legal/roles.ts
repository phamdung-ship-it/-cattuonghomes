/**
 * SCR-CM-13 / SCR-CM-14 as the Khối's legal app shows them: six legal roles and a Xem / Nhập / Kiểm / Duyệt matrix.
 * Home grants rights to seats, not roles, so the role is read off the rights a person holds and the matrix off the
 * rights each screen's API asks for: the two can never disagree with what the API lets someone do.
 */

export const LEGAL_ROLES = [
  { code: 'LD', name: 'Ban lãnh đạo' },
  { code: 'NDV', name: 'Người dùng tại đơn vị' },
  { code: 'NKY', name: 'Người có thẩm quyền ký' },
  { code: 'PCCV', name: 'Chuyên viên Pháp chế' },
  { code: 'PCTP', name: 'Trưởng phòng Pháp chế' },
  { code: 'QTHT', name: 'Quản trị hệ thống' },
] as const;
export type LegalRole = (typeof LEGAL_ROLES)[number]['code'];

/** What a person needs to be counted in a role besides holding its rights. */
export interface Holder { rights: string[]; departments: string[]; systemAdmin: boolean; signer: boolean }

export function legalRolesOf(h: Holder): LegalRole[] {
  const has = (r: string) => h.rights.includes(r);
  const out: LegalRole[] = [];
  if (h.departments.includes('BOD')) out.push('LD');
  out.push('NDV');
  if (h.signer) out.push('NKY');
  if (has('legal.advice')) out.push('PCTP');
  else if (has('legal.review') || has('legal.templates') || has('legal.records')) out.push('PCCV');
  if (h.systemAdmin || has('system.positions')) out.push('QTHT');
  return out;
}

/** 'all' = every signed-in person; a role list = only those roles. */
type Who = 'all' | LegalRole[];
const PC: LegalRole[] = ['PCCV', 'PCTP'];
const LEAD: LegalRole[] = ['LD', 'PCCV', 'PCTP'];

interface Group { subsystem: string; name: string; X?: Who; N?: Who; K?: Who; D?: Who }

// One row per screen family; X/N/K/D follow the @Need of its controller and the steps of its approval rule.
const GROUPS: Group[] = [
  { subsystem: 'CM', name: 'Việc của tôi, giao việc', X: 'all', N: 'all' },
  { subsystem: 'CM', name: 'Trợ lý pháp lý AI', X: 'all', N: 'all' },
  { subsystem: 'CM', name: 'Hồ sơ, phiên bản, tệp', X: 'all', N: PC },
  { subsystem: 'CM', name: 'Cảnh báo, thông báo', X: 'all' },
  { subsystem: 'HT', name: 'Tài khoản, phân vai', X: ['QTHT', 'PCTP'], N: ['QTHT'] },
  { subsystem: 'HT', name: 'Ma trận quyền', X: ['QTHT', 'PCTP'] },
  { subsystem: 'HT', name: 'Cấu hình theo dõi, nhận diện & sổ số', X: PC, N: PC, D: ['PCTP'] },
  { subsystem: 'P01', name: 'Thu thập, xác minh văn bản mới', X: LEAD, N: PC, K: PC },
  { subsystem: 'P01', name: 'Tra cứu pháp luật', X: 'all', N: PC, K: PC },
  { subsystem: 'P01', name: 'Bản tin pháp luật', X: 'all', N: PC, D: ['PCTP'] },
  { subsystem: 'P01', name: 'Dự thảo văn bản, góp ý', X: LEAD, N: PC, K: ['PCTP'] },
  { subsystem: 'P02', name: 'Soạn văn bản nội bộ', X: 'all', N: 'all', K: PC },
  { subsystem: 'P02', name: 'Kiểm duyệt, phát hành văn bản', X: LEAD, K: PC, D: ['PCTP', 'NKY'] },
  { subsystem: 'P02', name: 'Kho văn bản đã phát hành, thống kê', X: 'all' },
  { subsystem: 'P03', name: 'Yêu cầu tư vấn, thư tư vấn', X: 'all', N: 'all', K: PC, D: ['PCTP'] },
  { subsystem: 'P03', name: 'Thẩm định hợp đồng', X: 'all', N: 'all', K: PC, D: ['PCTP', 'LD'] },
  { subsystem: 'P03', name: 'Kho tình huống & điều khoản', X: 'all', N: PC, D: ['PCTP'] },
  { subsystem: 'P03', name: 'Kho mẫu hợp đồng, soạn từ mẫu', X: 'all', N: PC, D: ['PCTP', 'LD'] },
  { subsystem: 'P04', name: 'Hồ sơ pháp nhân, thay đổi ĐKDN', X: LEAD, N: PC, K: PC, D: ['PCTP', 'LD'] },
  { subsystem: 'P04', name: 'Ủy quyền, người ký', X: [...LEAD, 'NKY'], N: PC, K: ['PCTP'] },
  { subsystem: 'P04', name: 'Giấy phép & điều kiện', X: LEAD, N: PC, K: PC },
  { subsystem: 'P05', name: 'Nghĩa vụ, kỳ tuân thủ', X: LEAD, N: PC, K: ['PCTP'] },
  { subsystem: 'P05', name: 'Nộp hồ sơ tuân thủ', X: 'all', N: 'all', K: PC },
  { subsystem: 'P05', name: 'Vụ việc, tranh chấp', X: LEAD, N: PC, D: ['PCTP', 'LD'] },
  { subsystem: 'P05', name: 'Dữ liệu cá nhân, phần mềm, AI', X: LEAD, N: PC, K: ['PCTP'] },
  { subsystem: 'P05', name: 'Thẻ rủi ro pháp lý', X: LEAD, N: PC, D: ['PCTP'] },
  { subsystem: 'P06', name: 'Bảng điều hành, cảnh báo liên thông', X: LEAD, N: PC },
  { subsystem: 'P06', name: 'Báo cáo điều hành', X: LEAD, N: PC, D: ['PCTP', 'LD'] },
  { subsystem: 'P06', name: 'Chất lượng dữ liệu', X: LEAD, N: PC },
];

const holds = (who: Who | undefined, role: LegalRole) => !!who && (who === 'all' || who.includes(role));

/** The matrix in the shape of the Khối's screen: groups in order, and per role and group its letters (X, N, K, D). */
export function legalMatrix() {
  const rights: { role: LegalRole; group: string; letters: string }[] = [];
  for (const [i, g] of GROUPS.entries()) {
    for (const r of LEGAL_ROLES) {
      const letters = (['X', 'N', 'K', 'D'] as const).filter((k) => holds(g[k], r.code)).join('');
      if (letters) rights.push({ role: r.code, group: `G${i}`, letters });
    }
  }
  return { roles: LEGAL_ROLES, groups: GROUPS.map((g, i) => ({ code: `G${i}`, name: g.name, subsystem: g.subsystem })), rights };
}
