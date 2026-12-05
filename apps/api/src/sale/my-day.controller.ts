import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { holdsAny } from '@home/auth';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { money } from './deal';
import { scheduleRows } from './receipts.controller';

/** Their «Việc của tôi» kinds, in their wording. `r` urgent (Việc gấp), `a` due soon, `b` to do. */
export const WORK_KIND = {
  HOLD: 'Giữ chỗ quá hạn / sắp hết hạn', PAPERS: 'Hồ sơ đăng ký sắp hết hạn hoàn thiện', SIGN: 'Hợp đồng chưa ký đúng hẹn', OVERDUE: 'Khách hàng chậm thanh toán',
  DUE: 'Kỳ thu đến hạn ≤ 7 ngày', PROMISE: 'Cam kết thanh toán đến hẹn / thất hẹn', CALL_BACK: 'Lịch liên hệ lại', HANDOVER: 'Căn chưa bàn giao',
  TICKET: 'Phản ánh, khiếu nại chưa giải quyết', PLAN: 'Kế hoạch thu chưa lập / chưa duyệt',
} as const;
type Kind = keyof typeof WORK_KIND;
interface Work { kind: Kind; level: 'r' | 'a' | 'b'; text: string; due: string | null; who: string | null; unit: string | null; contractId: string | null; link: string }

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Their «Việc của tôi» of the sales module: what each salesperson must act on today; the head of sales may see the whole team. */
@Controller('sale/my-day')
export class SaleMyDayController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async get(@Query('all') all: string | undefined, @Req() req: AuthedRequest) {
    const head = req.auth.admin || holdsAny(req.auth, 'HOME-SAL-01', 'HOME-BOD-01');
    // The head of sales and the director start on the whole team; `all=0` narrows to their own work.
    const team = head && all !== '0';
    const me = req.auth.sub;
    const t = vnDay(new Date());
    const t7 = addDays(t, 7);
    const out: Work[] = [];
    const users = new Map((await this.prisma.user.findMany({ where: { holdings: { some: {} } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const who = (id: string | null | undefined) => (id ? users.get(id) ?? null : null);

    const holds = await this.prisma.saleBooking.findMany({
      where: { status: { in: ['HELD', 'PENDING_APPROVAL', 'DEPOSITED'] }, contract: null, ...(!team && { salesUserId: me }) },
      include: { unit: { select: { code: true } }, customer: { select: { name: true } } },
    });
    for (const b of holds) {
      const end = vnDay(b.expiresAt);
      const base = { unit: b.unit.code, contractId: null, who: who(b.salesUserId), link: `/booking?id=${b.id}` };
      if (b.status === 'DEPOSITED' && b.signBy && day(b.signBy)! < t) out.push({ ...base, kind: 'HOLD', level: 'r', text: `${b.unit.code} · ${b.customer.name} — đã đặt cọc, quá hạn ký ${day(b.signBy)!.split('-').reverse().join('/')}, cần lập hợp đồng / gia hạn`, due: day(b.signBy) });
      else if (b.status !== 'DEPOSITED' && end <= addDays(t, 1)) out.push({ ...base, kind: 'HOLD', level: end === t ? 'a' : 'b', text: `${b.unit.code} · ${b.customer.name} — ${end === t ? 'hôm nay' : 'ngày mai'} hết hạn giữ chỗ`, due: end });
      if (b.docsDueOn && day(b.docsDueOn)! <= addDays(t, 3)) {
        const left = days(t, day(b.docsDueOn)!);
        out.push({ ...base, kind: 'PAPERS', level: left < 0 ? 'r' : 'a', text: `${b.unit.code} · ${b.customer.name} — ${left < 0 ? `quá hạn hoàn thiện hồ sơ ${-left} ngày` : left === 0 ? 'hôm nay hết hạn hoàn thiện hồ sơ' : `còn ${left} ngày tới hạn hoàn thiện hồ sơ`}`, due: day(b.docsDueOn) });
      }
    }

    const drafts = await this.prisma.saleContract.findMany({ where: { status: { in: ['DRAFT', 'LEGAL_REVIEW', 'READY'] }, ...(!team && { salesUserId: me }) }, include: { unit: { select: { code: true } }, customer: { select: { name: true } } } });
    const signing: { id: string; on: string; number: string; unit: string; customer: string; place: string }[] = [];
    for (const c of drafts) {
      const terms = c.terms as { planSignOn?: string; signPlace?: string };
      if (!terms.planSignOn) continue;
      if (terms.planSignOn >= t && terms.planSignOn <= t7) signing.push({ id: c.id, on: terms.planSignOn, number: c.contractNo ?? c.code, unit: c.unit.code, customer: c.customer.name, place: terms.signPlace ?? '' });
      if (terms.planSignOn <= addDays(t, 3)) out.push({ kind: 'SIGN', level: terms.planSignOn < t ? 'r' : 'a', text: `${c.contractNo ?? c.code} · ${c.unit.code} · ${c.customer.name} — ${terms.planSignOn < t ? 'quá ngày dự kiến ký' : 'sắp đến lịch ký'} ${terms.planSignOn.split('-').reverse().join('/')}`, due: terms.planSignOn, who: who(c.salesUserId), unit: c.unit.code, contractId: c.id, link: `/hop-dong-ban/${c.id}` });
    }

    const debt = new Map<string, { c: (typeof rows)[number]['contract']; overdue: bigint; since: string; late: number; due7: bigint; next: string | null; title: string }>();
    const rows = (await scheduleRows(this.prisma, t)).filter((r) => r.owed > 0n && !r.contract.legacy && (team || r.contract.salesUserId === me));
    for (const r of rows) {
      const d = debt.get(r.contract.id) ?? { c: r.contract, overdue: 0n, since: r.dueOn, late: 0, due7: 0n, next: null, title: '' };
      if (r.dueOn < t) { d.overdue += r.owed; d.late = Math.max(d.late, r.late); if (r.dueOn < d.since) d.since = r.dueOn; }
      else if (r.dueOn <= t7) { d.due7 += r.owed; if (!d.next) { d.next = r.dueOn; d.title = r.title; } }
      debt.set(r.contract.id, d);
    }
    for (const d of debt.values()) {
      const base = { who: who(d.c.salesUserId), unit: d.c.unit.code, contractId: d.c.id, link: `/hop-dong-ban/${d.c.id}` };
      if (d.overdue > 0n) out.push({ ...base, kind: 'OVERDUE', level: d.late > 30 ? 'r' : 'a', text: `${d.c.unit.code} · ${d.c.customer.name} — quá hạn ${money(d.overdue)} (${d.late} ngày)${d.late > 90 ? ' · NỢ KHÓ ĐÒI' : ''}`, due: d.since });
      else if (d.due7 > 0n) out.push({ ...base, kind: 'DUE', level: 'b', text: `${d.c.unit.code} · ${d.c.customer.name} — ${d.title || 'kỳ thu'} ${money(d.due7)} đến hạn ${d.next!.split('-').reverse().join('/')}`, due: d.next });
    }

    // A promise is kept when the contract owes nothing overdue any more.
    const calls = await this.prisma.saleDebtCall.findMany({ where: { promisedOn: { gte: new Date(addDays(t, -10)), lte: new Date(t) }, ...(!team && { createdById: me }) }, orderBy: { calledAt: 'desc' } });
    const seen = new Set<string>();
    for (const k of calls) {
      const key = `${k.projectCode}/${k.unitCode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const d = [...debt.values()].find((x) => x.c.projectCode === k.projectCode && x.c.unit.code === k.unitCode);
      const on = day(k.promisedOn)!;
      if (!d?.overdue) continue;
      out.push({ kind: 'PROMISE', level: on < t ? 'r' : 'a', text: `${k.unitCode} · ${d.c.customer.name} — ${on < t ? 'thất hẹn cam kết thanh toán ngày' : 'hôm nay hẹn thanh toán'} ${on.split('-').reverse().join('/')}`, due: on, who: who(k.createdById), unit: k.unitCode, contractId: d.c.id, link: `/hop-dong-ban/${d.c.id}` });
    }

    const next = await this.prisma.saleInteraction.findMany({ where: { nextAt: { gte: new Date(addDays(t, -14)), lte: new Date(`${t}T23:59:59+07:00`) }, ...(!team && { userId: me }) }, include: { customer: { select: { id: true, name: true } }, lead: { select: { id: true, name: true } } }, orderBy: { at: 'desc' } });
    const called = new Set<string>();
    for (const i of next) {
      const key = i.customerId ?? i.leadId ?? i.id;
      if (called.has(key)) continue;
      called.add(key);
      const later = await this.prisma.saleInteraction.count({ where: { OR: [{ customerId: i.customerId ?? undefined }, { leadId: i.leadId ?? undefined }].filter((x) => Object.values(x)[0]), at: { gte: i.nextAt! } } });
      if (later) continue;
      out.push({ kind: 'CALL_BACK', level: 'b', text: `${i.customer?.name ?? i.lead?.name ?? ''} — hẹn liên hệ lại ${vnDay(i.nextAt!).split('-').reverse().join('/')}`, due: vnDay(i.nextAt!), who: who(i.userId), unit: null, contractId: null, link: i.customerId ? `/khach-hang/${i.customerId}` : '/nhat-ky-tu-van' });
    }

    const handovers = await this.prisma.saleHandover.findMany({ where: { handedOn: null, plannedOn: { lt: new Date(t) }, contract: { status: 'SIGNED', ...(!team && { salesUserId: me }) } }, include: { contract: { select: { id: true, salesUserId: true, unit: { select: { code: true } }, customer: { select: { name: true } } } } } });
    for (const h of handovers) out.push({ kind: 'HANDOVER', level: 'r', text: `${h.contract.unit.code} · ${h.contract.customer.name} — đã qua lịch hẹn bàn giao, chưa ghi nhận kết quả`, due: day(h.plannedOn), who: who(h.contract.salesUserId), unit: h.contract.unit.code, contractId: h.contract.id, link: `/ban-giao-so?q=${encodeURIComponent(h.contract.unit.code)}` });

    const tickets = await this.prisma.saleTicket.findMany({ where: { status: { in: ['OPEN', 'IN_PROGRESS', 'ESCALATED'] }, OR: [{ resolveBy: { lt: new Date(Date.now() + 12 * 3_600_000) } }, { kind: 'COMPLAINT' }], ...(!team && { OR: [{ assignedToId: me }, { createdById: me }] }) }, include: { customer: { select: { name: true } } } });
    for (const k of tickets) {
      const late = k.resolveBy.getTime() < Date.now();
      out.push({ kind: 'TICKET', level: late ? 'r' : 'a', text: `${k.code} · ${k.customer.name} — ${late ? 'quá hạn phản hồi (SLA)' : k.kind === 'COMPLAINT' ? 'khiếu nại đang xử lý' : 'sắp hết hạn phản hồi'}`, due: vnDay(k.resolveBy), who: who(k.assignedToId), unit: null, contractId: k.contractId, link: `/cham-soc-khach-hang?id=${k.id}` });
    }

    if (head || team) {
      for (const m of [t.slice(0, 7), addDays(`${t.slice(0, 7)}-01`, 32).slice(0, 7)]) {
        const plans = await this.prisma.saleCollectPlan.findMany({ where: { month: m }, select: { status: true } });
        const label = m.split('-').reverse().join('/');
        if (!plans.length && (m === t.slice(0, 7) || t.slice(8) >= '20')) out.push({ kind: 'PLAN', level: m === t.slice(0, 7) ? 'r' : 'a', text: `Chưa lập kế hoạch thu tháng ${label}`, due: null, who: null, unit: null, contractId: null, link: '/ke-hoach-thu-kd' });
        else if (plans.some((p) => p.status === 'DRAFT' || p.status === 'RETURNED')) out.push({ kind: 'PLAN', level: 'a', text: `Kế hoạch thu tháng ${label} chưa trình duyệt`, due: null, who: null, unit: null, contractId: null, link: '/ke-hoach-thu-kd' });
      }
    }

    const order = { r: 0, a: 1, b: 2 };
    out.sort((a, b) => order[a.level] - order[b.level] || (a.due ?? '9').localeCompare(b.due ?? '9'));
    return { today: t, head, team, kinds: WORK_KIND, items: out, signing: signing.sort((a, b) => a.on.localeCompare(b.on)) };
  }
}
