import type { Applicability, CheckStep, MissingAction, OriginalCheck, PrismaClient, VoucherLevel } from '../generated/prisma/client';
import { Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';

/** MD-12 voucher kinds, as the Khối's seed S07 lists them. */
export const VOUCHER_TYPES: [string, string][] = [
  ['CT-TMT', 'Thư mời thầu / thư mời chào giá'], ['CT-DXNT', 'Đơn xin nhận thầu, hồ sơ đề xuất, báo giá'], ['CT-BG3', 'Tối thiểu 3 báo giá hoặc bảng so sánh định mức'],
  ['CT-BCDG', 'Báo cáo đánh giá HSĐX của tổ chuyên gia'], ['CT-TTDT', 'Báo cáo thẩm tra dự toán gói thầu độc lập'], ['CT-QDPDTK', 'QĐ phê duyệt thiết kế bản vẽ thi công (phần của gói)'],
  ['CT-QDPDDT', 'QĐ phê duyệt dự toán gói thầu'], ['CT-QDCDT', 'QĐ chỉ định thầu / QĐ phê duyệt kết quả lựa chọn nhà thầu'], ['CT-NQBLQ', 'Nghị quyết chấp thuận giao dịch với bên liên quan'],
  ['CT-BBTT', 'Biên bản thương thảo hợp đồng'], ['CT-HD', 'Hợp đồng đã ký'], ['CT-PLHD', 'Phụ lục hợp đồng (phát sinh, điều chỉnh)'], ['CT-BLTH', 'Bảo lãnh thực hiện hợp đồng'],
  ['CT-BLTU', 'Bảo lãnh tạm ứng'], ['CT-BHCT', 'Hợp đồng/đơn bảo hiểm công trình'], ['CT-DNTU', 'Giấy đề nghị tạm ứng'],
  ['CT-BBNT', 'Biên bản nghiệm thu / bảng xác định giá trị khối lượng hoàn thành của đợt'], ['CT-DNTT', 'Đề nghị thanh toán (kèm bảng tính giá trị, giảm trừ tạm ứng, giữ lại)'],
  ['CT-HDON', 'Hóa đơn GTGT'], ['CT-BBNTHT', 'Biên bản nghiệm thu hoàn thành hợp đồng/hạng mục'], ['CT-HSHC', 'Hồ sơ hoàn công'], ['CT-HSQT', 'Hồ sơ quyết toán hợp đồng (A-B)'],
  ['CT-BBTL', 'Biên bản thanh lý hợp đồng'],
];

type Line = [voucher: string, level: 'B' | 'DK', condition: string, onMissing: 'CHAN' | 'CANH_BAO'];
const STEP_SETS: Record<string, { forWorks: boolean; step: CheckStep; lines: Line[] }> = {
  'BCT-TV-TRUOCKY': { forWorks: false, step: 'BEFORE_SIGNING', lines: [
    ['CT-TMT', 'DK', 'Hình thức chỉ định thầu, chào giá cạnh tranh, đấu thầu rộng rãi', 'CHAN'], ['CT-DXNT', 'B', '', 'CHAN'],
    ['CT-BG3', 'DK', 'Hình thức chào giá cạnh tranh, hoặc nhà thầu có cờ bên liên quan', 'CHAN'], ['CT-QDCDT', 'B', '', 'CHAN'],
    ['CT-NQBLQ', 'DK', 'Nhà thầu có cờ bên liên quan', 'CHAN'], ['CT-BBTT', 'B', '', 'CHAN']] },
  'BCT-TV-TAMUNG': { forWorks: false, step: 'ADVANCE', lines: [['CT-HD', 'B', '', 'CHAN'], ['CT-DNTU', 'B', '', 'CHAN'], ['CT-BLTU', 'DK', 'HĐ có điều khoản bảo lãnh tạm ứng', 'CHAN']] },
  'BCT-TV-THANHTOAN': { forWorks: false, step: 'PAYMENT', lines: [['CT-BBNT', 'B', '', 'CHAN'], ['CT-DNTT', 'B', '', 'CHAN'], ['CT-HDON', 'B', '', 'CHAN'], ['CT-PLHD', 'DK', 'Đợt có khối lượng phát sinh ngoài HĐ', 'CHAN']] },
  // Not in S07: the Khối's catalogue has no set for «Nghiệm thu kỳ», so A3 runs on these, warnings only (inventory §2.4 A3).
  'BCT-TV-NGHIEMTHU': { forWorks: false, step: 'ACCEPTANCE', lines: [['CT-BBNT', 'B', '', 'CANH_BAO'], ['CT-HDON', 'B', '', 'CANH_BAO'], ['CT-PLHD', 'DK', 'Kỳ có phần phát sinh', 'CANH_BAO']] },
  'BCT-TV-QUYETTOAN': { forWorks: false, step: 'SETTLEMENT', lines: [['CT-BBNTHT', 'B', '', 'CANH_BAO'], ['CT-HSQT', 'B', '', 'CANH_BAO'], ['CT-HDON', 'B', 'Hóa đơn cho phần giá trị còn lại', 'CANH_BAO']] },
  'BCT-TV-THANHLY': { forWorks: false, step: 'LIQUIDATION', lines: [['CT-HSQT', 'B', '', 'CANH_BAO'], ['CT-BBTL', 'B', '', 'CANH_BAO']] },
  'BCT-TC-TRUOCKY': { forWorks: true, step: 'BEFORE_SIGNING', lines: [
    ['CT-QDPDTK', 'B', '', 'CHAN'], ['CT-QDPDDT', 'B', '', 'CHAN'], ['CT-TMT', 'DK', 'Hình thức chỉ định thầu, chào giá cạnh tranh, đấu thầu rộng rãi', 'CHAN'], ['CT-DXNT', 'B', '', 'CHAN'],
    ['CT-BG3', 'DK', 'Hình thức chào giá cạnh tranh, hoặc nhà thầu có cờ bên liên quan', 'CHAN'], ['CT-BCDG', 'DK', 'Hình thức đấu thầu rộng rãi hoặc chào giá cạnh tranh', 'CHAN'],
    ['CT-TTDT', 'DK', 'Nhà thầu có cờ bên liên quan', 'CHAN'], ['CT-NQBLQ', 'DK', 'Nhà thầu có cờ bên liên quan', 'CHAN'], ['CT-QDCDT', 'B', '', 'CHAN'], ['CT-BBTT', 'B', '', 'CHAN']] },
  'BCT-TC-TAMUNG': { forWorks: true, step: 'ADVANCE', lines: [['CT-HD', 'B', '', 'CHAN'], ['CT-BLTH', 'DK', 'HĐ có điều khoản bảo đảm thực hiện', 'CHAN'], ['CT-DNTU', 'B', '', 'CHAN'], ['CT-BLTU', 'DK', 'HĐ có điều khoản bảo lãnh tạm ứng', 'CHAN']] },
  'BCT-TC-THANHTOAN': { forWorks: true, step: 'PAYMENT', lines: [
    ['CT-BBNT', 'B', 'Khối lượng thực tế nghiệm thu (hình thức giá đơn giá)', 'CHAN'], ['CT-DNTT', 'B', '', 'CHAN'], ['CT-HDON', 'B', '', 'CHAN'],
    ['CT-PLHD', 'DK', 'Đợt có khối lượng phát sinh', 'CHAN'], ['CT-BHCT', 'DK', 'Công trình chung cư từ cấp II (còn hiệu lực tại đợt thanh toán)', 'CHAN']] },
  'BCT-TC-NGHIEMTHU': { forWorks: true, step: 'ACCEPTANCE', lines: [['CT-BBNT', 'B', '', 'CANH_BAO'], ['CT-HDON', 'B', '', 'CANH_BAO'], ['CT-PLHD', 'DK', 'Kỳ có phần phát sinh', 'CANH_BAO']] },
  'BCT-TC-QUYETTOAN': { forWorks: true, step: 'SETTLEMENT', lines: [['CT-BBNTHT', 'B', '', 'CANH_BAO'], ['CT-HSHC', 'B', '', 'CANH_BAO'], ['CT-HSQT', 'B', '', 'CANH_BAO'], ['CT-HDON', 'B', 'Hóa đơn phần còn lại', 'CANH_BAO']] },
  'BCT-TC-THANHLY': { forWorks: true, step: 'LIQUIDATION', lines: [['CT-HSQT', 'B', '', 'CANH_BAO'], ['CT-BBTL', 'B', '', 'CANH_BAO']] },
};
export const STEP_CODE: Record<CheckStep, string> = { BEFORE_SIGNING: 'TRUOCKY', ADVANCE: 'TAMUNG', PAYMENT: 'THANHTOAN', ACCEPTANCE: 'NGHIEMTHU', SETTLEMENT: 'QUYETTOAN', LIQUIDATION: 'THANHLY' };
export const STEP_LABEL: Record<CheckStep, string> = { BEFORE_SIGNING: 'Trước ký', ADVANCE: 'Tạm ứng', PAYMENT: 'Thanh toán', ACCEPTANCE: 'Nghiệm thu kỳ', SETTLEMENT: 'Quyết toán', LIQUIDATION: 'Thanh lý' };
export const setCodeOf = (forWorks: boolean, step: CheckStep) => `BCT-${forWorks ? 'TC' : 'TV'}-${STEP_CODE[step]}`;

/** Every server gets the catalogue; the Khối edits nothing here yet, so a rerun only adds what is missing. */
export async function seedVouchers(prisma: PrismaClient): Promise<void> {
  await prisma.voucherType.createMany({ data: VOUCHER_TYPES.map(([code, name], sortOrder) => ({ code, name, sortOrder })), skipDuplicates: true });
  let order = 0;
  await prisma.voucherSetItem.createMany({
    skipDuplicates: true,
    data: Object.entries(STEP_SETS).flatMap(([setCode, s]) => s.lines.map(([voucherCode, level, condition, onMissing]) => ({
      setCode, forWorks: s.forWorks, step: s.step, voucherCode, level: level === 'B' ? 'REQUIRED' as const : 'CONDITIONAL' as const, condition, onMissing: onMissing === 'CHAN' ? 'BLOCK' as const : 'WARN' as const, sortOrder: order++,
    }))),
  });
}

export type LineResult = 'MET' | 'MISSING' | 'COPY_FAILED' | 'AWAITING_CONFIRMATION' | 'NOT_APPLICABLE';
export const LINE_LABEL: Record<LineResult, string> = { MET: 'Đạt', MISSING: 'Thiếu', COPY_FAILED: 'Bản lưu không đạt', AWAITING_CONFIRMATION: 'Chờ xác nhận điều kiện', NOT_APPLICABLE: 'Không áp dụng' };

export interface LineInput { level: VoucherLevel; onMissing: MissingAction; applicability: Applicability | null; answered: boolean; originalCheck: OriginalCheck | null; late?: boolean }

/**
 * The customer's `v_check_line_eval`, without the paper-archive and date-order checks we do not keep:
 * a conditional line waits for Pháp chế until confirmed; an answered line fails only when its copy does not match the original.
 */
export function lineResult(l: LineInput): LineResult {
  if (l.level === 'CONDITIONAL' && l.applicability === 'NOT_APPLICABLE') return 'NOT_APPLICABLE';
  if (l.answered) return l.originalCheck === 'MISMATCH' || l.originalCheck === 'NO_ORIGINAL' ? 'COPY_FAILED' : 'MET';
  if (l.level === 'CONDITIONAL' && !l.applicability) return 'AWAITING_CONFIRMATION';
  return 'MISSING';
}

export type CheckResult = 'MET' | 'MISSING' | 'COPY_FAILED' | 'AWAITING_CONFIRMATION';
/** CHAN blocks the next step; VANG warns; KHONG is nothing to do. An old-book check never blocks. */
export type Handling = 'BLOCK' | 'WARN' | 'NONE';
export const TAB_LABEL = { MISSING_BLOCK: 'Thiếu — chặn', MISSING_WARN: 'Thiếu — cảnh báo', AWAITING_CONFIRMATION: 'Chờ xác nhận điều kiện', AWAITING_ORIGINAL: 'Chờ đối chiếu bản gốc', LATE: 'Lập bổ sung', MET: 'Đạt' } as const;
export type Tab = keyof typeof TAB_LABEL;

export function score(lines: LineInput[], historical: boolean) {
  const results = lines.map(lineResult);
  const unmet = lines.filter((_, i) => !['MET', 'NOT_APPLICABLE'].includes(results[i]!));
  const result: CheckResult = results.includes('MISSING') ? 'MISSING' : results.includes('COPY_FAILED') ? 'COPY_FAILED' : results.includes('AWAITING_CONFIRMATION') ? 'AWAITING_CONFIRMATION' : 'MET';
  const blocking = unmet.some((l) => l.onMissing === 'BLOCK');
  const handling: Handling = !unmet.length ? 'NONE' : blocking && !historical ? 'BLOCK' : 'WARN';
  const awaitingOriginal = lines.filter((l, i) => results[i] === 'MET' && l.answered && !l.originalCheck).length;
  const required = lines.filter((_, i) => results[i] !== 'NOT_APPLICABLE').length;
  const tabs: Tab[] = [];
  if (results.some((r, i) => r === 'MISSING' && lines[i]!.onMissing === 'BLOCK')) tabs.push('MISSING_BLOCK');
  if (results.some((r, i) => r === 'MISSING' && lines[i]!.onMissing === 'WARN')) tabs.push('MISSING_WARN');
  if (results.includes('AWAITING_CONFIRMATION')) tabs.push('AWAITING_CONFIRMATION');
  if (awaitingOriginal) tabs.push('AWAITING_ORIGINAL');
  if (lines.some((l) => l.answered && l.late)) tabs.push('LATE');
  if (result === 'MET') tabs.push('MET');
  return {
    result, handling, results, tabs, lineCount: lines.length, unmetCount: unmet.length, missingCount: results.filter((r) => r === 'MISSING').length, awaitingOriginal,
    percent: required ? Math.round(((required - unmet.length) * 100) / required) : 100,
  };
}

/**
 * Raises the checks a project's contracts call for, as the customer's triggers do: before signing for every contract, one per
 * advance, claim and acceptance, settlement once the contract is settled or fully accepted (A4), liquidation once closed.
 * Idempotent: a check exists once per contract, step and object.
 */
export async function ensureChecks(prisma: PrismaClient, project: string): Promise<number> {
  const contracts = await prisma.contract.findMany({
    where: { projectCode: project },
    select: { id: true, kind: true, status: true, settledValue: true, advances: { select: { id: true } }, payments: { select: { id: true } }, acceptances: { select: { id: true, kind: true } }, settlement: { select: { id: true } } },
  });
  const have = new Set((await prisma.documentCheck.findMany({ where: { projectCode: project }, select: { contractId: true, step: true, objectId: true } })).map((c) => `${c.contractId}|${c.step}|${c.objectId}`));
  const items = await prisma.voucherSetItem.findMany({ orderBy: { sortOrder: 'asc' } });
  const want: { contractId: string; step: CheckStep; objectKind: string; objectId: string; forWorks: boolean; historical: boolean }[] = [];
  for (const c of contracts) {
    const forWorks = c.kind === 'CONSTRUCTION';
    // A contract already signed when its check is raised cannot be stopped from signing: what is missing only warns.
    const add = (step: CheckStep, objectKind: string, objectId: string) => { if (!have.has(`${c.id}|${step}|${objectId}`)) want.push({ contractId: c.id, step, objectKind, objectId, forWorks, historical: step === 'BEFORE_SIGNING' && c.status !== 'DRAFT' }); };
    add('BEFORE_SIGNING', 'contract', c.id);
    c.advances.forEach((a) => add('ADVANCE', 'advance', a.id));
    c.payments.forEach((p) => add('PAYMENT', 'claim', p.id));
    c.acceptances.forEach((a) => add('ACCEPTANCE', 'acceptance', a.id));
    if (c.settlement || c.settledValue !== null || c.acceptances.some((a) => a.kind === 'COMPLETION') || c.status === 'CLOSED') add('SETTLEMENT', c.settlement ? 'settlement' : 'contract', c.settlement?.id ?? c.id);
    if (c.status === 'CLOSED') add('LIQUIDATION', 'contract', c.id);
  }
  if (!want.length) return 0;
  for (const w of want) {
    const setCode = setCodeOf(w.forWorks, w.step);
    const lines = items.filter((i) => i.setCode === setCode);
    if (!lines.length) continue;
    await prisma.documentCheck.create({
      data: {
        code: `KCT-${project}-${STEP_CODE[w.step]}-${w.objectId.slice(0, 8).toUpperCase()}`, projectCode: project, contractId: w.contractId, step: w.step, objectKind: w.objectKind, objectId: w.objectId, setCode, historical: w.historical,
        lines: { create: lines.map((l) => ({ voucherCode: l.voucherCode, level: l.level, onMissing: l.onMissing, condition: l.condition, sortOrder: l.sortOrder })) },
      },
    }).catch((e) => {
      // Two screens opened together may raise the same check; the second one loses the race and that is fine.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    });
  }
  return want.length;
}

export const lineInput = (l: { level: VoucherLevel; onMissing: MissingAction; applicability: Applicability | null; fileId: string | null; documentRef: string | null; originalCheck: OriginalCheck | null }, late = false): LineInput => ({
  level: l.level, onMissing: l.onMissing, applicability: l.applicability, answered: !!(l.fileId || l.documentRef), originalCheck: l.originalCheck, late,
});

export interface LateRule { start: string | null; maxDays: number; workdays: (from: string, to: string) => number }

/**
 * The customer's «Lập bổ sung» (ENT-CM-12 #19, information only): a paper before signing dated after the contract was signed,
 * or attached more than TS-T4-LAP-BO-SUNG-NGAY-LV working days after its own date. Papers dated before control started are history.
 */
export function isLate(l: { voucherCode: string; documentOn: Date | null; attachedAt: Date | null }, step: CheckStep, signedOn: string | null, r: LateRule): boolean {
  const on = l.documentOn ? l.documentOn.toISOString().slice(0, 10) : null;
  if (!on || (r.start && on < r.start)) return false;
  if (step === 'BEFORE_SIGNING' && l.voucherCode !== 'CT-HD' && signedOn && on > signedOn) return true;
  if (!l.attachedAt) return false;
  const attached = vnDay(l.attachedAt);
  return r.workdays(on, attached) > r.maxDays;
}

