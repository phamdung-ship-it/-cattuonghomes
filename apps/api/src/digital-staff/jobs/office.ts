import { seatTitles } from '../../control/common';
import { findHits, RULES } from '../../control/rules';
import { meetingLink } from '../../ops/meetings.controller';
import { overdueLetters } from '../../ops/office.controller';
import { CERTIFICATE_NOTICE_DAYS, CONTRACT_NOTICE_DAYS, PROBATION_NOTICE_DAYS } from '../../ops/staff.controller';
import type { PrismaService } from '../../prisma.service';
import { respondLate, resolveLate } from '../../sale/tickets.controller';
import { scheduleRows } from '../../sale/receipts.controller';
import { addDays, dmy, vnd, type Finding, type StaffJob } from './types';

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const date = (day: string) => new Date(`${day}T00:00:00Z`);
const lateBy = (due: string, today: string) => Math.round((Date.parse(today) - Date.parse(due)) / DAY);
const when = (due: string, today: string) => (due < today ? `quá hạn ${lateBy(due, today)} ngày (hạn ${dmy(due)})` : `hạn ${dmy(due)}`);

/** Phụ lục I, HOME-AI-01 duty 3: an approval step waiting longer than this is chased. */
const APPROVAL_SLA_DAYS = 3;

/** Steps waiting at a seat, counted from the moment the step before it was decided (or the request was raised). */
async function waitingSteps(prisma: PrismaService, now: Date) {
  const steps = await prisma.approvalStep.findMany({
    where: { status: 'PENDING', request: { status: 'PENDING' } },
    select: { positionCode: true, order: true, request: { select: { id: true, title: true, amount: true, projectCode: true, createdAt: true, steps: { where: { decidedAt: { not: null } }, select: { order: true, decidedAt: true } } } } },
  });
  return steps.map((s) => {
    const since = Math.max(s.request.createdAt.getTime(), ...s.request.steps.filter((x) => x.order < s.order).map((x) => x.decidedAt!.getTime()));
    return { ...s, since: new Date(since), days: Math.floor((now.getTime() - since) / DAY) };
  });
}

const approvalsSla: StaffJob = {
  staff: 'HOME-AI-01', key: 'approvals-sla', name: 'Hồ sơ chờ duyệt quá 3 ngày', hour: 8,
  async gather({ prisma, now }) {
    const [steps, titles] = await Promise.all([waitingSteps(prisma, now), seatTitles(prisma)]);
    const late = steps.filter((s) => s.days > APPROVAL_SLA_DAYS).sort((a, b) => a.positionCode.localeCompare(b.positionCode) || b.days - a.days);
    const bySeat = new Map<string, number>();
    for (const s of late) bySeat.set(s.positionCode, (bySeat.get(s.positionCode) ?? 0) + 1);
    return {
      checked: steps.length,
      findings: late.map((s) => ({ text: `${titles.get(s.positionCode) ?? s.positionCode}: ${s.request.title} · ${vnd(s.request.amount)} · chờ ${s.days} ngày (từ ${dmy(s.since)})`, href: `/phe-duyet/${s.request.id}`, project: s.request.projectCode })),
      facts: [...bySeat].map(([seat, n]) => `${titles.get(seat) ?? seat}: ${n} hồ sơ`).join('; '),
    };
  },
};

