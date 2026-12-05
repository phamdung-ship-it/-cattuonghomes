import type { Tone } from '@home/ui';

export type StepStatus = 'TODO' | 'PREPARING' | 'FILED' | 'DONE' | 'SKIPPED';
export type ItemState = 'HAVE' | 'OVERDUE' | 'TODAY' | 'SOON' | 'MISSING';
export type ItemKind = 'DRAFT' | 'INPUT' | 'RESULT';
export type ExtStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

export interface Step {
  id: string; seq: string | null; name: string; phase: string; sheet: string | null; section: string | null; sortOrder: number; status: StepStatus;
  agency: string; owner: string | null; ownerPosition: string | null; procedureCode: string | null; prepDays: number; procDays: number; workdays: boolean; fixed: boolean; note: string;
  planStart: string | null; planSubmit: string | null; planEnd: string | null; baselineStart: string | null; baselineEnd: string | null;
  actualStart: string | null; actualSubmit: string | null; actualEnd: string | null;
  issueKind: string | null; issueText: string; issueSince: string | null; deps: string[];
  open: boolean; reqN: number; reqOk: number; resN: number; resOk: number; overdueN: number; missingN: number; slip: number; late: number; lateKind: 'OVERDUE' | 'SLIPPED' | null;
  ext: { id: string; status: ExtStatus; newDue: string } | null; extWait: number;
}
export type PaperForm = 'ORIGINAL' | 'COPY' | 'PHOTO' | 'SCAN';
/** The columns of their «Danh mục hồ sơ» register: the form a paper is kept in. */
export const PAPER_FORM: Record<PaperForm, string> = { ORIGINAL: 'Bản gốc', COPY: 'Bản sao', PHOTO: 'Photo', SCAN: 'Chỉ có scan' };

export interface Item {
  id: string; stepId: string; kind: ItemKind; name: string; required: boolean; basis: string; source: string; docKind: string | null; notApplicable: boolean;
  refText: string; docNumber: string; issuer: string; issuedOn: string | null; paperForm: PaperForm | null; note: string; done: boolean; doneAt: string | null; doneBy: string | null; dueOn: string | null; supplement: boolean; reason: string; requestedBy: string; startOn: string | null;
  issueKind: string | null; issueText: string; files: { id: string; name: string }[];
  due: string | null; ok: boolean; state: ItemState; late: number; listed: boolean; ext: Step['ext'];
  step: string; seq: string | null; sheet: string | null; section: string | null; stepStatus: StepStatus; planStart: string | null; planEnd: string | null;
}
export interface Extension {
  id: string; stepId: string; itemId: string | null; step: string; item: string | null; oldDue: string | null; newDue: string; approvedDue: string | null; reason: string; status: ExtStatus;
  requestedAt: string; requester: string | null; decisionNote: string; canDecide: boolean; canWithdraw: boolean;
}
export interface Plan { today: string; steps: Step[]; items: Item[]; extensions: Extension[]; canEdit: boolean; canApprove: boolean; locks: { at: string; by: string | null; steps: number; finish: string | null }[] }

