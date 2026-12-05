import type { Prisma, PrismaClient, ScheduleTrack } from '../generated/prisma/client';

export const TRACKS: ScheduleTrack[] = ['MANAGEMENT', 'LEGAL', 'DESIGN', 'TENDER', 'CONSTRUCTION', 'SALES', 'HANDOVER'];

interface Line {
  name: string;
  /** Working days a step usually takes (Monday to Saturday); 0 for a milestone. */
  days: number;
  /** Lines it waits for, by name. */
  after?: string[];
  milestone?: boolean;
}

export const KHOI_CONG = 'Khởi công';
export const TKBVTC = 'Thiết kế bản vẽ thi công';
const GPXD = 'Giấy phép xây dựng';
export const NGHIEM_THU = 'Nghiệm thu hoàn thành đưa vào sử dụng';

/**
 * The starting lines of a new master plan, from Phụ lục H: PM-02's procedure library (chủ trương,
 * 1/500, giao đất, định giá đất, GPXD, điều kiện bán hàng, sổ đỏ), PM-04's site clearance, PM-07's
 * design stages, QT-DA-08's handover. Tendering and construction lines are made from the project's
 * own lots and works instead. The durations only seed «Xếp lịch dự kiến» until the Khối's own
 * master plan replaces them; every line can be renamed, re-dated or removed afterwards.
 */
export const TEMPLATE: { track: ScheduleTrack; owner: string; lines: Line[] }[] = [
  { track: 'LEGAL', owner: 'HOME-PMO-02', lines: [
    { name: 'Chấp thuận chủ trương đầu tư', days: 75 },
    { name: 'Quy hoạch chi tiết 1/500', days: 75, after: ['Chấp thuận chủ trương đầu tư'] },
    { name: 'Bồi thường, giải phóng mặt bằng', days: 150, after: ['Quy hoạch chi tiết 1/500'] },
    { name: 'Giao đất, cho thuê đất', days: 50, after: ['Bồi thường, giải phóng mặt bằng'] },
    { name: 'Định giá đất, nộp tiền sử dụng đất', days: 75, after: ['Giao đất, cho thuê đất'] },
    { name: GPXD, days: 50, after: ['Giao đất, cho thuê đất', 'Thiết kế kỹ thuật'] },
    { name: 'Đủ điều kiện bán nhà ở hình thành trong tương lai', days: 0, after: [KHOI_CONG, 'Định giá đất, nộp tiền sử dụng đất'], milestone: true },
    { name: 'Cấp giấy chứng nhận (sổ đỏ) cho khách hàng', days: 150, after: ['Bàn giao căn hộ cho khách hàng'] },
  ] },
  { track: 'DESIGN', owner: 'HOME-PMO-03', lines: [
    { name: 'Thiết kế cơ sở', days: 50, after: ['Quy hoạch chi tiết 1/500'] },
    { name: 'Thiết kế kỹ thuật', days: 50, after: ['Thiết kế cơ sở'] },
    { name: TKBVTC, days: 50, after: ['Thiết kế kỹ thuật'] },
  ] },
  { track: 'CONSTRUCTION', owner: 'HOME-PMO-05', lines: [{ name: KHOI_CONG, days: 0, after: [GPXD], milestone: true }] },
  { track: 'SALES', owner: 'HOME-SAL-01', lines: [
    { name: 'Mở bán', days: 0, after: ['Đủ điều kiện bán nhà ở hình thành trong tương lai'], milestone: true },
    { name: 'Bán hàng, ký hợp đồng mua bán', days: 300, after: ['Mở bán'] },
  ] },
  { track: 'HANDOVER', owner: 'HOME-PMO-01', lines: [
    { name: NGHIEM_THU, days: 0, milestone: true },
    { name: 'Bàn giao căn hộ cho khách hàng', days: 75, after: [NGHIEM_THU] },
  ] },
];

/** One line of a project template as stored: `key` is unique in the template and is what `after` and `parent` name. */
export interface TemplateLine {
  key: string;
  name: string;
  track: ScheduleTrack;
  owner: string | null;
  /** Working days; empty when the line spans `startMonth`..`endMonth` instead. */
  days: number | null;
  startMonth: number | null;
  endMonth: number | null;
  after: string[];
  milestone: boolean;
  lot: string | null;
  parent: string | null;
  condition: string | null;
}
export interface TemplateLot { code: string; name: string; scope: string; startMonth: number; endMonth: number; marks?: { month: number; label: string }[] }