const weeklyBrief: StaffJob = {
  staff: 'HOME-AI-01', key: 'weekly-brief', name: 'Tóm tắt tuần cho Giám đốc Khối', hour: 7, weekday: 1,
  write: 'Write the weekly summary (form BC-W) in Vietnamese for the director of the Khối, at most one page. Sections: «Cảnh báo đỏ» (group by project), «Phê duyệt quá hạn» (by seat), «Kết luận họp quá hạn», then «3 việc cần quyết định»: pick exactly three items from the findings that only the director can unblock, each with one line on why now. Use only the findings and facts given; do not invent figures.',
  async gather({ prisma, today, now }) {
    const [alerts, steps, actions, titles] = await Promise.all([
      prisma.alert.findMany({ where: { level: 'RED', status: { in: ['NEW', 'ACKNOWLEDGED', 'WORKING'] } }, orderBy: { raisedAt: 'desc' }, take: 50, select: { id: true, projectCode: true, content: true, objectLabel: true, raisedAt: true } }),
      waitingSteps(prisma, now),
      prisma.meetingAction.findMany({ where: { doneAt: null, decision: false, dueOn: { lt: date(today), gte: date(addDays(today, -90)) }, meeting: { kind: { not: 'SITE' } } }, take: 50, select: { content: true, dueOn: true, meeting: { select: { id: true, title: true } } } }),
      seatTitles(prisma),
    ]);
    const late = steps.filter((s) => s.days > APPROVAL_SLA_DAYS);
    const atDirector = steps.filter((s) => s.positionCode === 'HOME-BOD-01' && s.days <= APPROVAL_SLA_DAYS);
    const out: Finding[] = [
      ...alerts.map((a) => ({ text: `Cảnh báo đỏ dự án ${a.projectCode}: ${a.content}${a.objectLabel ? ` (${a.objectLabel})` : ''}, từ ${dmy(a.raisedAt)}`, href: `/canh-bao-du-an?id=${a.id}`, project: a.projectCode })),
      ...late.map((s) => ({ text: `Phê duyệt quá hạn tại ${titles.get(s.positionCode) ?? s.positionCode}: ${s.request.title} · ${vnd(s.request.amount)} · chờ ${s.days} ngày`, href: `/phe-duyet/${s.request.id}`, project: s.request.projectCode })),
      ...atDirector.map((s) => ({ text: `Chờ Giám đốc Khối duyệt: ${s.request.title} · ${vnd(s.request.amount)}`, href: `/phe-duyet/${s.request.id}`, project: s.request.projectCode })),
      ...actions.map((a) => ({ text: `Kết luận họp quá hạn: ${a.content} (${a.meeting.title}, ${when(iso(a.dueOn!), today)})`, href: meetingLink(a.meeting.id) })),
    ];
    return { checked: alerts.length + steps.length + actions.length, findings: out, facts: `Tuần đến ${dmy(today)}: ${alerts.length} cảnh báo đỏ đang mở, ${late.length} phê duyệt quá ${APPROVAL_SLA_DAYS} ngày, ${atDirector.length} hồ sơ chờ Giám đốc Khối, ${actions.length} kết luận họp quá hạn.` };
  },
};

/** Phụ lục I, HOME-AI-04 duty 2 (obligations after signing) and the compliance calendar: what falls due within two weeks. */
const LEGAL_AHEAD_DAYS = 14;
const SIGNING_AHEAD_DAYS = 30;

