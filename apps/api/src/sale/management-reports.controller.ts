import { BadRequestException, Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { namesOf } from './leads';

type Kind = 'int' | 'money' | 'num' | 'text';
type Row = Record<string, string | number | null>;
interface Report { title: string; cols: { id: string; label: string; kind: Kind }[]; rows: Row[]; sum?: string[] }

const HOUR = 3_600_000;
const LIVE = ['SIGNED', 'LIQUIDATING'] as const;
const TICKET_KIND: Record<string, string> = { REQUEST: 'Yêu cầu', COMPLAINT: 'Khiếu nại', WARRANTY: 'Bảo hành' };
const TICKET_OPEN = ['OPEN', 'IN_PROGRESS', 'ESCALATED'];
const CONTRACT_STATUS: Record<string, string> = { DRAFT: 'Dự thảo', LEGAL_REVIEW: 'Chờ pháp chế', READY: 'Chờ ký', SIGNED: 'Đã ký', LIQUIDATING: 'Đang thanh lý', LIQUIDATED: 'Đã thanh lý', CANCELLED: 'Đã hủy' };
const LEAD_STATUS: [string, string][] = [['NEW', 'Mới'], ['ASSIGNED', 'Đã phân công'], ['CONTACTED', 'Đã liên hệ'], ['QUALIFIED', 'Đủ điều kiện'], ['CONVERTED', 'Đã chốt'], ['LOST', 'Mất']];
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const monthsOf = (from: string, to: string) => {
  const out: string[] = [];
  for (let [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))]; `${y}-${String(m).padStart(2, '0')}` <= to.slice(0, 7); m === 12 ? (y++, (m = 1)) : m++) out.push(`${y}-${String(m).padStart(2, '0')}`);
  return out;
};
const monthEnd = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
const group = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]); return m; };