export const PHASES = [
  { value: 'GD1', label: 'Hình thành dự án' },
  { value: 'GD2', label: 'Đất đai – GPMB' },
  { value: 'GD3', label: 'Chuẩn bị đầu tư xây dựng' },
  { value: 'GD4', label: 'Thực hiện đầu tư' },
  { value: 'GD5', label: 'Kinh doanh NOXH' },
  { value: 'GD6', label: 'Hoàn thành – bàn giao – vận hành' },
  { value: 'GD7', label: 'Quản trị chung' },
];
export const STEP_STATUS: Record<StepStatus, { label: string; tone: Tone }> = {
  TODO: { label: 'Chưa làm', tone: 'neutral' },
  PREPARING: { label: 'Đang chuẩn bị hồ sơ', tone: 'info' },
  FILED: { label: 'Đã nộp, chờ kết quả', tone: 'warning' },
  DONE: { label: 'Hoàn thành', tone: 'success' },
  SKIPPED: { label: 'Không thực hiện', tone: 'neutral' },
};
export const ITEM_STATE: Record<ItemState, { label: string; tone: Tone }> = {
  HAVE: { label: 'Đã có', tone: 'success' }, OVERDUE: { label: 'Quá hạn', tone: 'danger' }, TODAY: { label: 'Hạn hôm nay', tone: 'warning' },
  SOON: { label: 'Sắp đến hạn', tone: 'warning' }, MISSING: { label: 'Còn thiếu', tone: 'neutral' },
};
export const ITEM_KIND: Record<ItemKind, string> = { DRAFT: 'Văn bản cần soạn', INPUT: 'Hồ sơ đầu vào', RESULT: 'Kết quả' };
export const ITEM_SOURCE: Record<string, string> = { RULE: 'Theo quy định', PMO: 'Theo thực tế P.QLDA', USER: 'Người dùng thêm' };
export const EXT_STATUS: Record<ExtStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Từ chối', tone: 'danger' }, WITHDRAWN: { label: 'Đã rút', tone: 'neutral' },
};
export const ISSUE_KINDS = [
  { value: 'HO_SO', label: 'Hồ sơ chưa đủ / chưa đạt' }, { value: 'CO_QUAN', label: 'Chờ cơ quan giải quyết' }, { value: 'BO_SUNG', label: 'Cơ quan yêu cầu bổ sung, sửa đổi' },
  { value: 'QUY_DINH', label: 'Vướng quy định / chưa rõ thẩm quyền' }, { value: 'GPMB', label: 'Bồi thường, GPMB (người dân)' }, { value: 'TAI_CHINH', label: 'Tài chính, nghĩa vụ nộp tiền' },
  { value: 'NOI_BO', label: 'Phối hợp nội bộ, chờ phê duyệt' }, { value: 'KY_THUAT', label: 'Thiết kế, kỹ thuật' }, { value: 'KHAC', label: 'Khác' },
];
export const issueLabel = (k: string | null) => ISSUE_KINDS.find((x) => x.value === k)?.label ?? 'Khác';
export const DOC_KINDS = [
  { value: 'CONG_VAN', label: 'Công văn' }, { value: 'TO_TRINH', label: 'Tờ trình' }, { value: 'DON', label: 'Đơn đề nghị' }, { value: 'QUYET_DINH', label: 'Quyết định' },
  { value: 'THONG_BAO', label: 'Thông báo' }, { value: 'BIEN_BAN', label: 'Biên bản' }, { value: 'BAO_CAO', label: 'Báo cáo' }, { value: 'KE_HOACH', label: 'Kế hoạch' },
  { value: 'HOP_DONG', label: 'Hợp đồng' }, { value: 'GIAY_MOI', label: 'Giấy mời' }, { value: 'KHAC', label: 'Văn bản khác' },
];

const PART: Record<string, string> = { GPMB: 'Giải phóng mặt bằng', DTXD: 'Đầu tư xây dựng' };
/** «GPMB · I. Bồi thường…» → «GPMB». */
export const partOf = (sheet: string | null | undefined) => String(sheet || 'Khác').split(' · ')[0] ?? 'Khác';
export const stageOf = (sheet: string | null | undefined) => String(sheet || '').split(' · ').slice(1).join(' · ');
export const partName = (k: string) => (PART[k] ? `${k} – ${PART[k]}` : k);
export const sheetTitle = (sheet: string | null | undefined) => (sheet ? [partName(partOf(sheet)), stageOf(sheet)].filter(Boolean).join(' · ') : 'Công việc khác');

const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const plusDays = (d: string, n: number) => new Date(utc(d) + n * 864e5).toISOString().slice(0, 10);
export const dm = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
const WEEKDAY = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export const weekday = (d: string) => WEEKDAY[new Date(utc(d)).getUTCDay()] ?? '';