const legalDeadlines: StaffJob = {
  staff: 'HOME-AI-04', key: 'legal-deadlines', name: 'Nghĩa vụ pháp lý đến hạn', hour: 8,
  write: 'Write a reminder note in Vietnamese from Pháp chế to the owners of these duties: group by owner seat or contract, overdue items first, each line with what is due, the date and the screen to update. Plain, polite, internal; no legal conclusions. End with a one-line count.',
  async gather({ prisma, today }) {
    const until = date(addDays(today, LEGAL_AHEAD_DAYS));
    const since = date(addDays(today, -180));
    const [periods, reviews, deadlines, titles] = await Promise.all([
      prisma.compliancePeriod.findMany({ where: { status: { in: ['OPEN', 'NEEDS_INFO'] }, dueOn: { gte: since, lte: until }, task: { closedAt: null, pausedAt: null } }, orderBy: { dueOn: 'asc' }, select: { id: true, periodKey: true, dueOn: true, status: true, task: { select: { title: true, authority: true, ownerSeat: true } } } }),
      prisma.legalReview.findMany({ where: { status: 'CLEARED' }, select: { id: true, code: true, subject: true, partner: true, obligations: true } }),
      prisma.legalCaseDeadline.findMany({ where: { doneAt: null, dueOn: { gte: since, lte: until } }, orderBy: { dueOn: 'asc' }, select: { title: true, dueOn: true, case: { select: { id: true, code: true, title: true } } } }),
      seatTitles(prisma),
    ]);
    const limit = addDays(today, LEGAL_AHEAD_DAYS);
    const out: Finding[] = periods.map((p) => ({ text: `${p.task.title} kỳ ${p.periodKey}${p.task.authority ? ` gửi ${p.task.authority}` : ''} · ${titles.get(p.task.ownerSeat) ?? p.task.ownerSeat} · ${when(iso(p.dueOn), today)}${p.status === 'NEEDS_INFO' ? ' · đang bị yêu cầu bổ sung' : ''}`, href: `/ky-tuan-thu?id=${p.id}` }));
    let obligations = 0;
    for (const r of reviews) {
      for (const o of r.obligations as { content?: string; dueOn?: string | null; owner?: string; done?: boolean }[]) {
        obligations++;
        if (o.done || !o.dueOn || o.dueOn.slice(0, 10) > limit) continue;
        out.push({ text: `Nghĩa vụ hợp đồng ${r.code} · ${r.subject}${r.partner ? ` với ${r.partner}` : ''}: ${o.content ?? ''}${o.owner ? ` · phụ trách ${o.owner}` : ''} · ${when(o.dueOn.slice(0, 10), today)}`, href: `/tham-dinh-hop-dong/${r.id}` });
      }
    }
    out.push(...deadlines.map((d) => ({ text: `Vụ việc ${d.case.code} · ${d.case.title}: ${d.title} · ${when(iso(d.dueOn), today)}`, href: `/tranh-chap?id=${d.case.id}` })));
    return { checked: periods.length + obligations + deadlines.length, findings: out, facts: `Cửa sổ nhắc: đến ${dmy(limit)}.` };
  },
};

const legalQueue: StaffJob = {
  staff: 'HOME-AI-04', key: 'legal-queue', name: 'Hồ sơ chờ rà soát và ủy quyền sắp hết hạn', hour: 8,
  async gather({ prisma, today }) {
    const [reviews, authorities] = await Promise.all([
      prisma.legalReview.findMany({ where: { status: 'OPEN' }, orderBy: { dueOn: 'asc' }, select: { id: true, code: true, subject: true, partner: true, dueOn: true, round: true } }),
      prisma.signingAuthority.findMany({ where: { revokedOn: null, validTo: { gte: date(addDays(today, -SIGNING_AHEAD_DAYS)), lte: date(addDays(today, SIGNING_AHEAD_DAYS)) } }, orderBy: { validTo: 'asc' }, select: { id: true, number: true, granteeName: true, scope: true, entityCode: true, validTo: true } }),
    ]);
    const out: Finding[] = [
      ...reviews.map((r) => ({ text: `Chờ rà soát ${r.code} · ${r.subject}${r.partner ? ` · ${r.partner}` : ''}${r.round > 1 ? ` · vòng ${r.round}` : ''} · ${when(iso(r.dueOn), today)}`, href: `/ra-soat-phap-ly?id=${r.id}` })),
      ...authorities.map((a) => {
        const end = iso(a.validTo!);
        return { text: `Ủy quyền ${a.number} (${a.entityCode}) cho ${a.granteeName}: ${a.scope} · ${end < today ? `đã hết hạn ${dmy(end)}, chưa gia hạn hay thu hồi` : `hết hạn ${dmy(end)}`}`, href: `/uy-quyen-nguoi-ky?id=${a.id}` };
      }),
    ];
    return { checked: reviews.length + authorities.length, findings: out };
  },
};