/** The summary reports of their «Báo cáo quản trị»: one table each, with their column names, over the period picked. */
@Controller('sale/management-report')
export class SaleManagementReportsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get(':kind')
  @Need('sale.reports')
  async report(@Param('kind') kind: string, @Query('from') from?: string, @Query('to') to?: string, @Query('project') project?: string): Promise<Report> {
    const now = new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10);
    const d1 = /^\d{4}-\d{2}-\d{2}$/.test(from ?? '') ? from! : `${now.slice(0, 7)}-01`;
    const d2 = /^\d{4}-\d{2}-\d{2}$/.test(to ?? '') ? to! : monthEnd(now.slice(0, 7));
    if (d1 > d2) throw new BadRequestException('«Từ ngày» sau «Đến ngày».');
    const run = { revenue: this.revenue, cashflow: this.cashflow, docs: this.docs, handover: this.handover, tickets: this.tickets, kpi: this.kpi, funnel: this.funnel, overdue_trend: this.overdueTrend, late_interest: this.lateInterest, commission: this.commission, lead_time: this.leadTime }[kind];
    if (!run) throw new BadRequestException('Loại báo cáo không hợp lệ.');
    return run.call(this, d1, d2, project || undefined, now);
  }

  private async debt(project: string | undefined) {
    return this.prisma.saleContract.findMany({
      where: { status: { in: [...LIVE] }, ...(project && { projectCode: project }) },
      select: { id: true, code: true, contractNo: true, projectCode: true, total: true, signedOn: true, lateRatePerDay: true, graceDays: true, unit: { select: { code: true } }, customer: { select: { name: true } }, installments: { select: { amount: true, paidAmount: true, waived: true, dueOn: true } } },
    });
  }

  private async revenue(d1: string, d2: string, project: string | undefined, now: string): Promise<Report> {
    const ks = await this.debt(project);
    const paid = await this.prisma.saleReceipt.groupBy({ by: ['contractId'], where: { paidOn: { gte: new Date(d1), lte: new Date(d2) }, contractId: { in: ks.map((k) => k.id) } }, _sum: { amount: true } });
    const inPeriod = new Map(paid.map((p) => [p.contractId, Number(p._sum.amount ?? 0)]));
    const rows = [...group(ks, (k) => k.projectCode)].map(([g, xs]) => {
      const inst = xs.flatMap((k) => k.installments);
      const owed = (i: (typeof inst)[number]) => Math.max(0, Number(i.amount) - Number(i.paidAmount) - Number(i.waived));
      return {
        group: g, contracts: xs.length,
        signedP: xs.filter((k) => k.signedOn && day(k.signedOn)! >= d1 && day(k.signedOn)! <= d2).reduce((t, k) => t + Number(k.total), 0),
        total: inst.reduce((t, i) => t + Number(i.amount), 0), paid: inst.reduce((t, i) => t + Number(i.paidAmount), 0), paidP: xs.reduce((t, k) => t + (inPeriod.get(k.id) ?? 0), 0),
        left: inst.reduce((t, i) => t + owed(i), 0), due: inst.filter((i) => day(i.dueOn)! <= now).reduce((t, i) => t + owed(i), 0), overdue: inst.filter((i) => day(i.dueOn)! < now).reduce((t, i) => t + owed(i), 0),
      };
    });
    return { title: 'Báo cáo doanh thu – công nợ', sum: ['signedP', 'total', 'paid', 'paidP', 'left', 'due', 'overdue'], rows, cols: [
      { id: 'group', label: 'Dự án', kind: 'text' }, { id: 'contracts', label: 'Số HĐ hiệu lực', kind: 'int' }, { id: 'signedP', label: 'Doanh số ký trong kỳ', kind: 'money' }, { id: 'total', label: 'Phải thu theo HĐ', kind: 'money' },
      { id: 'paid', label: 'Đã thu lũy kế', kind: 'money' }, { id: 'paidP', label: 'Thu trong kỳ', kind: 'money' }, { id: 'left', label: 'Còn phải thu', kind: 'money' }, { id: 'due', label: 'Nợ đến hạn', kind: 'money' }, { id: 'overdue', label: 'Nợ quá hạn', kind: 'money' },
    ] };
  }

  private async cashflow(d1: string, d2: string, project: string | undefined, now: string): Promise<Report> {
    const months = monthsOf(d1, d2);
    const [lines, receipts, ks] = await Promise.all([
      this.prisma.saleCollectPlanLine.findMany({ where: { plan: { status: 'APPROVED', month: { in: months }, ...(project && { projectCode: project }) } }, select: { expected: true, missReason: true, plan: { select: { month: true } } } }),
      this.prisma.saleReceipt.findMany({ where: { paidOn: { gte: new Date(d1), lte: new Date(d2) }, ...(project && { contract: { projectCode: project } }) }, select: { amount: true, paidOn: true } }),
      this.debt(project),
    ]);
    const forecast = new Map<string, number>();
    for (const k of ks) for (const i of k.installments) {
      const left = Number(i.amount) - Number(i.paidAmount) - Number(i.waived);
      if (left > 0) { const m = (day(i.dueOn)! < now ? now : day(i.dueOn)!).slice(0, 7); forecast.set(m, (forecast.get(m) ?? 0) + left); }
    }
    const rows = months.map((m) => {
      const plan = lines.filter((l) => l.plan.month === m).reduce((t, l) => t + Number(l.expected), 0);
      const actual = receipts.filter((r) => day(r.paidOn)!.startsWith(m)).reduce((t, r) => t + Number(r.amount), 0);
      return { group: `${m.slice(5)}/${m.slice(0, 4)}`, schedule: forecast.get(m) ?? 0, plan, actual, gap: actual - plan, rate: rate(actual, plan), reason: [...new Set(lines.filter((l) => l.plan.month === m && l.missReason).map((l) => l.missReason))].join('; ') };
    });
    return { title: 'Báo cáo dự kiến dòng tiền', sum: ['plan', 'actual', 'gap'], rows, cols: [
      { id: 'group', label: 'Tháng', kind: 'text' }, { id: 'schedule', label: 'Phải thu theo lịch HĐ (còn lại)', kind: 'money' }, { id: 'plan', label: 'Kế hoạch thu (đã duyệt)', kind: 'money' }, { id: 'actual', label: 'Thực thu', kind: 'money' },
      { id: 'gap', label: 'Chênh lệch', kind: 'money' }, { id: 'rate', label: 'Tỷ lệ hoàn thành (%)', kind: 'num' }, { id: 'reason', label: 'Nguyên nhân chưa đạt', kind: 'text' },
    ] };
  }

  private async docs(d1: string, d2: string, project: string | undefined, now: string): Promise<Report> {
    const [files, contracts] = await Promise.all([
      this.prisma.saleNoxhFile.groupBy({ by: ['status', 'sxdResult'], where: project ? { projectCode: project } : {}, _count: true }),
      this.prisma.saleContract.findMany({ where: { ...(project && { projectCode: project }) }, select: { status: true, signedOn: true, createdAt: true, terms: true } }),
    ]);
    const inP = (x: Date | string | null) => !!x && day(x as Date)! >= d1 && day(x as Date)! <= d2;
    const fileInP = await this.prisma.saleNoxhFile.groupBy({ by: ['status', 'sxdResult'], where: { receivedOn: { gte: new Date(d1), lte: new Date(d2) }, ...(project && { projectCode: project }) }, _count: true });
    const rows: Row[] = [
      ...files.map((f) => ({ group: 'Hồ sơ NOXH', status: `${f.status}${f.sxdResult ? ` · ${f.sxdResult}` : ''}`, n: f._count, nP: fileInP.find((x) => x.status === f.status && x.sxdResult === f.sxdResult)?._count ?? 0, late: null })),
      ...[...group(contracts, (c) => c.status)].map(([s, xs]) => ({ group: 'Hợp đồng', status: CONTRACT_STATUS[s] ?? s, n: xs.length, nP: xs.filter((c) => inP(c.signedOn)).length, late: ['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(s) ? xs.filter((c) => { const p = (c.terms as { planSignOn?: string }).planSignOn; return !!p && p < now; }).length : null })),
    ];
    return { title: 'Báo cáo hồ sơ – hợp đồng', rows, cols: [{ id: 'group', label: 'Nhóm', kind: 'text' }, { id: 'status', label: 'Trạng thái', kind: 'text' }, { id: 'n', label: 'Số lượng', kind: 'int' }, { id: 'nP', label: 'Phát sinh trong kỳ', kind: 'int' }, { id: 'late', label: 'Quá hạn dự kiến ký', kind: 'int' }] };
  }

  private async handover(_d1: string, _d2: string, project: string | undefined, now: string): Promise<Report> {
    const hs = await this.prisma.saleHandover.findMany({ where: { contract: { status: { in: [...LIVE] }, ...(project && { projectCode: project }) } }, select: { plannedOn: true, handedOn: true, noticeOn: true } });
    const stage = (h: (typeof hs)[number]) => (h.handedOn ? 'Đã bàn giao' : h.plannedOn ? (day(h.plannedOn)! < now ? 'Đã hẹn, quá hạn' : 'Đã hẹn lịch') : h.noticeOn ? 'Đã báo, chờ hẹn' : 'Chờ thông báo');
    const rows: Row[] = [...group(hs, stage)].map(([s, xs]) => ({ group: 'Bàn giao', status: s, n: xs.length, extra: '' }));
    return { title: 'Báo cáo bàn giao – cấp sổ', rows, cols: [{ id: 'group', label: 'Nhóm', kind: 'text' }, { id: 'status', label: 'Trạng thái', kind: 'text' }, { id: 'n', label: 'Số căn', kind: 'int' }, { id: 'extra', label: 'Ghi chú (thời gian xử lý)', kind: 'text' }] };
  }

  private async tickets(d1: string, d2: string, project: string | undefined): Promise<Report> {
    const ts = await this.prisma.saleTicket.findMany({ where: { createdAt: { gte: new Date(`${d1}T00:00:00+07:00`), lte: new Date(`${d2}T23:59:59+07:00`) }, ...(project && { projectCode: project }) }, select: { kind: true, department: true, status: true, resolveBy: true, createdAt: true, answeredAt: true, rating: true } });
    const rows = [...group(ts, (t) => `${t.kind}|${t.department}`)].map(([key, xs]) => {
      const open = xs.filter((t) => TICKET_OPEN.includes(t.status));
      return { kind: TICKET_KIND[xs[0]!.kind] ?? xs[0]!.kind, dept: xs[0]!.department || '(chưa phân)', n: xs.length, open: open.length, late: open.filter((t) => t.resolveBy < new Date()).length,
        hours: avg(xs.map((t) => ((t.answeredAt ?? new Date()).getTime() - t.createdAt.getTime()) / HOUR)), rating: avg(xs.filter((t) => t.rating != null).map((t) => t.rating!)), key };
    });
    return { title: 'Báo cáo khiếu nại – tồn đọng', sum: ['n', 'open', 'late'], rows, cols: [
      { id: 'kind', label: 'Loại', kind: 'text' }, { id: 'dept', label: 'Bộ phận', kind: 'text' }, { id: 'n', label: 'Tiếp nhận', kind: 'int' }, { id: 'open', label: 'Chưa giải quyết', kind: 'int' }, { id: 'late', label: 'Quá hạn SLA', kind: 'int' },
      { id: 'hours', label: 'Thời gian phản hồi TB (giờ)', kind: 'num' }, { id: 'rating', label: 'Hài lòng TB (1–5)', kind: 'num' },
    ] };
  }

  private async kpi(d1: string, d2: string, project: string | undefined): Promise<Report> {
    const months = monthsOf(d1, d2);
    const [targets, signed, receipts] = await Promise.all([
      this.prisma.saleTarget.findMany({ where: { month: { in: months }, userId: { not: null }, ...(project && { projectCode: project }) } }),
      this.prisma.saleContract.findMany({ where: { status: { in: ['SIGNED', 'LIQUIDATING', 'LIQUIDATED'] }, signedOn: { gte: new Date(d1), lte: new Date(d2) }, ...(project && { projectCode: project }) }, select: { salesUserId: true, total: true } }),
      this.prisma.saleReceipt.findMany({ where: { paidOn: { gte: new Date(d1), lte: new Date(d2) }, contractId: { not: null }, ...(project && { contract: { projectCode: project } }) }, select: { amount: true, contract: { select: { salesUserId: true } } } }),
    ]);
    const ids = [...new Set([...targets.map((t) => t.userId!), ...signed.map((s) => s.salesUserId)])];
    const names = await namesOf(this.prisma, ids);
    const rows = ids.map((u) => {
      const t = targets.filter((x) => x.userId === u), s = signed.filter((x) => x.salesUserId === u);
      const tu = t.reduce((a, x) => a + x.units, 0), ts = t.reduce((a, x) => a + Number(x.signedValue), 0), tc = t.reduce((a, x) => a + Number(x.collected), 0);
      const sales = s.reduce((a, x) => a + Number(x.total), 0), col = receipts.filter((r) => r.contract?.salesUserId === u).reduce((a, r) => a + Number(r.amount), 0);
      const parts = [tu ? s.length / tu : null, ts ? sales / ts : null, tc ? col / tc : null].filter((x): x is number => x != null);
      return { group: names.get(u) ?? u, tUnits: tu || null, units: s.length, tSales: ts || null, sales, tCollect: tc || null, collected: col, rate: parts.length ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 1000) / 10 : null };
    });
    return { title: 'Báo cáo KPI nhân viên', rows, cols: [
      { id: 'group', label: 'Nhân viên', kind: 'text' }, { id: 'tUnits', label: 'CT số căn', kind: 'int' }, { id: 'units', label: 'TH số căn', kind: 'int' }, { id: 'tSales', label: 'CT doanh số', kind: 'money' }, { id: 'sales', label: 'TH doanh số', kind: 'money' },
      { id: 'tCollect', label: 'CT thu tiền', kind: 'money' }, { id: 'collected', label: 'TH thu tiền', kind: 'money' }, { id: 'rate', label: 'Tỷ lệ hoàn thành (%)', kind: 'num' },
    ] };
  }

  private async funnel(d1: string, d2: string, project: string | undefined): Promise<Report> {
    const ls = await this.prisma.saleLead.findMany({ where: { createdAt: { gte: new Date(`${d1}T00:00:00+07:00`), lte: new Date(`${d2}T23:59:59+07:00`) }, ...(project && { projectCode: project }) }, select: { status: true } });
    const reached = (i: number) => ls.filter((l) => { const k = LEAD_STATUS.findIndex(([s]) => s === l.status); return k >= i && l.status !== 'LOST'; }).length;
    const rows = LEAD_STATUS.filter(([s]) => s !== 'LOST').map(([s, label], i) => ({ group: label, n: reached(i), rate: rate(reached(i), ls.length) })).concat([{ group: 'Mất', n: ls.filter((l) => l.status === 'LOST').length, rate: rate(ls.filter((l) => l.status === 'LOST').length, ls.length) }]);
    return { title: 'Báo cáo phễu chuyển đổi khách hàng', rows, cols: [{ id: 'group', label: 'Chặng', kind: 'text' }, { id: 'n', label: 'Số khách', kind: 'int' }, { id: 'rate', label: 'Tỷ lệ so với khách tạo mới (%)', kind: 'num' }] };
  }

  private async overdueTrend(d1: string, d2: string, project: string | undefined, now: string): Promise<Report> {
    const ks = await this.debt(project);
    const inst = ks.flatMap((k) => k.installments);
    // shortcut: the amount paid is taken as of today for every month end, not as it stood then; fix when payments are dated per installment.
    const rows = monthsOf(d1, d2).map((m) => {
      const end = monthEnd(m) > now ? now : monthEnd(m);
      const due = inst.filter((i) => day(i.dueOn)! <= end);
      const over = due.filter((i) => Number(i.amount) - Number(i.paidAmount) - Number(i.waived) > 0);
      return { group: `${m.slice(5)}/${m.slice(0, 4)}`, due: due.reduce((t, i) => t + Number(i.amount), 0), overdue: over.reduce((t, i) => t + Number(i.amount) - Number(i.paidAmount) - Number(i.waived), 0), n: over.length };
    });
    return { title: 'Báo cáo xu hướng nợ quá hạn theo tháng', rows, cols: [{ id: 'group', label: 'Tháng', kind: 'text' }, { id: 'due', label: 'Phải thu đến hạn lũy kế', kind: 'money' }, { id: 'overdue', label: 'Nợ quá hạn cuối tháng', kind: 'money' }, { id: 'n', label: 'Số kỳ quá hạn', kind: 'int' }] };
  }

  private async lateInterest(_d1: string, _d2: string, project: string | undefined, now: string): Promise<Report> {
    const ks = await this.debt(project);
    const rows = ks.flatMap((k) => {
      const late = k.installments.map((i) => ({ left: Number(i.amount) - Number(i.paidAmount) - Number(i.waived), days: Math.round((new Date(now).getTime() - new Date(addDays(day(i.dueOn)!, k.graceDays)).getTime()) / 86_400_000) })).filter((x) => x.left > 0 && x.days > 0);
      if (!late.length) return [];
      return [{ contract: k.contractNo ?? k.code, unit: k.unit.code, customer: k.customer.name, left: late.reduce((t, x) => t + x.left, 0), days: Math.max(...late.map((x) => x.days)), interest: Math.round(late.reduce((t, x) => t + (x.left * Number(k.lateRatePerDay) / 100) * x.days, 0)) }];
    }).sort((a, b) => b.interest - a.interest);
    return { title: 'Báo cáo lãi chậm trả phải thu', sum: ['left', 'interest'], rows, cols: [{ id: 'contract', label: 'Số HĐ', kind: 'text' }, { id: 'unit', label: 'Mã căn', kind: 'text' }, { id: 'customer', label: 'Khách hàng', kind: 'text' }, { id: 'left', label: 'Nợ quá hạn', kind: 'money' }, { id: 'days', label: 'Số ngày chậm tối đa', kind: 'int' }, { id: 'interest', label: 'Lãi chậm trả phải thu', kind: 'money' }] };
  }

  private async commission(d1: string, d2: string): Promise<Report> {
    const es = await this.prisma.saleCommissionEntry.findMany({ where: { period: { gte: d1.slice(0, 7), lte: d2.slice(0, 7) } }, select: { agentId: true, amount: true, tax: true, net: true, payable: true, paid: true } });
    const agents = await this.prisma.saleAgent.findMany({ where: { id: { in: [...new Set(es.map((e) => e.agentId))] } }, select: { id: true, name: true } });
    const rows = [...group(es, (e) => e.agentId)].map(([id, xs]) => {
      const net = xs.reduce((t, e) => t + Number(e.net), 0), paid = xs.reduce((t, e) => t + Number(e.paid), 0);
      return { group: agents.find((a) => a.id === id)?.name ?? id, n: xs.length, amount: xs.reduce((t, e) => t + Number(e.amount), 0), tax: xs.reduce((t, e) => t + Number(e.tax), 0), net, payable: xs.reduce((t, e) => t + Number(e.payable), 0), paid, left: net - paid };
    });
    return { title: 'Báo cáo hoa hồng phải trả', sum: ['n', 'amount', 'tax', 'net', 'payable', 'paid', 'left'], rows, cols: [
      { id: 'group', label: 'Đại lý / CTV', kind: 'text' }, { id: 'n', label: 'Số dòng', kind: 'int' }, { id: 'amount', label: 'Hoa hồng', kind: 'money' }, { id: 'tax', label: 'Thuế TNCN', kind: 'money' }, { id: 'net', label: 'Thực nhận', kind: 'money' },
      { id: 'payable', label: 'Đến hạn trả', kind: 'money' }, { id: 'paid', label: 'Đã trả', kind: 'money' }, { id: 'left', label: 'Còn phải trả', kind: 'money' },
    ] };
  }

  private async leadTime(d1: string, d2: string, project: string | undefined): Promise<Report> {
    const ls = await this.prisma.saleLead.findMany({ where: { createdAt: { gte: new Date(`${d1}T00:00:00+07:00`), lte: new Date(`${d2}T23:59:59+07:00`) }, ...(project && { projectCode: project }) }, select: { createdAt: true, assignedAt: true, contactedAt: true } });
    const hours = (a: Date | null, b: Date | null) => (a && b ? (b.getTime() - a.getTime()) / HOUR : null);
    const stage = (label: string, f: (l: (typeof ls)[number]) => number | null) => { const xs = ls.map(f).filter((x): x is number => x != null && x >= 0); return { group: label, n: xs.length, avg: avg(xs), max: xs.length ? Math.round(Math.max(...xs) * 10) / 10 : null }; };
    const rows = [stage('Tạo khách → phân công', (l) => hours(l.createdAt, l.assignedAt)), stage('Phân công → liên hệ lần đầu', (l) => hours(l.assignedAt, l.contactedAt)), stage('Tạo khách → liên hệ lần đầu', (l) => hours(l.createdAt, l.contactedAt))];
    return { title: 'Báo cáo thời gian xử lý từng chặng', rows, cols: [{ id: 'group', label: 'Chặng', kind: 'text' }, { id: 'n', label: 'Số khách', kind: 'int' }, { id: 'avg', label: 'Thời gian TB (giờ)', kind: 'num' }, { id: 'max', label: 'Lâu nhất (giờ)', kind: 'num' }] };
  }
}
