import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { Need } from '../access/need';
import { lapsed } from '../approvals/lapsed';
import type { AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { listParam, type ListQuery } from '../common/list';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { WorkCalendar } from '../schedule/calendar';
import { day } from '../schedule/schedule.service';

const TYPES = ['ADVANCE', 'CLAIM', 'INVOICE', 'ACCEPTANCE'] as const;
type Type = (typeof TYPES)[number];
const QUEUES = ['CHECK', 'APPROVE', 'RETURNED', 'SENT', 'APPROVED', 'DRAFT'] as const;
type Queue = (typeof QUEUES)[number];
const TYPE_LABEL: Record<Type, string> = { ADVANCE: 'Tạm ứng', CLAIM: 'Thanh toán', INVOICE: 'Hóa đơn', ACCEPTANCE: 'Nghiệm thu' };
const QUEUE_LABEL: Record<Queue, string> = { CHECK: 'Chờ tôi kiểm tra', APPROVE: 'Chờ tôi duyệt', RETURNED: 'Trả lại cho tôi', SENT: 'Tôi đã gửi', APPROVED: 'Đã duyệt', DRAFT: 'Nháp của tôi' };
const STATUS_LABEL: Record<string, string> = { DRAFT: 'Nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Trả lại', SUBMITTED: 'Chờ xác nhận khối lượng', CONFIRMED: 'Chờ duyệt giá trị' };
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');

interface Item {
  type: Type; id: string; code: string; contract: { id: string; number: string | null; contractor: string; kind: string }; amount: string; status: string; statusLabel: string;
  step: string | null; requestId: string | null; createdById: string | null; approvedAt: string | null; due: string | null; overdue: boolean; warning: string | null; link: string;
  queues: Queue[];
}

/**
 * MN-11 «Đề nghị thanh toán» (SCR-T3-06), MN-60 with `type=ADVANCE`: every payment record of the project in one queue.
 * No approve button here (customer QĐ-51): a row opens its approval file or its contract.
 */
@Controller('payment-queue')
export class PaymentQueueController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    if (!q.project) return { items: [], total: 0, queues: [], types: [] };
    const all = await this.items(q.project, req);
    const types = listParam(q.type, TYPES);
    const typed = types ? all.filter((x) => types.includes(x.type)) : all;
    const queue = listParam(q.queue, QUEUES)?.[0];
    const needle = q.q?.trim().toLowerCase();
    // «Hạn thanh toán»: past due, due within the week, due later, or no due date yet (not approved, or no payment term).
    const today = vnDay(new Date()), week = vnDay(new Date(Date.now() + 7 * 86_400_000));
    const dueOf = (x: { due: string | null }) => (!x.due ? 'NONE' : x.due < today ? 'OVERDUE' : x.due <= week ? 'SOON' : 'LATER');
    const dues = q.due?.split(',');
    const shown = typed.filter((x) => (!queue || x.queues.includes(queue)) && (!dues || dues.includes(dueOf(x))) && (!needle || `${x.code} ${x.contract.number ?? ''} ${x.contract.contractor}`.toLowerCase().includes(needle)));
    // Built from four record kinds and the approval engine, so the page is cut here; a project has a few hundred at most.
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    return {
      total: shown.length,
      items: shown.slice(page * size, page * size + size),
      queues: QUEUES.map((k) => ({ value: k, label: QUEUE_LABEL[k], count: typed.filter((x) => x.queues.includes(k)).length })),
      types: TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t], count: all.filter((x) => x.type === t).length })),
    };
  }

  private async items(project: string, req: AuthedRequest): Promise<Item[]> {
    const me = req.auth.sub;
    const seats = await this.auth.positionsOf(me);
    const contracts = await this.prisma.contract.findMany({
      where: { projectCode: project },
      select: {
        id: true, number: true, contractor: true, kind: true, paymentTermDays: true,
        advances: true, acceptances: true, invoices: true, payments: { select: { id: true, number: true, status: true, requested: true, createdById: true, approvedAt: true, periodTo: true } },
      },
    });
    const records = contracts.flatMap((c) => [
      ...c.advances.map((r) => ({ c, type: 'ADVANCE' as const, r, code: `TU-${r.number}`, amount: r.amount })),
      ...c.acceptances.map((r) => ({ c, type: 'ACCEPTANCE' as const, r, code: `NT-${r.number}`, amount: r.value })),
      ...c.invoices.map((r) => ({ c, type: 'INVOICE' as const, r, code: `HĐ ${r.symbol ? `${r.symbol}-` : ''}${r.number}`, amount: r.total })),
    ]);
    const moved = await lapsed(this.prisma, records.filter((x) => x.r.status === 'PENDING').map((x) => x.r.requestId));
    const requests = new Map((await this.prisma.approvalRequest.findMany({
      where: { id: { in: records.map((x) => x.r.requestId).filter((x): x is string => !!x) }, status: 'PENDING' },
      select: { id: true, currentStep: true, steps: { orderBy: { order: 'asc' }, select: { positionCode: true, label: true, check: true } } },
    })).map((r) => [r.id, r]));
    const cal = await this.calendar();
    const today = vnDay(new Date());
    const due = (c: { paymentTermDays: number | null }, approvedAt: Date | null) => (approvedAt && c.paymentTermDays !== null ? cal.add(vnDay(approvedAt), c.paymentTermDays) : null);
    const contractRef = (c: (typeof contracts)[number]) => ({ id: c.id, number: c.number, contractor: c.contractor, kind: c.kind });
    const out: Item[] = [];
    for (const { c, type, r, code, amount } of records) {
      const status = r.requestId && r.status === 'PENDING' ? moved.get(r.requestId) === 'REJECTED' ? 'REJECTED' : moved.get(r.requestId) === 'DRAFT' ? 'DRAFT' : r.status : r.status;
      const request = status === 'PENDING' && r.requestId ? requests.get(r.requestId) : undefined;
      const step = request?.steps[request.currentStep];
      const mine = r.createdById === me;
      const queues: Queue[] = [];
      if (step && seats.includes(step.positionCode) && !mine) queues.push(step.check ? 'CHECK' : 'APPROVE');
      if (status === 'REJECTED' && mine) queues.push('RETURNED');
      if (status === 'PENDING' && mine) queues.push('SENT');
      if (status === 'APPROVED') queues.push('APPROVED');
      if (status === 'DRAFT' && mine) queues.push('DRAFT');
      const d = type === 'ADVANCE' ? due(c, r.approvedAt) : null;
      out.push({
        type, id: r.id, code, contract: contractRef(c), amount: big(amount).toString(), status, statusLabel: STATUS_LABEL[status] ?? status, step: step?.label ?? null,
        requestId: status === 'PENDING' ? r.requestId : null, createdById: r.createdById, approvedAt: r.approvedAt?.toISOString() ?? null, due: d, overdue: !!d && d < today,
        warning: type === 'INVOICE' && !('checked' in r && r.checked) ? 'Hóa đơn chưa kiểm tra' : null,
        link: `/so-hop-dong/${c.id}?tab=${type === 'ADVANCE' ? 'tam-ung' : type === 'ACCEPTANCE' ? 'nghiem-thu' : 'hoa-don'}`, queues,
      });
    }
    // Claims keep their own three steps: the supervisor confirms quantities (kiểm tra), the QS approves the value (duyệt).
    for (const c of contracts) {
      for (const p of c.payments) {
        const mine = p.createdById === me;
        const queues: Queue[] = [];
        if (p.status === 'SUBMITTED' && can(req.auth, 'pm.site.sign')) queues.push('CHECK');
        if (p.status === 'CONFIRMED' && can(req.auth, 'pm.payments') && !mine) queues.push('APPROVE');
        if (p.status === 'REJECTED' && mine) queues.push('RETURNED');
        if ((p.status === 'SUBMITTED' || p.status === 'CONFIRMED') && mine) queues.push('SENT');
        if (p.status === 'APPROVED') queues.push('APPROVED');
        const d = due(c, p.approvedAt);
        out.push({
          type: 'CLAIM', id: p.id, code: `TT-${p.number}`, contract: contractRef(c), amount: p.requested.toFixed(0), status: p.status, statusLabel: STATUS_LABEL[p.status] ?? p.status,
          step: p.status === 'SUBMITTED' ? 'Giám sát xác nhận khối lượng' : p.status === 'CONFIRMED' ? 'Chuyên viên hợp đồng duyệt giá trị' : null, requestId: null, createdById: p.createdById,
          approvedAt: p.approvedAt?.toISOString() ?? null, due: d, overdue: !!d && d < today, warning: null, link: `/thanh-toan?project=${project}&contract=${c.id}&claim=${p.id}`, queues,
        });
      }
    }
    return out.sort((a, b) => (b.approvedAt ?? '9999').localeCompare(a.approvedAt ?? '9999') || a.code.localeCompare(b.code));
  }

  private async calendar() {
    const holidays = await this.prisma.holiday.findMany({ select: { day: true } });
    return new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
  }
}