/** Phụ lục I, HOME-AI-09 duty 3: the buyer is reminded a week ahead (QT-KD-03 marks 7 and 1 days before). */
const INSTALMENT_AHEAD_DAYS = 7;
const TICKET_OPEN_HOURS = 24;

const instalmentReminders: StaffJob = {
  staff: 'HOME-AI-09', key: 'instalment-reminders', name: 'Nhắc khách lịch thanh toán', hour: 8,
  write: 'For each customer found, draft one short reminder message in Vietnamese that the salesperson can send by Zalo or SMS, in the polite tone of the approved payment notice in the facts when one is given: greeting with the customer name, the unit, each instalment with amount and due date, for overdue ones a gentle note that late interest applies under the contract. Sign as «Phòng Kinh doanh», say it is an assistant draft. Never add phone numbers, ID numbers or bank account numbers; do not promise discounts or new dates.',
  async gather({ prisma, today }) {
    const window = await scheduleRows(prisma, today, {}, { dueOn: { gte: date(addDays(today, -180)), lte: date(addDays(today, INSTALMENT_AHEAD_DAYS)) } });
    const rows = window.filter((r) => r.owed > 0n);
    const byContract = new Map<string, typeof rows>();
    for (const r of rows) byContract.set(r.contract.id, [...(byContract.get(r.contract.id) ?? []), r]);
    const out: Finding[] = [...byContract.values()].map((group) => {
      const k = group[0]!.contract;
      const lines = group.map((r) => `đợt ${r.no} ${vnd(r.owed)} ${r.late > 0 ? `quá hạn ${r.late} ngày (hạn ${dmy(r.dueOn)})` : `đến hạn ${dmy(r.dueOn)}`}`);
      return { text: `${k.customer.name} · ${k.contractNo ?? k.code} · căn ${k.unit.code}: ${lines.join('; ')}`, href: `/hop-dong-ban/${k.id}`, project: k.projectCode };
    });
    const notice = await prisma.saleCustomerNotice.findFirst({ where: { kind: 'PAYMENT', status: { in: ['APPROVED', 'LISTED'] } }, orderBy: { createdAt: 'desc' }, select: { content: true } });
    return { checked: window.length, findings: out, facts: notice?.content ? `Mẫu thông báo thanh toán đã duyệt: ${notice.content.slice(0, 800)}` : undefined };
  },
};

const openTickets: StaffJob = {
  staff: 'HOME-AI-09', key: 'open-tickets', name: 'Yêu cầu, khiếu nại mở quá 24 giờ', hour: 9,
  async gather({ prisma, now }) {
    const tickets = await prisma.saleTicket.findMany({
      where: { status: { in: ['OPEN', 'IN_PROGRESS', 'ESCALATED'] } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, code: true, kind: true, title: true, status: true, urgent: true, createdAt: true, answeredAt: true, respondBy: true, resolveBy: true, projectCode: true, customer: { select: { name: true } } },
    });
    const old = tickets.filter((t) => now.getTime() - t.createdAt.getTime() > TICKET_OPEN_HOURS * 3_600_000);
    return {
      checked: tickets.length,
      findings: old.map((t) => {
        const hours = Math.floor((now.getTime() - t.createdAt.getTime()) / 3_600_000);
        const sla = [respondLate(t, now) && 'quá hạn phản hồi', resolveLate(t, now) && 'quá hạn xử lý'].filter(Boolean).join(', ');
        return { text: `${t.code}${t.urgent ? ' (khẩn)' : ''} · ${t.customer.name}: ${t.title} · mở ${hours >= 48 ? `${Math.floor(hours / 24)} ngày` : `${hours} giờ`}${sla ? ` · ${sla}` : ''}`, href: `/cham-soc-khach-hang?id=${t.id}`, project: t.projectCode };
      }),
    };
  },
};

