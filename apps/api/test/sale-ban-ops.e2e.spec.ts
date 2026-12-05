import { randomUUID } from 'node:crypto';
import { auditSettled } from '../src/audit/audit.interceptor';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { banOpsReminders } from '../src/sale/ban-ops-reminders';
import { bulkPrice } from '../src/sale/ban-stock.controller';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const thisYear = Number(today.slice(0, 4));
const monthOf = (d: string) => d.slice(0, 7);
const lastMonth = monthOf(addDays(`${today.slice(0, 8)}01`, -1));
const before = (m: string, n: number) => { let x = m; for (let i = 0; i < n; i++) x = monthOf(addDays(`${x}-01`, -1)); return x; };
const RULES = { holdHours: 72, holdAmount: 0, graceDays: 10, lateRatePerDay: 0.05, commissionAfter: 1, staffCommission: 0.5, account: 'VCB 0011' };

describe('Ban Dự án Kinh doanh: budget, KPI, reports, data control and the QT-01/02 and Chương IV leftovers', () => {
  beforeEach(async () => {
    await ctx.prisma.project.createMany({ data: [{ code: '05', name: 'ECO', search: 'eco' }, { code: '06', name: 'TNS', search: 'tns' }] });
    await ctx.prisma.legalEntity.create({ data: { code: 'TN', name: 'Thống Nhất', search: 'tn' } });
  });

  const approve = (id: string, cookie: string) => http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send({ note: 'Quyết định 01/TGĐ' });
  const remind = (at = new Date()) => banOpsReminders(ctx.app.get(PrismaService), ctx.app.get(NotificationsService), at, async (key, people, msg) => {
    if (!(await ctx.prisma.reminderLog.createMany({ data: [{ key }], skipDuplicates: true })).count) return;
    await ctx.app.get(NotificationsService).notify(people, msg);
  });
  const bells = (userId: string, text: string) => ctx.prisma.notification.count({ where: { userId, title: { contains: text } } });
  const steps = async (id: string) => (await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id }, include: { steps: { orderBy: { order: 'asc' } } } }));
  const file = (ownerType: string, ownerId: string, by: string) => ctx.prisma.storedFile.create({ data: { ownerType, ownerId, documentId: randomUUID(), version: 1, name: 'hd.pdf', mime: 'application/pdf', size: 1, sha256: 'x', storageKey: randomUUID(), uploadedById: by } });

  async function setUp() {
    const head = await signInAs('gdban', ['HOME-BKD-01']);
    const mkt = await signInAs('mktban', ['HOME-BKD-02']);
    const lease = await signInAs('qlthue', ['HOME-BKD-03']);
    const acct = await signInAs('ktban', ['HOME-BKD-04']);
    const s1 = await signInAs('tuvan1', ['HOME-BKD-05']);
    const care = await signInAs('cskh', ['HOME-BKD-06']);
    const titles = await signInAs('sodo', ['HOME-BKD-07']);
    const ceo = await signInAs('tgd', ['HOME-BOD-01']);
    const fin = await signInAs('ketoan', ['HOME-FIN-02']);
    const hr = await signInAs('nhansu', ['HOME-ADM-03']);
    await http().put('/sale/settings/05').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', bands: { A: 2, B: 3, C: 2, D: 5 } }).expect(200);
    return { head, mkt, lease, acct, s1, care, titles, ceo, fin, hr };
  }

  async function unit(code: string, o: { status?: 'AVAILABLE' | 'CONTRACTED' | 'LEASED'; group?: string; legal?: boolean } = {}) {
    return ctx.prisma.saleUnit.create({ data: { projectCode: '05', block: 'A', code, kind: 'Căn hộ', status: o.status ?? 'CONTRACTED', group: o.group ?? 'C', floorArea: 80, ...(o.legal !== false && { legalLevel: 'READY' }) } });
  }

  /** A signed contract of 2 bn before VAT, 2.2 bn with it, in two installments. */
  async function contract(code: string, salesUserId: string, o: { signedOn?: string; bookingId?: string; second?: number } = {}) {
    const u = await unit(`U-${code}`);
    const c = await ctx.prisma.saleCustomer.create({ data: { code: `KH-${code}`, name: `Khách ${code}`, phone: `09${code.padStart(8, '0')}` } });
    return ctx.prisma.saleContract.create({
      data: {
        code: `HD-${code}`, contractNo: `HĐ-${code}`, projectCode: '05', unitId: u.id, customerId: c.id, salesUserId, bookingId: o.bookingId ?? null, price: 2_000_000_000, total: 2_200_000_000, vatAmount: 200_000_000,
        status: 'SIGNED', signedOn: new Date(o.signedOn ?? today), createdById: salesUserId,
        installments: { create: [{ no: 1, title: 'Ký hợp đồng', amount: 660_000_000, dueOn: new Date(o.signedOn ?? today) }, { no: 2, title: 'Bàn giao', amount: o.second ?? 1_540_000_000, dueOn: new Date(addDays(today, 90)) }] },
      },
      include: { installments: { orderBy: { no: 'asc' } }, customer: true, unit: true },
    });
  }

  it('keeps the Ban budget by item and month, routes its spending by the Ban threshold, takes urgent phone approvals and moves money between items', async () => {
    const { head, acct, s1, ceo } = await setUp();
    const months = Array.from({ length: 12 }, () => 10_000_000);
    const body = (name: string, category: string) => ({ scope: 'BAN', fiscalYear: thisYear, category, name, months });
    await http().post('/finance/budgets').set('Cookie', s1.cookie).send(body('Quảng cáo', 'Marketing')).expect(403);
    await http().post('/finance/budgets').set('Cookie', acct.cookie).send({ scope: 'OPERATING', fiscalYear: thisYear, departmentCode: 'BKD', category: 'Pháp lý', name: 'x', amount: '1' }).expect(403);
    await http().post('/finance/budgets').set('Cookie', acct.cookie).send(body('Quảng cáo', 'Nhân sự')).expect(400);
    const mkt = (await http().post('/finance/budgets').set('Cookie', acct.cookie).send(body('Quảng cáo số', 'Marketing')).expect(201)).body;
    const ops = (await http().post('/finance/budgets').set('Cookie', head.cookie).send({ ...body('Văn phòng phẩm', 'Vận hành Ban'), months: Array.from({ length: 12 }, () => 5_000_000) }).expect(201)).body;
    expect(mkt.pendingAmount).toBe('120000000');
    await http().get('/finance/budgets?scope=OPERATING').set('Cookie', acct.cookie).expect(403);

    // Step 2: the CEO approves the Ban's budget (Kế toán Ban prepared it, so its own check step drops).
    const sent = (await http().post('/finance/budgets/submit').set('Cookie', acct.cookie).send({ scope: 'BAN', year: thisYear, reason: 'Ngân sách năm của Ban' }).expect(201)).body;
    const req = await steps(sent.approvalId);
    expect([req.ruleCode, req.steps.map((x) => x.positionCode)]).toEqual(['BUDGET_BAN', ['HOME-BOD-01']]);
    await approve(sent.approvalId, ceo.cookie).expect(200);
    const list = (await http().get(`/finance/budgets?scope=BAN&year=${thisYear}`).set('Cookie', head.cookie).expect(200)).body;
    expect(list.rows.map((r: { name: string; amount: string; months: number[] }) => [r.name, r.amount, r.months[0]])).toEqual([['Quảng cáo số', '120000000', 10_000_000], ['Văn phòng phẩm', '60000000', 5_000_000]]);

    // (b): up to 10 % of the item that receives is the Giám đốc Ban's, more goes to the CEO; money moves within one month.
    await http().post('/finance/budgets/transfer').set('Cookie', acct.cookie).send({ fromId: mkt.id, toId: ops.id, amount: '5000000', reason: 'Bù văn phòng phẩm' }).expect(400);
    await http().post('/finance/budgets/transfer').set('Cookie', acct.cookie).send({ fromId: mkt.id, toId: ops.id, amount: '20000000', month: 12, reason: 'x' }).expect(400);
    const t1 = (await http().post('/finance/budgets/transfer').set('Cookie', acct.cookie).send({ fromId: mkt.id, toId: ops.id, amount: '5000000', month: 12, reason: 'Bù văn phòng phẩm' }).expect(201)).body;
    expect(t1.percent).toBeCloseTo(8.33, 2);
    expect([(await steps(t1.approvalId)).ruleCode, (await steps(t1.approvalId)).steps.map((x) => x.positionCode)]).toEqual(['BUDGET_TRANSFER_BAN', ['HOME-BKD-01']]);
    await approve(t1.approvalId, head.cookie).expect(200);
    const moved = (await http().get(`/finance/budgets?scope=BAN&year=${thisYear}`).set('Cookie', head.cookie).expect(200)).body.rows;
    expect(moved.map((r: { months: number[]; amount: string }) => [r.months[11], r.amount])).toEqual([[5_000_000, '115000000'], [10_000_000, '65000000']]);
    const t2 = (await http().post('/finance/budgets/transfer').set('Cookie', acct.cookie).send({ fromId: mkt.id, toId: ops.id, amount: '9000000', month: 1, reason: 'Thuê kho' }).expect(201)).body;
    expect((await steps(t2.approvalId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-01', 'HOME-BOD-01']);

    // Step 5: within budget up to 20 million Kế toán Ban checks and the Giám đốc Ban approves; above it the CEO.
    const spend = async (amount: number, o: { files?: boolean; line?: string } = {}) => {
      const s = (await http().post('/finance/spends').set('Cookie', s1.cookie).send({ kind: 'EXPENSE', entityCode: 'TN', budgetLineId: o.line ?? mkt.id, payee: 'Công ty Quảng cáo', purpose: 'Chạy quảng cáo tháng', amount: String(amount), dueOn: today }).expect(201)).body;
      if (o.files !== false) await file('spend', s.id, s1.user.id);
      return s;
    };
    const small = await spend(15_000_000);
    const a = (await http().post(`/finance/spends/${small.id}/submit`).set('Cookie', s1.cookie).send({}).expect(201)).body;
    expect([(await steps(a.approvalRequestId)).ruleCode, (await steps(a.approvalRequestId)).steps.map((x) => x.positionCode)]).toEqual(['SPEND_BAN', ['HOME-BKD-04', 'HOME-BKD-01']]);
    const large = await spend(30_000_000);
    const b = (await http().post(`/finance/spends/${large.id}/submit`).set('Cookie', s1.cookie).send({}).expect(201)).body;
    expect((await steps(b.approvalRequestId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-01', 'HOME-BKD-04', 'HOME-FIN-01', 'HOME-BOD-01']);
    const over = await spend(90_000_000);
    await http().post(`/finance/spends/${over.id}/submit`).set('Cookie', s1.cookie).send({}).expect(409);
    const c = (await http().post(`/finance/spends/${over.id}/submit`).set('Cookie', s1.cookie).send({ overReason: 'Chiến dịch mở bán nhóm D' }).expect(201)).body;
    expect((await steps(c.approvalRequestId)).ruleCode).toBe('SPEND_BAN_OVER');

    // (a): approved by phone, papers to follow within two days; past that the preparer, Kế toán Ban and the Giám đốc Ban hear.
    const urgent = await spend(4_000_000, { files: false, line: ops.id });
    await http().post(`/finance/spends/${urgent.id}/submit`).set('Cookie', s1.cookie).send({}).expect(409);
    const u = (await http().post(`/finance/spends/${urgent.id}/submit`).set('Cookie', s1.cookie).send({ urgent: true, phoneApprovedOn: addDays(today, -3) }).expect(201)).body;
    expect(u).toMatchObject({ urgent: true, status: 'IN_APPROVAL' });
    expect((await steps(u.approvalRequestId)).title).toContain('Khẩn, đã duyệt qua điện thoại');
    await remind();
    expect(await bells(s1.user.id, 'Chưa hoàn thiện chứng từ')).toBe(1);
    expect(await bells(head.user.id, 'Chưa hoàn thiện chứng từ')).toBe(1);

    // Step 7: the month's execution: budget against committed and paid, and the year left.
    const m = Number(today.slice(5, 7));
    const rep = (await http().get(`/finance/budgets/ban-report?year=${thisYear}&month=${m}`).set('Cookie', head.cookie).expect(200)).body;
    expect(rep.rows.find((r: { name: string }) => r.name === 'Quảng cáo số')).toMatchObject({ monthCommitted: 135_000_000, state: 'over' });
    expect(rep.outside).toBe(1);
    await http().get(`/finance/budgets/ban-report?year=${thisYear}`).set('Cookie', s1.cookie).expect(403);
  });

  it('assigns monthly KPI per person, reads actuals from the data, closes, approves, sends to HR, flags three low months and feeds the support fund', async () => {
    const { head, mkt, acct, s1, care, hr } = await setUp();
    const item = (metric: string, weight: number, target: number, name = 'Chỉ tiêu') => ({ metric, name, weight, target });
    await http().post('/sale/ban-kpi').set('Cookie', s1.cookie).send({ month: lastMonth, userId: s1.user.id, items: [item('SIGNED_VALUE', 100, 1)] }).expect(403);
    await http().post('/sale/ban-kpi').set('Cookie', head.cookie).send({ month: lastMonth, userId: s1.user.id, items: [item('SIGNED_VALUE', 50, 1e9), item('DEPOSITS', 40, 2)] }).expect(400);
    const tpl = (await http().get(`/sale/ban-kpi/template?userId=${s1.user.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect(tpl.items.map((i: { metric: string }) => i.metric)).toEqual(['SIGNED_VALUE', 'COLLECTED', 'VISIT_TO_DEPOSIT']);
    const k1 = (await http().post('/sale/ban-kpi').set('Cookie', head.cookie).send({ month: lastMonth, userId: s1.user.id, items: [item('SIGNED_VALUE', 60, 1e9, 'Doanh thu ký'), item('DEPOSITS', 40, 2, 'Số cọc')] }).expect(201)).body;
    const k2 = (await http().post('/sale/ban-kpi').set('Cookie', head.cookie).send({ month: lastMonth, userId: mkt.user.id, items: [item('QUALIFIED_LEADS', 100, 4)] }).expect(201)).body;
    // (b): a newcomer's first month is set by the work.
    await http().post('/sale/ban-kpi').set('Cookie', head.cookie).send({ month: lastMonth, userId: care.user.id, newcomer: true, items: [item('TICKETS_24H', 100, 95)] }).expect(400);
    const k3 = (await http().post('/sale/ban-kpi').set('Cookie', head.cookie).send({ month: lastMonth, userId: care.user.id, newcomer: true, items: [item('MANUAL', 100, 10, 'Hồ sơ khách hàng hoàn thiện')] }).expect(201)).body;
    expect((await http().post('/sale/ban-kpi/assign').set('Cookie', head.cookie).send({ month: lastMonth }).expect(200)).body.assigned).toBe(3);
    expect(await bells(s1.user.id, 'đã được giao')).toBe(1);
    await http().post(`/sale/ban-kpi/${k1.id}/ack`).set('Cookie', mkt.cookie).expect(403);
    await http().post(`/sale/ban-kpi/${k1.id}/ack`).set('Cookie', s1.cookie).expect(200);
    await http().patch(`/sale/ban-kpi/${k1.id}`).set('Cookie', head.cookie).send({ items: [item('SIGNED_VALUE', 60, 1e9, 'Doanh thu ký'), item('DEPOSITS', 40, 1, 'Số cọc')] }).expect(400);

    // The month's data: s1 signed 2 bn (capped at 120 %), no deposit; marketing qualified 2 of 4.
    await contract('301', s1.user.id, { signedOn: `${lastMonth}-12` });
    for (const n of [1, 2]) await ctx.prisma.saleLead.create({ data: { code: `LD-${n}`, name: `K${n}`, phone: `091200000${n}`, projectCode: '05', status: 'ASSIGNED', screenedAt: new Date(`${lastMonth}-10T03:00:00Z`) } });
    const live = (await http().get(`/sale/ban-kpi?month=${lastMonth}`).set('Cookie', head.cookie).expect(200)).body;
    expect(live.rows.find((r: { userId: string }) => r.userId === s1.user.id).sheet).toMatchObject({ score: 72, payRate: 72 });
    // Earlier months below the floor for marketing.
    for (const [m, score] of [[before(lastMonth, 1), 60], [before(lastMonth, 2), 65]] as const) {
      await ctx.prisma.saleBanKpiMonth.create({ data: { month: m, status: 'SENT' } });
      await ctx.prisma.saleBanKpi.create({ data: { month: m, userId: mkt.user.id, positionCode: 'HOME-BKD-02', items: [], score, assignedAt: new Date(), createdById: head.user.id } });
    }

    // Step 5: Kế toán Ban types the work-based result, then closes; the month locks the sheets.
    await http().post('/sale/ban-kpi/close').set('Cookie', head.cookie).send({ month: lastMonth }).expect(403);
    await http().post('/sale/ban-kpi/close').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(400);
    await http().post(`/sale/ban-kpi/${k3.id}/manual`).set('Cookie', acct.cookie).send({ actuals: [9] }).expect(200);
    expect((await http().post('/sale/ban-kpi/close').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(200)).body).toMatchObject({ closed: 3, low: 1 });
    expect(await bells(head.user.id, 'dưới 70 % KPI 3 tháng liền')).toBe(1);
    const closed = (await http().get(`/sale/ban-kpi?month=${lastMonth}`).set('Cookie', acct.cookie).expect(200)).body;
    const row = (id: string) => closed.rows.find((r: { userId: string }) => r.userId === id);
    expect([row(s1.user.id).sheet.score, row(mkt.user.id).sheet.payRate, row(care.user.id).sheet.score, row(mkt.user.id).low]).toEqual([72, 0, 90, true]);
    await http().patch(`/sale/ban-kpi/${k2.id}`).set('Cookie', head.cookie).send({ items: [item('QUALIFIED_LEADS', 100, 2)], adjustNote: 'x' }).expect(409);

    // Each person confirms or complains; a complaint waits for the Giám đốc Ban before the month goes up.
    await http().post(`/sale/ban-kpi/${k1.id}/confirm`).set('Cookie', s1.cookie).send({}).expect(200);
    await http().post(`/sale/ban-kpi/${k2.id}/confirm`).set('Cookie', mkt.cookie).send({ complaint: 'Hai khách đạt chuẩn ngày 30 chưa được tính' }).expect(200);
    await http().post('/sale/ban-kpi/submit').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(409);
    const ans = (await http().post(`/sale/ban-kpi/${k2.id}/answer`).set('Cookie', head.cookie).send({ answer: 'Đã xem nhật ký, tính thêm 1 khách', actuals: [3] }).expect(200)).body;
    expect(Number(ans.score)).toBe(75);
    const sub = (await http().post('/sale/ban-kpi/submit').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(200)).body;
    expect((await steps(sub.approvalRequestId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-01']);
    await http().post('/sale/ban-kpi/send').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(409);
    await approve(sub.approvalRequestId, head.cookie).expect(200);
    await http().post('/sale/ban-kpi/send').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(200);
    expect(await bells(hr.user.id, 'gửi kết quả KPI')).toBe(1);
    const mine = (await http().get('/sale/ban-kpi/mine').set('Cookie', s1.cookie).expect(200)).body;
    expect(mine.items[0]).toMatchObject({ month: lastMonth, score: 72, monthStatus: 'SENT' });

    // QT-12: the support fund takes the KPI scores; typing points is refused.
    const sheet = (await http().post('/sale/ban-commissions').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(201)).body;
    expect(Object.fromEntries(sheet.points.map((p: { userId: string; points: number }) => [p.userId, p.points]))).toEqual({ [mkt.user.id]: 75, [care.user.id]: 90 });
    expect(sheet.pointsFromKpi).toBe(true);
    await http().put(`/sale/ban-commissions/${sheet.id}/points`).set('Cookie', acct.cookie).send({ points: { [mkt.user.id]: 1 } }).expect(409);
  });

  it('plans the year, locks the week at 16:00 Friday, shows later changes as differences, sends BM-23 and a same-day report to the CEO', async () => {
    const { head, acct, s1, ceo } = await setUp();
    // The weekly report counts in the month of its Friday; a week across two months belongs to the second.
    const friday = addDays(today, 4 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const m = Number(friday.slice(5, 7));
    const other = m === 12 ? 11 : 12;
    const sameMonth = friday.slice(0, 7) === today.slice(0, 7);
    await http().put(`/sale/ban-plan/${thisYear}`).set('Cookie', s1.cookie).send({ months: [] }).expect(403);
    await http().put(`/sale/ban-plan/${thisYear}`).set('Cookie', head.cookie).send({ months: [{ month: m, values: { NOPE: 1 } }] }).expect(400);
    await http().put(`/sale/ban-plan/${thisYear}`).set('Cookie', head.cookie).send({ months: [{ month: m, values: { QUALIFIED_LEADS: 40, SIGNED_VALUE: 5e9, OCCUPANCY: 80 } }, { month: other, values: { OCCUPANCY: 85, QUALIFIED_LEADS: 50 } }] }).expect(200);
    const plan = (await http().post(`/sale/ban-plan/${thisYear}/submit`).set('Cookie', head.cookie).expect(200)).body;
    expect(plan.status).toBe('IN_APPROVAL');
    const pr = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'SALE_PLAN_BAN' }, include: { steps: true } });
    expect(pr.steps.map((x) => x.positionCode)).toEqual(['HOME-BOD-01']);
    await approve(pr.id, ceo.cookie).expect(200);

    await http().post('/sale/ban-reports/lock').set('Cookie', s1.cookie).send({}).expect(403);
    const locked = (await http().post('/sale/ban-reports/lock').set('Cookie', acct.cookie).send({}).expect(200)).body;
    // A lead qualified after the lock shows as a difference, the locked figure stays.
    await ctx.prisma.saleLead.create({ data: { code: 'LD-9', name: 'K9', phone: '0912000009', projectCode: '05', status: 'ASSIGNED', screenedAt: new Date() } });
    const rep = (await http().get(`/sale/ban-reports/${locked.id}`).set('Cookie', s1.cookie).expect(200)).body;
    const leads = rep.rows.find((r: { key: string }) => r.key === 'QUALIFIED_LEADS');
    expect(leads).toMatchObject({ week: 0, monthPlan: 40, yearPlan: 90, diff: { week: 1, month: sameMonth ? 1 : 0, year: 1 } });
    expect(rep.rows.find((r: { key: string }) => r.key === 'OCCUPANCY')).toMatchObject({ monthPlan: 80, yearPlan: m === 12 ? 80 : 85 });

    await http().patch(`/sale/ban-reports/${locked.id}`).set('Cookie', head.cookie).send({ risks: [{ risk: 'Ngân hàng chậm giải ngân', impact: 'Thu chậm 2 tỷ', action: 'Làm việc với ngân hàng' }], proposals: [{ text: 'Duyệt chính sách thanh toán dài cho nhóm D', dueOn: addDays(today, 7) }], focus: 'Mở bán nhóm D', provisional: true }).expect(200);
    await http().post(`/sale/ban-reports/${locked.id}/send`).set('Cookie', acct.cookie).expect(403);
    await http().post(`/sale/ban-reports/${locked.id}/send`).set('Cookie', head.cookie).expect(200);
    expect(await bells(ceo.user.id, 'Báo cáo tuần')).toBe(1);
    await http().delete(`/sale/ban-reports/${locked.id}`).set('Cookie', acct.cookie).expect(409);

    // (b) and «đột xuất»: written the same day, always provisional.
    const flash = (await http().post('/sale/ban-reports/flash').set('Cookie', head.cookie).send({ event: 'Khách khiếu kiện về tiến độ bàn giao', impact: 'Ảnh hưởng uy tín dự án', done: 'Đã gặp khách', proposal: 'Tổng giám đốc chủ trì họp với khách' }).expect(201)).body;
    expect(flash).toMatchObject({ kind: 'FLASH', provisional: true, status: 'SENT' });
    expect(await bells(ceo.user.id, 'Báo cáo nhanh')).toBe(1);

    // The clock locks a later week by itself at 16:00 Friday and tells the Giám đốc Ban.
    const monday = addDays(today, 14 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    await remind(new Date(`${addDays(monday, 4)}T09:30:00Z`));
    expect(await ctx.prisma.saleBanReport.count({ where: { kind: 'WEEKLY', weekOf: new Date(monday) } })).toBe(1);
    expect(await bells(head.user.id, 'Số liệu tuần của Ban đã khóa')).toBe(1);
  });

  it('lists data errors with owner and link, lends papers, logs before and after, locks a month and approves customer exports', async () => {
    const { head, acct, s1 } = await setUp();
    const k = await contract('401', s1.user.id, { signedOn: addDays(today, -10), second: 1_000_000_000 });
    const loose = await unit('U-402', { status: 'AVAILABLE', legal: false });
    await unit('U-403');
    await ctx.prisma.saleCustomer.create({ data: { code: 'KH-DUP', name: 'Khách trùng', phone: k.customer.phone } });
    const checks = (await http().get('/sale/ban-data/checks').set('Cookie', s1.cookie).expect(200)).body;
    expect(checks.counts).toMatchObject({ SCHEDULE: 1, NO_PAPERS: 1, NO_LEGAL: 1, WRONG_STATUS: 1, DUP_CUSTOMER: 1 });
    expect(checks.items.find((r: { kind: string }) => r.kind === 'NO_PAPERS')).toMatchObject({ owner: 'tuvan1', link: `/hop-dong-ban/${k.id}` });
    expect(checks.items.find((r: { kind: string }) => r.kind === 'SCHEDULE')).toMatchObject({ owner: 'ktban' });

    // Before and after, with who did it.
    await http().post(`/sale/units/${loose.id}/block`).set('Cookie', head.cookie).send({ blocked: true }).expect(201);
    await auditSettled();
    const changes = (await http().get(`/sale/ban-data/changes?unit=${loose.id}`).set('Cookie', s1.cookie).expect(200)).body.items;
    expect(changes[0]).toMatchObject({ field: 'Trạng thái căn', before: 'AVAILABLE', after: 'BLOCKED', by: 'gdban' });
    await ctx.prisma.saleInstallment.update({ where: { id: k.installments[1]!.id }, data: { amount: 1_540_000_000 } });
    expect((await http().get(`/sale/ban-data/changes?contract=${k.id}`).set('Cookie', s1.cookie).expect(200)).body.items[0]).toMatchObject({ field: 'Số tiền đợt', before: '1000000000', after: '1540000000' });

    // Step 5: lent with a day back; late, the borrower hears.
    await http().post('/sale/ban-data/loans').set('Cookie', s1.cookie).send({ projectCode: '05', document: 'Bản gốc HĐMB', borrowerId: s1.user.id, purpose: 'Nộp ngân hàng', lentOn: today }).expect(403);
    const loan = (await http().post('/sale/ban-data/loans').set('Cookie', acct.cookie).send({ projectCode: '05', unitId: k.unitId, document: 'Bản gốc HĐMB', borrowerId: s1.user.id, purpose: 'Nộp ngân hàng giải ngân', outside: true, lentOn: addDays(today, -5) }).expect(201)).body;
    expect(loan.dueOn).toBe(addDays(today, -2));
    await remind();
    expect(await bells(s1.user.id, 'Quá hạn trả hồ sơ gốc')).toBe(1);
    await http().post(`/sale/ban-data/loans/${loan.id}/return`).set('Cookie', acct.cookie).send({ returnedOn: today }).expect(200);
    await http().delete(`/sale/ban-data/loans/${loan.id}`).set('Cookie', acct.cookie).expect(409);

    // (a): a closed month takes no money until the Giám đốc Ban approves an unlock for Kế toán Ban.
    await http().post('/sale/ban-data/locks').set('Cookie', acct.cookie).send({ month: today.slice(0, 7) }).expect(409);
    await http().post('/sale/ban-data/locks').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(201);
    const pay = { contractId: k.id, amount: 1_000_000, paidOn: `${lastMonth}-20`, method: 'BANK', kind: 'INSTALLMENT' };
    await http().post('/sale/receipts').set('Cookie', acct.cookie).send(pay).expect(409);
    const un = (await http().post('/sale/ban-data/unlocks').set('Cookie', acct.cookie).send({ month: lastMonth, reason: 'Ghi thiếu phiếu thu ngày 20' }).expect(201)).body;
    expect((await steps(un.approvalRequestId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-01']);
    await approve(un.approvalRequestId, head.cookie).expect(200);
    await http().post('/sale/receipts').set('Cookie', acct.cookie).send(pay).expect(201);

    // Control point: customer data leaves only once approved, once, by whoever asked.
    const ex = (await http().post('/sale/ban-data/exports').set('Cookie', s1.cookie).send({ projectCode: '05', reason: 'Gửi danh sách cho ngân hàng liên kết' }).expect(201)).body;
    expect((await steps(ex.approvalRequestId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-04', 'HOME-BKD-01']);
    await http().get(`/sale/ban-data/exports/${ex.id}/file`).set('Cookie', s1.cookie).expect(409);
    await approve(ex.approvalRequestId, acct.cookie).expect(200);
    await approve(ex.approvalRequestId, head.cookie).expect(200);
    await http().get(`/sale/ban-data/exports/${ex.id}/file`).set('Cookie', acct.cookie).expect(403);
    await http().get(`/sale/ban-data/exports/${ex.id}/file`).set('Cookie', s1.cookie).expect(200);
    await http().get(`/sale/ban-data/exports/${ex.id}/file`).set('Cookie', s1.cookie).expect(409);
  });

  it('reconciles stock with the ledger, compares market prices for a round and approves a price for one customer buying three units', async () => {
    const { head, acct, s1, ceo, fin } = await setUp();
    const a = await unit('S-1', { status: 'AVAILABLE' });
    await unit('S-2', { status: 'AVAILABLE' });
    await ctx.prisma.saleUnitCost.create({ data: { unitId: a.id, cost: 900_000_000 } });
    const chk = (await http().post('/sale/ban-stock/checks').set('Cookie', acct.cookie).send({ projectCode: '05', asOf: today, lines: [{ unitCode: 'S-1', cost: 1_000_000_000 }, { unitCode: 'S-X', cost: 500_000_000 }] }).expect(201)).body;
    const view = (await http().get(`/sale/ban-stock/checks/${chk.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect(view.diffs.map((d: { unitCode: string; kind: string }) => [d.unitCode, d.kind]).sort()).toEqual([['S-1', 'COST'], ['S-2', 'NOT_IN_LEDGER'], ['S-X', 'NOT_IN_SYSTEM']]);
    await http().post(`/sale/ban-stock/checks/${chk.id}/send`).set('Cookie', acct.cookie).expect(200);
    expect(await bells(fin.user.id, 'đối chiếu tồn kho')).toBe(1);
    await http().post(`/sale/ban-stock/checks/${chk.id}/confirm`).set('Cookie', acct.cookie).send({ note: 'Không phải Tài chính' }).expect(403);
    await http().post(`/sale/ban-stock/checks/${chk.id}/confirm`).set('Cookie', fin.cookie).send({ note: 'S-X đã bán năm 2025, sổ chưa giảm; S-1 theo biên bản bàn giao' }).expect(200);
    await http().delete(`/sale/ban-stock/checks/${chk.id}`).set('Cookie', acct.cookie).expect(409);

    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '05', code: 'BG-05-1', name: 'Đợt 1', version: 1, createdById: head.user.id, items: { create: [{ unitId: a.id, price: 2_400_000_000 }] } } });
    const comps = [1, 2].map((n) => ({ group: 'C', source: `Tin rao ${n}`, place: 'Cùng khu', area: 80, price: 28_000_000 + n * 1_000_000, on: today }));
    const saved = (await http().put(`/sale/ban-stock/comps/${list.id}`).set('Cookie', s1.cookie).send({ comps }).expect(200)).body;
    expect(saved.groups).toEqual([{ group: 'C', comps: 2, enough: false, market: 29_500_000, proposed: 30_000_000 }]);

    const units = await Promise.all(['B-1', 'B-2', 'B-3'].map((c) => unit(c, { status: 'AVAILABLE' })));
    const buyer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-LO', name: 'Nhà đầu tư lô', phone: '0988000111' } });
    const items = units.map((u) => ({ unitId: u.id, price: 1_800_000_000 }));
    await http().post('/sale/ban-stock/bulk').set('Cookie', head.cookie).send({ projectCode: '05', customerId: buyer.id, items: items.slice(0, 2), reason: 'Mua hai căn liền kề' }).expect(400);
    await http().post('/sale/ban-stock/bulk').set('Cookie', s1.cookie).send({ projectCode: '05', customerId: buyer.id, items, reason: 'Mua ba căn liền kề' }).expect(403);
    const deal = (await http().post('/sale/ban-stock/bulk').set('Cookie', head.cookie).send({ projectCode: '05', customerId: buyer.id, items, terms: 'Thanh toán 50 % trong 30 ngày', reason: 'Mua ba căn liền kề' }).expect(201)).body;
    const sent = (await http().post(`/sale/ban-stock/bulk/${deal.id}/submit`).set('Cookie', head.cookie).expect(200)).body;
    expect((await steps(sent.approvalRequestId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-04', 'HOME-BOD-01']);
    expect(await bulkPrice(ctx.app.get(PrismaService), buyer.id, units[0]!.id)).toBeNull();
    await approve(sent.approvalRequestId, acct.cookie).expect(200);
    await approve(sent.approvalRequestId, ceo.cookie).expect(200);
    expect(await bulkPrice(ctx.app.get(PrismaService), buyer.id, units[0]!.id)).toBe(1_800_000_000n);
  });

  it('adds the list-price bonus, the referral share, the quarter occupancy bonus and the +20 % title fund to the Ban sheet', async () => {
    const { head, lease, acct, s1, care, titles } = await setUp();
    // The last quarter-end month before this one.
    let q = lastMonth;
    while (Number(q.slice(5, 7)) % 3) q = before(q, 1);
    const on = `${q}-10`;
    await http().put('/sale/settings/05').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', bands: { A: 2, B: 3, C: 2, D: 5 }, careRules: { target: 2 } }).expect(200);
    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '05', code: 'BG-05-9', name: 'Đợt', version: 9, createdById: head.user.id } });
    const lead = await ctx.prisma.saleLead.create({ data: { code: 'LD-REF', name: 'Bạn khách cũ', phone: '0913000001', projectCode: '05', source: 'REFERRAL', status: 'CONVERTED' } });
    const bu = await unit('BK-1');
    const cust = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-BK', name: 'Khách BK', phone: '0913000002' } });
    const booking = await ctx.prisma.saleBooking.create({ data: { code: 'GC-1', unitId: bu.id, customerId: cust.id, leadId: lead.id, salesUserId: s1.user.id, priceListId: list.id, basePrice: 2_000_000_000, netPrice: 2_000_000_000, expiresAt: new Date(), status: 'DEPOSITED' } });
    const k = await contract('501', s1.user.id, { signedOn: on, bookingId: booking.id });
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-501', contractId: k.id, installmentId: k.installments[0]!.id, amount: 660_000_000, paidOn: new Date(on), createdById: acct.user.id } });
    // Nine of ten unsold units leased, every rent period of the quarter paid on its day.
    const leased = await Promise.all(Array.from({ length: 9 }, (_, i) => unit(`L-${i}`, { status: 'LEASED' })));
    await unit('L-free', { status: 'AVAILABLE' });
    await ctx.prisma.saleLease.create({
      data: {
        code: 'HDT-1', projectCode: '05', tenantName: 'Công ty Thuê', fromOn: new Date(`${q}-01`), toOn: new Date(addDays(`${q}-01`, 365)), status: 'ACTIVE', createdById: lease.user.id,
        lines: { create: leased.map((u) => ({ unitId: u.id, rent: 10_000_000 })) },
        periods: { create: [{ no: 1, fromOn: new Date(`${q}-01`), toOn: new Date(`${q}-28`), dueOn: new Date(`${q}-01`), amount: 90_000_000, paidAmount: 90_000_000, paidOn: new Date(`${q}-01`) }] },
      },
    });
    // Two books delivered in the month meet the (lowered) target before 15/12.
    for (const n of [1, 2]) await ctx.prisma.saleTitle.create({ data: { projectCode: '05', unitCode: `T-${n}`, customerName: `Chủ ${n}`, deliveredOn: new Date(on), finalDebtAt: new Date(on), recordNo: `BBGS-${n}` } });

    const sheet = (await http().post('/sale/ban-commissions').set('Cookie', acct.cookie).send({ month: q }).expect(201)).body;
    const sum = (kind: string, userId?: string) => sheet.lines.filter((l: { kind: string; userId: string | null }) => l.kind === kind && (!userId || l.userId === userId)).reduce((s: bigint, l: { amount: string }) => s + BigInt(l.amount), 0n);
    // First half: direct 0.8 % × 2 bn × 50 % = 8 m, less 0.1 % × 50 % = 1 m for the customer care who keeps the old customer.
    expect([sum('DIRECT', s1.user.id), sum('REFERRAL', care.user.id)]).toEqual([7_000_000n, 1_000_000n]);
    // No discount: 10 % of the 2 % band on 2 bn, half now.
    expect(sum('LIST_PRICE', s1.user.id)).toBe(2_000_000n);
    expect(sum('OCCUPANCY', lease.user.id)).toBe(15_000_000n);
    expect(sum('TITLE', titles.user.id)).toBe(180_000n);
    expect(sum('TITLE_BOOST', titles.user.id)).toBe(36_000n);
  });

  it('shows the rent of Ban leases on the receivables view', async () => {
    const { lease, s1 } = await setUp();
    const u = await unit('R-1', { status: 'LEASED' });
    await ctx.prisma.saleLease.create({
      data: {
        code: 'HDT-9', projectCode: '05', tenantName: 'Người thuê R', fromOn: new Date(addDays(today, -60)), toOn: new Date(addDays(today, 300)), status: 'ACTIVE', createdById: lease.user.id, signedOn: new Date(addDays(today, -60)),
        lines: { create: [{ unitId: u.id, rent: 12_000_000 }] },
        periods: { create: [
          { no: 1, fromOn: new Date(addDays(today, -60)), toOn: new Date(addDays(today, -31)), dueOn: new Date(addDays(today, -60)), amount: 12_000_000, paidAmount: 12_000_000, paidOn: new Date(addDays(today, -60)) },
          { no: 2, fromOn: new Date(addDays(today, -30)), toOn: new Date(addDays(today, -1)), dueOn: new Date(addDays(today, -30)), amount: 12_000_000 },
          { no: 3, fromOn: new Date(addDays(today, 1)), toOn: new Date(addDays(today, 30)), dueOn: new Date(addDays(today, 1)), amount: 12_000_000 },
        ] },
      },
    });
    const r = (await http().get('/sale/receivables?project=05').set('Cookie', s1.cookie).expect(200)).body;
    expect(r.rows.find((x: { contractNo: string }) => x.contractNo === 'HDT-9')).toMatchObject({ section: 'LEASE', source: 'APP', unitCode: 'R-1', total: 36_000_000, paid: 12_000_000, overdue: 12_000_000, remaining: 24_000_000 });
  });
});
