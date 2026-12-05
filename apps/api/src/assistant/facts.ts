import { vnDay } from '../positions/positions';
import type { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

export interface Fact { kind: string; text: string; href: string }

/**
 * What the model may answer from: the project's records in one line each, every line with the screen it lives on.
 * Contacts and staff files stay out (spec MD-18: personal data is never sent to an AI service).
 */
export async function projectFacts(prisma: PrismaService, project: string): Promise<Fact[]> {
  const today = vnDay(new Date());
  const q = `?project=${project}`;
  const [p, lots, milestones, contracts, late, ncrs, risks, budget, legal] = await Promise.all([
    prisma.project.findUnique({ where: { code: project }, select: { name: true, displayName: true, totalInvestment: true, stage: true } }),
    prisma.lot.findMany({ where: { projectCode: project }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true, startOrderedOn: true } }),
    prisma.scheduleTask.findMany({ where: { projectCode: project, milestone: true }, orderBy: { endsOn: 'asc' }, select: { code: true, name: true, endsOn: true, actualFinish: true } }),
    prisma.contract.findMany({ where: { projectCode: project }, select: { id: true, number: true, name: true, contractor: true, lotCode: true, value: true, appendixValue: true, paid: true, status: true } }),
    prisma.scheduleTask.findMany({ where: { projectCode: project, children: { none: {} }, milestone: false, actualFinish: null, endsOn: { lt: new Date(today) } }, orderBy: { endsOn: 'asc' }, take: 40, select: { id: true, name: true, ownerPosition: true, lotCode: true, endsOn: true } }),
    prisma.inspection.findMany({ where: { projectCode: project, ncrNumber: { not: null }, ncrClosedAt: null }, select: { id: true, ncrNumber: true, lotCode: true, location: true, activity: true, ncrDue: true } }),
    prisma.risk.findMany({ where: { projectCode: project, status: 'OPEN' }, select: { id: true, title: true, level: true } }),
    prisma.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: project }, select: { name: true, amount: true, lotCode: true } }),
    prisma.legalDocument.findMany({ where: { projectCode: project }, select: { title: true, status: true, number: true, issuedOn: true } }),
  ]);
  if (!p) return [];
  const money = (v: { toString(): string } | null | undefined) => (v ? `${Number(v).toLocaleString('vi-VN')} đ` : 'chưa ghi');
  return [
    { kind: 'dự án', text: `${p.displayName ?? p.name}, tổng mức đầu tư ${money(p.totalInvestment)}`, href: `/tong-quan${q}` },
    ...lots.map((l) => ({ kind: 'gói thầu', text: `${l.code} ${l.name}: ${l.startOrderedOn ? `khởi công ${day(l.startOrderedOn)}` : 'chưa khởi công'}`, href: `/tien-do-goi${q}&lot=${l.code}` })),
    ...milestones.map((m) => ({ kind: 'mốc', text: `${m.code ?? ''} ${m.name}: kế hoạch ${day(m.endsOn) ?? 'chưa có'}, ${m.actualFinish ? `đạt ${day(m.actualFinish)}` : 'chưa đạt'}`.trim(), href: `/moc${q}` })),
    ...contracts.map((c) => ({ kind: 'hợp đồng', text: `${c.number ?? 'dự kiến'} ${c.name}, nhà thầu ${c.contractor}${c.lotCode ? `, gói ${c.lotCode}` : ''}, giá trị ${money(Number(c.value) + Number(c.appendixValue ?? 0))}, đã trả ${money(c.paid)}, trạng thái ${c.status}`, href: `/so-hop-dong${q}&contract=${c.id}` })),
    ...late.map((t) => ({ kind: 'việc quá hạn', text: `${t.name}${t.lotCode ? ` (gói ${t.lotCode})` : ''}, vị trí ${t.ownerPosition ?? 'chưa giao'}, hạn ${day(t.endsOn)}`, href: `/ke-hoach${q}&task=${t.id}` })),
    ...ncrs.map((n) => ({ kind: 'phiếu không phù hợp', text: `${n.ncrNumber} gói ${n.lotCode} ${n.location}: ${n.activity}, hạn khắc phục ${day(n.ncrDue) ?? 'chưa có'}`, href: `/nghiem-thu${q}&inspection=${n.id}` })),
    ...risks.map((r) => ({ kind: 'rủi ro', text: `${r.title}, mức ${r.level}`, href: `/rui-ro${q}` })),
    ...budget.map((b) => ({ kind: 'ngân sách', text: `${b.name}${b.lotCode ? ` (gói ${b.lotCode})` : ''}: ${money(b.amount)}`, href: `/ngan-sach${q}` })),
    ...legal.map((d) => ({ kind: 'văn bản pháp lý', text: `${d.title}: ${d.status || 'chưa rõ'}${d.number ? `, số ${d.number}` : ''}${d.issuedOn ? `, ngày ${day(d.issuedOn)}` : ''}`, href: `/van-ban-phap-ly${q}` })),
  ];
}