const SOURCE: Record<string, string> = { ADS: 'Quảng cáo', FACEBOOK: 'Facebook', ZALO: 'Zalo', WEBSITE: 'Website', AGENT: 'Đại lý', REFERRAL: 'Giới thiệu', EVENT: 'Sự kiện', WALK_IN: 'Khách vãng lai', OTHER: 'Khác' };
/** A lead nobody called within this many days after it came in or was assigned is chased. */
const LEAD_IDLE_DAYS = 2;

const leadFunnel: StaffJob = {
  staff: 'HOME-AI-10', key: 'lead-funnel', name: 'Phân tích phễu khách hàng tiềm năng tuần', hour: 8, weekday: 1,
  write: 'Write a short weekly campaign analysis in Vietnamese for the marketing lead: a table-like list of sources and campaigns with new, contacted and converted leads and cost per lead where spend is known; name the best and the weakest channel; list campaigns spending without leads; end with three concrete suggestions to lower cost per lead. Use only the figures given.',
  async gather({ prisma, today }) {
    const from = date(addDays(today, -7));
    const [leads, campaigns, spend] = await Promise.all([
      prisma.saleLead.findMany({ where: { createdAt: { gte: from, lt: date(today) } }, select: { source: true, status: true, contactedAt: true, campaignId: true } }),
      prisma.saleCampaign.findMany({ where: { fromOn: { lt: date(today) }, toOn: { gte: from }, status: 'APPROVED' }, select: { id: true, code: true, name: true, channel: true, spent: true, projectCode: true, _count: { select: { leads: true } } } }),
      prisma.saleChannelSpend.findMany({ where: { weekOf: { gte: from, lt: date(today) } }, select: { source: true, amount: true } }),
    ]);
    type Funnel = { leads: number; contacted: number; converted: number };
    const add = (m: Map<string, Funnel>, k: string, l: (typeof leads)[number]) => {
      const x = m.get(k) ?? { leads: 0, contacted: 0, converted: 0 };
      x.leads++;
      if (l.contactedAt || ['CONTACTED', 'QUALIFIED', 'CONVERTED'].includes(l.status)) x.contacted++;
      if (l.status === 'CONVERTED') x.converted++;
      m.set(k, x);
    };
    const bySource = new Map<string, Funnel>();
    const byCampaign = new Map<string, Funnel>();
    for (const l of leads) { add(bySource, l.source, l); if (l.campaignId) add(byCampaign, l.campaignId, l); }
    const spent = new Map<string, number>();
    for (const s of spend) spent.set(s.source, (spent.get(s.source) ?? 0) + Number(s.amount));
    const line = (f: Funnel) => `${f.leads} mới, ${f.contacted} đã liên hệ, ${f.converted} chuyển đổi`;
    const out: Finding[] = [...bySource].map(([src, f]) => ({ text: `Nguồn ${SOURCE[src] ?? src}: ${line(f)}${spent.get(src) ? ` · chi ${vnd(spent.get(src)!)}, ${vnd(Math.round(spent.get(src)! / f.leads))}/lead` : ''}`, href: '/lead' }));
    for (const c of campaigns) {
      const f = byCampaign.get(c.id);
      if (f) out.push({ text: `Chiến dịch ${c.code} · ${c.name}: ${line(f)}${Number(c.spent) ? ` · đã chi ${vnd(c.spent)}` : ''}`, href: '/marketing', project: c.projectCode });
      else if (Number(c.spent) > 0 && c._count.leads === 0) out.push({ text: `Chiến dịch ${c.code} · ${c.name} (${c.channel}) đã chi ${vnd(c.spent)} nhưng chưa có lead nào`, href: '/marketing', project: c.projectCode });
    }
    for (const [src, amount] of spent) if (!bySource.has(src) && amount > 0) out.push({ text: `Nguồn ${SOURCE[src] ?? src} chi ${vnd(amount)} trong tuần nhưng không có lead`, href: '/marketing' });
    return { checked: leads.length + campaigns.length, findings: out, facts: `Tuần ${dmy(addDays(today, -7))}–${dmy(addDays(today, -1))}: ${leads.length} lead mới, tổng chi theo kênh ${vnd([...spent.values()].reduce((s, x) => s + x, 0))}.` };
  },
};

