import type { PrismaService } from '../prisma.service';

export const METHODS = ['ONSITE', 'REMOTE', 'BOTH'] as const;
export const METHOD_LABEL: Record<string, string> = { ONSITE: 'Tại chỗ', REMOTE: 'Từ xa', BOTH: 'Tại chỗ kết hợp từ xa' };

/** What a check's plan states, dates as `YYYY-MM-DD`: a saved check or the form before saving. */
export interface PlanFields {
  title: string; adHoc?: boolean; itemId?: string | null; area?: string; scope?: string; unitSeat?: string | null; projectCode?: string | null;
  startOn: string | null; endOn: string | null; purpose?: string; basis?: string; method?: string; dataFrom?: string | null; dataTo?: string | null;
  leaderId?: string | null; memberIds?: string[]; relatedSeats?: string[]; requestedDocs?: string; riskIds?: string[]; note?: string;
}

/** Names behind the codes and ids a plan holds, for the screen, the AI and the Word file. */
export async function planNames(db: PrismaService, f: Pick<PlanFields, 'unitSeat' | 'relatedSeats' | 'leaderId' | 'memberIds' | 'riskIds' | 'itemId'>) {
  const seats = [...(f.unitSeat ? [f.unitSeat] : []), ...(f.relatedSeats ?? [])];
  const people = [...(f.leaderId ? [f.leaderId] : []), ...(f.memberIds ?? [])];
  const [positions, users, risks, item] = await Promise.all([
    db.position.findMany({ where: { code: { in: seats } }, select: { code: true, title: true } }),
    db.user.findMany({ where: { id: { in: people } }, select: { id: true, fullName: true } }),
    db.risk.findMany({ where: { id: { in: f.riskIds ?? [] } }, select: { id: true, title: true } }),
    f.itemId ? db.controlItem.findUnique({ where: { id: f.itemId }, select: { title: true, year: true, quarter: true } }) : null,
  ]);
  const seat = (c: string) => positions.find((p) => p.code === c)?.title ?? c;
  const person = (id: string) => users.find((u) => u.id === id)?.fullName ?? '';
  return {
    unit: f.unitSeat ? seat(f.unitSeat) : null,
    related: (f.relatedSeats ?? []).map(seat),
    leader: f.leaderId ? person(f.leaderId) : null,
    members: (f.memberIds ?? []).map(person).filter(Boolean),
    risks: (f.riskIds ?? []).flatMap((id) => risks.filter((r) => r.id === id).map((r) => r.title)),
    item: item ? `Kế hoạch kiểm soát năm ${item.year} · Quý ${item.quarter} · ${item.title}` : null,
  };
}

const vn = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '…');

/** The plan as label / value lines, empty ones left out; the AI reads them and the Word file prints them when no text was written. */
export function planFacts(f: PlanFields, n: Awaited<ReturnType<typeof planNames>>): [string, string][] {
  const rows: [string, string | null | undefined][] = [
    ['Tên cuộc kiểm tra', f.title],
    ['Loại', f.adHoc ? 'Kiểm tra đột xuất' : `Kiểm tra theo kế hoạch${n.item ? ` (${n.item})` : ''}`],
    ['Hình thức', METHOD_LABEL[f.method ?? 'ONSITE']],
    ['Đơn vị được kiểm tra', n.unit],
    ['Đơn vị, vị trí liên quan', n.related.join('; ')],
    ['Dự án', f.projectCode],
    ['Lĩnh vực', f.area],
    ['Mục đích', f.purpose],
    ['Phạm vi, nội dung kiểm tra', f.scope],
    ['Thời gian kiểm tra', `${vn(f.startOn)} – ${vn(f.endOn)}`],
    ['Kỳ dữ liệu được kiểm tra', f.dataFrom || f.dataTo ? `${vn(f.dataFrom)} – ${vn(f.dataTo)}` : ''],
    ['Trưởng đoàn', n.leader],
    ['Thành viên đoàn', n.members.join('; ')],
    ['Tài liệu đơn vị chuẩn bị', f.requestedDocs],
    ['Rủi ro trọng tâm', n.risks.join('; ')],
    ['Ghi chú', f.note],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]?.trim());
}