export const DEFAULT_TEMPLATE = { code: 'social-housing-high-rise', name: 'Nhà ở xã hội cao tầng kèm hạ tầng', months: 36 };

/** The delivered template as editable lines; keys are the names, as the template links by name. */
export const defaultLines = (): TemplateLine[] => TEMPLATE.flatMap((t) => t.lines.map((l) => ({
  key: l.name, name: l.name, track: t.track, owner: t.owner, days: l.days, startMonth: null, endMonth: null, after: l.after ?? [], milestone: !!l.milestone, lot: null, parent: null, condition: null,
})));

/** The delivered template exists as a row, so it is listed and edited like any other. */
export async function seedTemplates(prisma: PrismaClient) {
  await prisma.projectTemplate.upsert({
    where: { code: DEFAULT_TEMPLATE.code },
    create: { ...DEFAULT_TEMPLATE, lines: defaultLines() as unknown as Prisma.InputJsonValue, source: 'Khuôn chuẩn của hệ thống' },
    update: {},
  });
}

export const TENDER_OWNER = 'HOME-PMO-04';
export const CONSTRUCTION_OWNER = 'HOME-PMO-05';
const TENDER_DAYS = 40;
const BUILD_DAYS = 460;

interface Row {
  id: string;
  name: string;
  track: ScheduleTrack;
  parentId: string | null;
  packageCode: string | null;
  lotCode: string | null;
  workCode: string | null;
  milestone: boolean;
}

/** The lines a lot brings into the plan: its tender, then its own start, which the start order reaches. */
export function lotLines(lot: { code: string; name: string }) {
  return [
    { track: 'TENDER' as const, name: `Lựa chọn nhà thầu: ${lot.code} · ${lot.name}`, lotCode: lot.code, milestone: false, ownerPosition: TENDER_OWNER },
    { track: 'CONSTRUCTION' as const, name: `${KHOI_CONG} ${lot.code}`, lotCode: lot.code, milestone: true, ownerPosition: CONSTRUCTION_OWNER },
  ];
}
const isLotStart = (r: Row) => r.milestone && !!r.lotCode && r.name.startsWith(KHOI_CONG);

/**
 * How long each line of a plan usually takes and what it waits for, read off the template: tenders
 * after the shop drawings, each lot's start after the permit and its own tender, «Khởi công» after the
 * permit and every tender, each building after «Khởi công», handover after the last building. Lines the template does not know get nothing.
 */
export function standardSteps(rows: Row[], lines: TemplateLine[] = defaultLines()): Map<string, { days: number; after: string[] }> {
  const byName = new Map(rows.filter((r) => !r.parentId).map((r) => [r.name, r.id]));
  const ids = (names: string[]) => names.map((n) => byName.get(n)).filter((id): id is string => !!id);
  const parents = new Set(rows.map((r) => r.parentId).filter(Boolean));
  const tenderRows = rows.filter((r) => r.track === 'TENDER' && (r.packageCode || r.lotCode));
  const tenders = tenderRows.map((r) => r.id);
  const buildings = rows.filter((r) => r.track === 'CONSTRUCTION' && (r.workCode || r.parentId) && !parents.has(r.id)).map((r) => r.id);
  const out = new Map<string, { days: number; after: string[] }>();
  const nameOf = new Map(lines.map((l) => [l.key, l.name]));
  for (const l of lines) {
    const id = byName.get(l.name);
    if (!id || l.days === null) continue;
    const after = ids(l.after.map((k) => nameOf.get(k) ?? k));
    if (l.name === KHOI_CONG) after.push(...tenders);
    if (l.name === NGHIEM_THU) after.push(...buildings);
    out.set(id, { days: l.days, after });
  }
  const tkbvtc = ids([TKBVTC]);
  const start = ids([KHOI_CONG]);
  for (const id of tenders) out.set(id, { days: TENDER_DAYS, after: tkbvtc });
  for (const id of buildings) out.set(id, { days: BUILD_DAYS, after: start });
  const permit = ids([GPXD]);
  for (const r of rows.filter(isLotStart)) out.set(r.id, { days: 0, after: [...permit, ...tenderRows.filter((t) => t.lotCode === r.lotCode).map((t) => t.id)] });
  return out;
}