const idleLeads: StaffJob = {
  staff: 'HOME-AI-10', key: 'idle-leads', name: 'Khách tiềm năng chưa được phân công hoặc chưa liên hệ', hour: 9,
  async gather({ prisma, now }) {
    const leads = await prisma.saleLead.findMany({
      where: { status: { in: ['NEW', 'ASSIGNED'] }, contactedAt: null, doNotContact: false, duplicateOf: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, code: true, name: true, source: true, score: true, status: true, assignedToId: true, assignedAt: true, createdAt: true, projectCode: true },
    });
    const idle = (from: Date) => Math.floor((now.getTime() - from.getTime()) / DAY);
    const out: Finding[] = [];
    for (const l of leads) {
      const days = idle(l.assignedAt ?? l.createdAt);
      if (days < LEAD_IDLE_DAYS) continue;
      out.push({ text: `${l.code} · ${l.name} (${SOURCE[l.source] ?? l.source}, điểm ${l.score}): ${l.assignedToId ? `đã giao ${days} ngày chưa liên hệ` : `chưa phân công sau ${days} ngày`}`, href: `/lead?id=${l.id}`, project: l.projectCode });
    }
    return { checked: leads.length, findings: out };
  },
};

const staffDates: StaffJob = {
  staff: 'HOME-AI-11', key: 'staff-dates', name: 'Hạn hợp đồng lao động, chứng chỉ, thử việc', hour: 7,
  async gather({ prisma, today }) {
    const since = date(addDays(today, -30));
    const [contracts, certs, probations] = await Promise.all([
      prisma.labourContract.findMany({ where: { endsOn: { gte: since, lte: date(addDays(today, CONTRACT_NOTICE_DAYS)) } }, select: { userId: true, number: true, endsOn: true } }),
      prisma.certificate.findMany({ where: { expiresOn: { gte: since, lte: date(addDays(today, CERTIFICATE_NOTICE_DAYS)) } }, select: { userId: true, name: true, expiresOn: true, required: true } }),
      prisma.employeeRecord.findMany({ where: { leftOn: null, probationUntil: { gte: date(today), lte: date(addDays(today, PROBATION_NOTICE_DAYS)) } }, select: { userId: true, probationUntil: true } }),
    ]);
    const ids = [...new Set([...contracts, ...certs, ...probations].map((x) => x.userId))];
    const [people, renewed, records] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true, fullName: true } }),
      prisma.labourContract.findMany({ where: { userId: { in: contracts.map((c) => c.userId) }, OR: [{ endsOn: null }, { endsOn: { gt: date(addDays(today, CONTRACT_NOTICE_DAYS)) } }] }, select: { userId: true } }),
      prisma.employeeRecord.findMany({ where: { userId: { in: ids }, leftOn: { not: null } }, select: { userId: true } }),
    ]);
    const name = new Map(people.map((u) => [u.id, u.fullName]));
    const skip = new Set([...renewed.map((r) => r.userId), ...records.map((r) => r.userId)]);
    const left = new Set(records.map((r) => r.userId));
    const out: Finding[] = [];
    for (const c of contracts) {
      if (!name.has(c.userId) || skip.has(c.userId)) continue;
      const end = iso(c.endsOn!);
      out.push({ text: `${name.get(c.userId)}: hợp đồng lao động${c.number ? ` ${c.number}` : ''} ${end < today ? `đã hết hạn ${dmy(end)}, chưa có hợp đồng mới` : `hết hạn ${dmy(end)}`}`, href: `/ho-so-nhan-su/${c.userId}` });
    }
    for (const c of certs) {
      if (!name.has(c.userId) || left.has(c.userId)) continue;
      const end = iso(c.expiresOn!);
      out.push({ text: `${name.get(c.userId)}: chứng chỉ ${c.name}${c.required ? ' (bắt buộc)' : ''} ${end < today ? `đã hết hạn ${dmy(end)}` : `hết hạn ${dmy(end)}`}`, href: `/ho-so-nhan-su/${c.userId}` });
    }
    for (const p of probations) if (name.has(p.userId)) out.push({ text: `${name.get(p.userId)}: hết thử việc ${dmy(p.probationUntil)}, cần đánh giá`, href: `/ho-so-nhan-su/${p.userId}` });
    return { checked: contracts.length + certs.length + probations.length, findings: out };
  },
};