/** Overdue in the wide sense: past its planned result, or a required paper is past due. */
export const isLate = (s: Step) => s.open && s.late > 0 && s.lateKind === 'OVERDUE';
export const anyLate = (s: Step) => isLate(s) || (s.open && s.overdueN > 0);
export const isActive = (s: Pick<Step, 'status'>) => s.status === 'PREPARING' || s.status === 'FILED';
export const slipped = (s: Step) => s.open && s.lateKind === 'SLIPPED' && s.late > 0;
export const lateText = (s: Pick<Step, 'lateKind' | 'late' | 'slip'>) => (s.lateKind === 'OVERDUE' ? `Quá hạn ${s.late} ngày` : `Chậm ${Math.max(s.late, s.slip)} ngày so với gốc`);

export function planStats(steps: readonly Step[]) {
  const L = steps.filter((s) => s.status !== 'SKIPPED');
  const finish = L.map((s) => s.planEnd).filter((x): x is string => !!x).sort().at(-1) ?? null;
  const done = L.filter((s) => s.status === 'DONE');
  return {
    total: L.length, done, active: L.filter(isActive), late: L.filter(anyLate), todo: L.filter((s) => s.status === 'TODO' && !anyLate(s)),
    finish, last: L.filter((s) => !!finish && s.planEnd === finish), pct: L.length ? Math.round((done.length / L.length) * 100) : 0,
  };
}

/** «Theo giai đoạn»: by part and section, in the plan's order. */
export function bySection(steps: readonly Step[], showSkipped: boolean) {
  const out: { key: string; sheet: string | null; section: string; steps: Step[] }[] = [];
  for (const s of steps) {
    if (!showSkipped && s.status === 'SKIPPED') continue;
    const key = `${s.sheet ?? ''}|${s.section ?? ''}`;
    let g = out.find((x) => x.key === key);
    if (!g) out.push((g = { key, sheet: s.sheet, section: s.section ?? 'Công việc', steps: [] }));
    g.steps.push(s);
  }
  return out.map((g) => {
    const L = g.steps.filter((s) => s.status !== 'SKIPPED');
    const done = L.filter((s) => s.status === 'DONE').length;
    return {
      ...g, total: L.length, done, late: L.filter(anyLate).length, active: L.filter(isActive).length,
      from: L.map((s) => s.planStart || s.planEnd).filter((x): x is string => !!x).sort()[0] ?? null,
      to: L.map((s) => s.planEnd).filter((x): x is string => !!x).sort().at(-1) ?? null,
      pct: L.length ? Math.round((done / L.length) * 100) : 100, allDone: L.length > 0 && done === L.length,
    };
  });
}

/** «Theo tháng»: overdue, then each month from this one to the last due date, then the undated (open steps only). */
export function byMonth(steps: readonly Step[], showSkipped: boolean, today: string) {
  const open = steps.filter((s) => (showSkipped || s.status !== 'SKIPPED') && s.open);
  const sorted = (L: Step[]) => [...L].sort((a, b) => (a.planEnd || '9').localeCompare(b.planEnd || '9'));
  const out: { label: string; late: boolean; steps: Step[] }[] = [{ label: 'Quá hạn', late: true, steps: sorted(open.filter(anyLate)) }];
  const dated = open.filter((s) => !anyLate(s) && s.planEnd);
  const last = dated.map((s) => s.planEnd!).sort().at(-1);
  if (last) {
    let [y, m] = [+today.slice(0, 4), +today.slice(5, 7)];
    for (let i = 0; i < 240; i++) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      if (ym > last.slice(0, 7)) break;
      out.push({ label: `Tháng ${ym.slice(5)}/${ym.slice(0, 4)}${ym === today.slice(0, 7) ? ' (tháng này)' : ''}`, late: false, steps: sorted(dated.filter((s) => (s.planStart || s.planEnd!).slice(0, 7) <= ym && s.planEnd!.slice(0, 7) >= ym)) });
      if (++m > 12) { m = 1; y++; }
    }
  }
  out.push({ label: 'Chưa có ngày', late: false, steps: open.filter((s) => !s.planEnd) });
  return out.filter((g) => g.steps.length);
}