const lateLetters: StaffJob = {
  staff: 'HOME-AI-11', key: 'late-letters', name: 'Công văn chưa giao hoặc quá hạn xử lý', hour: 8,
  async gather({ prisma, today }) {
    const { unassigned, open, signed } = await overdueLetters(prisma, today);
    const handlers = new Map((await prisma.user.findMany({ where: { id: { in: open.flatMap((l) => (l.assigneeId ? [l.assigneeId] : [])) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const reg = (l: { seq: number | null; number: string }) => (l.seq ? `số đến ${l.seq}` : l.number || 'chưa số');
    const out: Finding[] = [
      ...unassigned.map((l) => ({ text: `Công văn đến ${reg(l)} của ${l.counterpart}: ${l.subject} · nhận ${dmy(l.receivedOn)}, chưa giao người xử lý${l.urgent ? ' (khẩn)' : ''}`, href: `/van-thu/${l.id}`, project: l.projectCode })),
      ...open.map((l) => ({ text: `Công văn đến ${reg(l)} của ${l.counterpart}: ${l.subject} · ${l.assigneeId ? `${handlers.get(l.assigneeId) ?? ''} xử lý, ` : ''}${when(iso(l.replyDue!), today)}`, href: `/van-thu/${l.id}`, project: l.projectCode })),
      ...signed.map((l) => ({ text: `Công văn đi ${l.number || 'chưa số'}: ${l.subject} · ký ${dmy(l.signedAt)}, chưa phát hành`, href: `/van-thu/${l.id}`, project: l.projectCode })),
    ];
    return { checked: unassigned.length + open.length + signed.length, findings: out };
  },
};

const attendanceGaps: StaffJob = {
  staff: 'HOME-AI-11', key: 'attendance-gaps', name: 'Chấm công bất thường hôm qua', hour: 9,
  async gather({ prisma, today }) {
    const yesterday = addDays(today, -1);
    const punches = await prisma.attendancePunch.findMany({ where: { day: date(yesterday) }, select: { userId: true, kind: true, offSite: true, place: true } });
    const byUser = new Map<string, typeof punches>();
    for (const p of punches) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);
    const names = new Map((await prisma.user.findMany({ where: { id: { in: [...byUser.keys()] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const out: Finding[] = [];
    for (const [userId, mine] of byUser) {
      const issues = [!mine.some((p) => p.kind === 'IN') && 'thiếu giờ vào', !mine.some((p) => p.kind === 'OUT') && 'thiếu giờ ra', mine.some((p) => p.offSite) && 'chấm ngoài điểm làm việc'].filter(Boolean);
      if (issues.length) out.push({ text: `${names.get(userId) ?? ''} ngày ${dmy(yesterday)}: ${issues.join(', ')}`, href: `/bang-cong?month=${yesterday.slice(0, 7)}` });
    }
    return { checked: byUser.size, findings: out };
  },
};

/** SHARED_OWNER titles quote the shared phone or bank account; the draft names the partners only. */
const hitText = (h: { rule: keyof typeof RULES; title: string; detail: string }) =>
  h.rule === 'SHARED_OWNER' ? `${RULES[h.rule]}: ${h.title.split(':')[0]} · ${h.detail}` : `${RULES[h.rule]}: ${h.title} · ${h.detail}`;

const controlRules: StaffJob = {
  staff: 'HOME-AI-12', key: 'control-rules', name: 'Bất thường theo bộ quy tắc hậu kiểm', hour: 6,
  async gather({ prisma, now }) {
    const hits = await findHits(prisma, now);
    const byRule = new Map<string, number>();
    for (const h of hits) byRule.set(h.rule, (byRule.get(h.rule) ?? 0) + 1);
    return {
      checked: hits.length,
      findings: hits.map((h) => ({ text: hitText(h), href: h.link ?? '/canh-bao', project: h.projectCode })),
      facts: [...byRule].map(([r, n]) => `${RULES[r as keyof typeof RULES]}: ${n}`).join('; '),
    };
  },
};

const ACCESS_STATUS: Record<string, string> = { PENDING: 'chờ duyệt', APPLIED: 'đã áp dụng', REJECTED: 'bị từ chối' };

const controlReport: StaffJob = {
  staff: 'HOME-AI-12', key: 'control-report', name: 'Báo cáo kiểm soát nháp', hour: 7, weekday: 1,
  write: 'Draft the internal control report in Vietnamese for HOME-IC-01 (monthly format, covering the last 30 days): 1) open anomalies grouped by rule with counts and the largest amounts, 2) changes to seat permissions, flagging rights added without an approved request, 3) points to verify next. Neutral, factual, no conclusions about people; it goes only to IC-01 and the Ban Kiểm soát.',
  async gather({ prisma, now }) {
    const since = new Date(now.getTime() - 30 * DAY);
    const [anomalies, changes, titles] = await Promise.all([
      prisma.controlAnomaly.findMany({ where: { status: { in: ['NEW', 'CHECKING'] } }, orderBy: { detectedAt: 'desc' }, take: 200, select: { id: true, rule: true, title: true, amount: true, link: true, projectCode: true, status: true } }),
      prisma.accessChange.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 100, select: { positionCode: true, before: true, after: true, status: true, requestedById: true, createdAt: true } }),
      seatTitles(prisma),
    ]);
    const names = new Map((await prisma.user.findMany({ where: { id: { in: changes.map((c) => c.requestedById) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const out: Finding[] = anomalies.map((a) => ({ text: `${RULES[a.rule as keyof typeof RULES] ?? a.rule}: ${a.title}${a.amount ? ` · ${vnd(a.amount)}` : ''}${a.status === 'CHECKING' ? ' · đang kiểm tra' : ''}`, href: a.link ?? '/canh-bao', project: a.projectCode }));
    for (const c of changes) {
      const before = (c.before as { permissions?: string[] }).permissions ?? [];
      const after = (c.after as { permissions?: string[] }).permissions ?? [];
      const added = after.filter((p) => !before.includes(p));
      const removed = before.filter((p) => !after.includes(p));
      out.push({ text: `Đổi quyền ${titles.get(c.positionCode) ?? c.positionCode} ngày ${dmy(c.createdAt)} do ${names.get(c.requestedById) ?? ''}: ${[added.length && `thêm ${added.join(', ')}`, removed.length && `bỏ ${removed.join(', ')}`].filter(Boolean).join('; ') || 'đổi vai duyệt'} · ${ACCESS_STATUS[c.status] ?? c.status}`, href: '/nhat-ky-truy-cap?tab=changes' });
    }
    return { checked: anomalies.length + changes.length, findings: out, facts: `Kỳ báo cáo: ${dmy(since)}–${dmy(now)}; ${anomalies.length} bất thường đang mở, ${changes.length} lần đổi quyền.` };
  },
};

/** HOME-AI-01, 04, 09, 10, 11, 12: direction, legal, sales, office and control. */
export const OFFICE_JOBS: StaffJob[] = [approvalsSla, weeklyBrief, legalDeadlines, legalQueue, instalmentReminders, openTickets, leadFunnel, idleLeads, staffDates, lateLetters, attendanceGaps, controlRules, controlReport];