/** Calendar entries. k: r overdue · a paper or supplement due · b active step due · n step not started · g done. */
export interface CalEvent { d: string; k: 'r' | 'a' | 'b' | 'n' | 'g'; t: string; sub: string; step: string }
const ORDER = 'rabng';
export function calendarEvents(steps: readonly Step[], items: readonly Item[], today: string): CalEvent[] {
  const E: CalEvent[] = [];
  const byId = new Map(steps.map((s) => [s.id, s]));
  const withStep = new Map<string, Item[]>();
  const own = new Map<string, Item[]>();
  for (const i of items) {
    const s = byId.get(i.stepId);
    if (i.ok || !i.required || !i.due || !s) continue;
    if (!i.supplement && i.due === s.planEnd && s.status !== 'DONE') withStep.set(s.id, [...(withStep.get(s.id) ?? []), i]);
    else { const k = `${i.stepId}|${i.due}|${i.supplement ? 1 : 0}`; own.set(k, [...(own.get(k) ?? []), i]); }
  }
  for (const s of steps) {
    if (s.status === 'SKIPPED') continue;
    const done = s.status === 'DONE';
    const d = done ? s.actualEnd || s.planEnd : s.planEnd;
    if (!d) continue;
    const m = withStep.get(s.id) ?? [];
    E.push({ d, k: done ? 'g' : anyLate(s) || s.planEnd! < today ? 'r' : isActive(s) ? 'b' : 'n', t: `${done ? 'Xong' : 'Hạn xong'}: ${s.name}`,
      sub: [s.seq ? `Bước ${s.seq}` : '', partName(partOf(s.sheet)), m.length ? `còn thiếu ${m.length} hồ sơ` : ''].filter(Boolean).join(' · '), step: s.id });
  }
  for (const L of own.values()) {
    const i = L[0]!;
    E.push({ d: i.due!, k: i.due! < today ? 'r' : 'a', t: `${i.supplement ? 'Hạn bổ sung' : 'Hạn nộp'}: ${L.length > 1 ? `${L.length} hồ sơ` : i.name}`, sub: i.step, step: i.stepId });
  }
  return E.sort((a, b) => a.d.localeCompare(b.d) || ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
}
export const shortTitle = (t: string) => t.replace(/^(Hạn xong|Xong|Hạn nộp|Hạn bổ sung): /, '');
/** The month grid; overdue entries are repeated on today's cell. */
export function monthCells(E: readonly CalEvent[], ym: string, today: string) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const by = new Map<string, (CalEvent & { again?: boolean })[]>();
  for (const e of E) if (e.d.startsWith(ym)) by.set(e.d, [...(by.get(e.d) ?? []), e]);
  if (today.startsWith(ym)) {
    const again = E.filter((e) => e.k === 'r' && e.d < today).map((e) => ({ ...e, again: true, sub: `Quá hạn từ ${dm(e.d)}${e.sub ? ` · ${e.sub}` : ''}` }));
    if (again.length) by.set(today, [...again, ...(by.get(today) ?? [])]);
  }
  return Array.from({ length: days }, (_, i) => { const day = `${ym}-${String(i + 1).padStart(2, '0')}`; return { day, list: by.get(day) ?? [] }; });
}
export const leadBlanks = (ym: string) => (new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).getUTCDay() + 6) % 7;
export const shiftMonth = (ym: string, n: number) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);

/** What a paper's due line says, as the customer's checklist words it. */
export function dueText(i: Item, vnDate: (d: string) => string) {
  if (i.supplement && !i.ok && i.due) return i.state === 'OVERDUE' ? `quá hạn bổ sung ${i.late} ngày` : i.state === 'TODAY' ? 'hạn bổ sung hôm nay' : `hạn bổ sung ${vnDate(i.due)}`;
  if (!i.ok && !i.required) return i.due ? `nếu có · hạn ${vnDate(i.due)}` : 'nếu có';
  if (i.ok) return i.files.length ? `${i.files.length} tệp` : i.refText ? 'có số văn bản' : 'đã có';
  if (!i.due) return 'chưa có hạn';
  if (i.state === 'OVERDUE') return `quá hạn ${i.late} ngày (hạn ${vnDate(i.due)})`;
  if (i.state === 'TODAY') return 'hạn hôm nay';
  return `hạn ${vnDate(i.due)}`;
}
