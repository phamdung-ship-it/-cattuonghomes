import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { saleReminders } from '../src/sale/reminders';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const lastMonth = addDays(`${today.slice(0, 8)}01`, -1).slice(0, 7);
const RULES = { holdHours: 72, holdAmount: 0, graceDays: 10, lateRatePerDay: 0.05, commissionAfter: 1, staffCommission: 0.5, account: 'VCB 0011' };

describe('Ban Dự án Kinh doanh: marketing and leads, agents, receivables, commission and care tickets', () => {
  beforeEach(async () => {
    await ctx.prisma.project.createMany({ data: [{ code: '05', name: 'ECO', search: 'eco' }, { code: '06', name: 'TNS', search: 'tns' }] });
  });

  const approve = (id: string, cookie: string) => http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send({ note: 'Quyết định 01/TGĐ' });
  const remind = () => saleReminders(ctx.app.get(PrismaService), ctx.app.get(NotificationsService), new Date());
  const bells = (userId: string, text: string) => ctx.prisma.notification.count({ where: { userId, title: { contains: text } } });
  const steps = async (id: string) => (await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id }, include: { steps: { orderBy: { order: 'asc' } } } }));

  async function setUp() {
    const head = await signInAs('gdban', ['HOME-BKD-01']);
    const mkt = await signInAs('mktban', ['HOME-BKD-02']);
    const lease = await signInAs('qlthue', ['HOME-BKD-03']);
    const acct = await signInAs('ktban', ['HOME-BKD-04']);
    const s1 = await signInAs('tuvan1', ['HOME-BKD-05']);
    const s2 = await signInAs('tuvan2', ['HOME-BKD-05']);
    const care = await signInAs('cskh', ['HOME-BKD-06']);
    const titles = await signInAs('sodo', ['HOME-BKD-07']);
    const legal = await signInAs('phapche', ['HOME-ADM-02']);
    const ceo = await signInAs('tgd', ['HOME-BOD-01']);
    const fin = await signInAs('ketoan', ['HOME-FIN-02']);
    await http().put('/sale/settings/05').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', contactHours: 2, bands: { A: 2, B: 3, C: 2, D: 5 } }).expect(200);
    return { head, mkt, lease, acct, s1, s2, care, titles, legal, ceo, fin };
  }

  async function unit(code: string, group = 'C') {
    return ctx.prisma.saleUnit.create({ data: { projectCode: '05', block: 'A', code, kind: 'Căn hộ', status: 'CONTRACTED', group } });
  }

  /** A signed contract of 2 bn before VAT, 2.2 bn with it, in two installments. */
  async function contract(code: string, salesUserId: string, o: { signedOn?: string; due1?: string; due2?: string; agentId?: string; group?: string; createdById: string }) {
    const u = await unit(`U-${code}`, o.group);
    const c = await ctx.prisma.saleCustomer.create({ data: { code: `KH-${code}`, name: `Khách ${code}`, phone: `09${code.padStart(8, '0')}` } });
    return ctx.prisma.saleContract.create({
      data: {
        code: `HD-${code}`, contractNo: `HĐ-${code}`, projectCode: '05', unitId: u.id, customerId: c.id, salesUserId, agentId: o.agentId ?? null, price: 2_000_000_000, total: 2_200_000_000, vatAmount: 200_000_000,
        status: 'SIGNED', signedOn: new Date(o.signedOn ?? today), createdById: o.createdById,
        installments: { create: [{ no: 1, title: 'Ký hợp đồng', amount: 660_000_000, dueOn: new Date(o.due1 ?? today) }, { no: 2, title: 'Bàn giao', amount: 1_540_000_000, dueOn: new Date(o.due2 ?? addDays(today, 90)) }] },
      },
      include: { installments: { orderBy: { no: 'asc' } }, customer: true },
    });
  }

  it('takes web-form leads with a fixed source, screens them, shares them by product list, merges repeats and respects do-not-contact', async () => {
    const { head, mkt, s1, s2 } = await setUp();
    // Rules: money rates take decimals, the rest whole numbers.
    const rules = (await http().get('/sale/settings/05').set('Cookie', head.cookie).expect(200)).body;
    expect(rules.crmRules).toMatchObject({ qualifyHours: 2, careDays: 30, ticketResolveDays: 5 });
    expect(rules.moneyRules).toMatchObject({ consultant: 0.8, support: 0.3, firstAt: 30, secondAt: 95 });
    expect(rules).not.toHaveProperty('intakeKey');

    // QT-03 step 4: a form without the project's key is refused; the key comes from marketing.
    await http().post('/sale/intake').send({ key: 'x'.repeat(20), name: 'Khách Web', phone: '0911000001', consent: true }).expect(403);
    await http().post('/sale/ban/intake/05').set('Cookie', s1.cookie).expect(403);
    const { key } = (await http().post('/sale/ban/intake/05').set('Cookie', mkt.cookie).expect(200)).body;
    await http().post('/sale/intake').send({ key, name: 'Khách Web', phone: '0911000001', consent: false }).expect(400);
    await http().post('/sale/intake').send({ key, name: 'Khách Web', phone: '0911000001', source: 'FACEBOOK', group: 'A', interest: 'Căn 2 phòng ngủ', consent: true }).expect(202);
    const web = await ctx.prisma.saleLead.findFirstOrThrow({ where: { phone: '0911000001' } });
    expect(web).toMatchObject({ source: 'FACEBOOK', viaForm: true, status: 'NEW', assignedToId: null, group: 'A' });
    expect(web.qualifyBy).not.toBeNull();
    expect(await bells(mkt.user.id, 'cần sàng lọc')).toBe(1);

    // The same phone within the care days is merged, never a second lead.
    await http().post('/sale/intake').send({ key, name: 'Khách Web', phone: '+84 911 000 001', source: 'WEBSITE', consent: true }).expect(202);
    expect(await ctx.prisma.saleLead.count({ where: { phone: '0911000001' } })).toBe(1);

    // The source is fixed; a correction is a request the Giám đốc Ban decides.
    const body = { name: web.name, phone: web.phone, source: 'ZALO', projectCode: '05', consent: true };
    await http().patch(`/sale/leads/${web.id}`).set('Cookie', mkt.cookie).send(body).expect(409);
    const ask = (await http().post(`/sale/leads/${web.id}/source`).set('Cookie', mkt.cookie).send({ source: 'ZALO', reason: 'Khách nhắn qua Zalo, biểu mẫu gắn nhầm' }).expect(201)).body;
    expect((await steps(ask.id)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-01']);
    await approve(ask.id, head.cookie).expect(200);
    expect((await ctx.prisma.saleLead.findUniqueOrThrow({ where: { id: web.id } })).source).toBe('ZALO');

    // Step 6: a consultant's product list decides who gets a qualified lead.
    await http().put('/sale/ban/portfolio/05').set('Cookie', mkt.cookie).send({ portfolio: {} }).expect(403);
    await http().put('/sale/ban/portfolio/05').set('Cookie', head.cookie).send({ portfolio: { [s1.user.id]: ['C', 'D'], [s2.user.id]: ['A'] } }).expect(200);
    await http().post(`/sale/leads/${web.id}/screen`).set('Cookie', s1.cookie).send({ qualified: true, note: 'Đạt' }).expect(403);
    const screened = (await http().post(`/sale/leads/${web.id}/screen`).set('Cookie', mkt.cookie).send({ qualified: true, note: 'Mua ở, đủ tài chính, trong quý' }).expect(200)).body;
    expect(screened).toMatchObject({ status: 'ASSIGNED', assignedToId: s2.user.id });
    const weak = (await http().post('/sale/leads').set('Cookie', mkt.cookie).send({ name: 'Khách Yếu', phone: '0911000002', projectCode: '05', consent: true }).expect(201)).body;
    expect((await http().post(`/sale/leads/${weak.id}/screen`).set('Cookie', mkt.cookie).send({ qualified: false, note: 'Không có nhu cầu' }).expect(200)).body).toMatchObject({ status: 'LOST' });

    // A lead not screened in time rings marketing and the Giám đốc Ban.
    const slow = (await http().post('/sale/leads').set('Cookie', mkt.cookie).send({ name: 'Khách Chậm', phone: '0911000003', projectCode: '05', consent: true }).expect(201)).body;
    await ctx.prisma.saleLead.update({ where: { id: slow.id }, data: { qualifyBy: new Date(Date.now() - 60_000) } });
    expect((await http().get('/sale/leads?screen=pending').set('Cookie', mkt.cookie).expect(200)).body.items.map((l: { id: string; qualifyLate: boolean }) => [l.id, l.qualifyLate])).toEqual([[slow.id, true]]);
    await remind();
    expect(await bells(head.user.id, 'Quá hạn sàng lọc')).toBe(1);

    // QT-03 (c): do-not-contact stops calls; only the Giám đốc Ban lifts it.
    await http().post(`/sale/leads/${web.id}/do-not-contact`).set('Cookie', s2.cookie).send({ on: true }).expect(200);
    await http().post(`/sale/leads/${web.id}/interactions`).set('Cookie', s2.cookie).send({ kind: 'CALL', content: 'Gọi tư vấn' }).expect(409);
    await http().post(`/sale/leads/${web.id}/interactions`).set('Cookie', s2.cookie).send({ kind: 'NOTE', content: 'Khách yêu cầu không gọi' }).expect(201);
    await http().post(`/sale/leads/${web.id}/do-not-contact`).set('Cookie', s2.cookie).send({ on: false }).expect(403);

    // Rate limit per project and hour.
    await http().put('/sale/settings/05').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', crmRules: { intakePerHour: 1.5 } }).expect(400);
    await http().put('/sale/settings/05').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', crmRules: { intakePerHour: 1 }, moneyRules: { consultant: 0.75 } }).expect(200);
    await http().post('/sale/intake').send({ key, name: 'Khách Thứ Hai', phone: '0911000009', consent: true }).expect(429);
  });

  it('plans marketing by month and group, records channel spend by week and reports cost per qualified lead', async () => {
    const { head, mkt, s1 } = await setUp();
    const month = today.slice(0, 7);
    const plan = (await http().post('/sale/ban/plans').set('Cookie', mkt.cookie).send({ projectCode: '05', month, lines: [{ group: 'C', channel: 'FACEBOOK', budget: 30_000_000, goalLeads: 60 }] }).expect(201)).body;
    await http().post('/sale/ban/plans').set('Cookie', mkt.cookie).send({ projectCode: '05', month, lines: [{ group: 'D', channel: 'ADS', budget: 1, goalLeads: 1 }] }).expect(409);
    await http().post('/sale/ban/plans').set('Cookie', s1.cookie).send({ projectCode: '05', month: '2027-01', lines: [{ group: 'C', channel: 'ADS', budget: 1, goalLeads: 1 }] }).expect(403);
    await http().post('/sale/ban/plans').set('Cookie', mkt.cookie).send({ projectCode: '06', month: '2027-01', lines: [{ group: 'C', channel: 'ADS', budget: 1, goalLeads: 1 }] }).expect(400);
    // This month's plan was due on the 25th of the last one.
    const sent = (await http().post(`/sale/ban/plans/${plan.id}/submit`).set('Cookie', mkt.cookie).expect(200)).body;
    expect(sent).toMatchObject({ status: 'IN_APPROVAL', late: true });
    expect((await steps(sent.approvalRequestId)).steps.map((x) => x.positionCode)).toEqual(['HOME-BKD-01']);
    await http().delete(`/sale/ban/plans/${plan.id}`).set('Cookie', mkt.cookie).expect(409);
    await approve(sent.approvalRequestId, head.cookie).expect(200);
    expect((await http().get('/sale/ban/plans?project=05').set('Cookie', s1.cookie).expect(200)).body.items[0]).toMatchObject({ status: 'APPROVED', budget: 30_000_000, goalLeads: 60 });

    const monday = addDays(today, -7 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    await http().put('/sale/ban/channels/spend').set('Cookie', mkt.cookie).send({ projectCode: '05', weekOf: addDays(monday, 1), source: 'ADS', amount: 1 }).expect(400);
    await http().put('/sale/ban/channels/spend').set('Cookie', mkt.cookie).send({ projectCode: '05', weekOf: monday, source: 'ADS', amount: 9_000_000 }).expect(200);
    await http().put('/sale/ban/channels/spend').set('Cookie', mkt.cookie).send({ projectCode: '05', weekOf: monday, source: 'ADS', amount: 10_000_000 }).expect(200);
    await ctx.prisma.saleLead.create({ data: { code: 'LD-X', name: 'K', phone: '0912000001', source: 'ADS', projectCode: '05', status: 'ASSIGNED', assignedToId: s1.user.id, createdAt: new Date(`${monday}T03:00:00Z`) } });
    const report = (await http().get('/sale/ban/channels?project=05&weeks=4').set('Cookie', s1.cookie).expect(200)).body;
    expect(report.weeks).toHaveLength(4);
    expect(report.cells.find((c: { source: string; week: string }) => c.source === 'ADS' && c.week === monday)).toMatchObject({ leads: 1, qualified: 1, spend: '10000000', cpl: '10000000' });
  });

  it('appraises a Ban agent, routes its fee by band, opens only its projects, reserves its customers 30 days and ends it after idle quarters', async () => {
    const { head, ceo, s1 } = await setUp();
    await ctx.prisma.saleSetting.create({ data: { projectCode: '06', owner: 'BAN' } });
    const agent = (await http().post('/sale/agents').set('Cookie', s1.cookie).send({ name: 'Sàn Ánh Dương', commissionRate: 2.5, projects: ['05'] }).expect(201)).body;
    expect(agent).toMatchObject({ owner: 'BAN', active: false });
    await http().post(`/sale/agents/${agent.id}/submit`).set('Cookie', s1.cookie).expect(400);
    const appraisal = { kind: 'COMPANY', legal: 'ĐKKD 0312345678', license: 'Chứng chỉ môi giới 3 người', area: 'TP.HCM', staff: 25, results: 'Bán 120 căn dự án tương tự 2025' };
    await http().patch(`/sale/agents/${agent.id}`).set('Cookie', s1.cookie).send({ name: 'Sàn Ánh Dương', commissionRate: 2.5, projects: ['05'], appraisal, active: true }).expect(200);
    expect((await ctx.prisma.saleAgent.findUniqueOrThrow({ where: { id: agent.id } })).active).toBe(false);
    await http().post(`/sale/agents/${agent.id}/submit`).set('Cookie', s1.cookie).expect(400);
    await http().post('/files').set('Cookie', s1.cookie).field('ownerType', 'saleagent').field('ownerId', agent.id).attach('file', Buffer.from('pdf'), 'dkkd.pdf').expect(201);
    const inBand = (await http().post(`/sale/agents/${agent.id}/submit`).set('Cookie', s1.cookie).expect(200)).body;
    const r1 = await steps(inBand.approvalRequestId);
    expect([r1.ruleCode, r1.steps.map((x) => x.positionCode)]).toEqual(['SALE_AGENT_BAN', ['HOME-BKD-01']]);
    await approve(r1.id, head.cookie).expect(200);
    expect(await ctx.prisma.saleAgent.findUniqueOrThrow({ where: { id: agent.id } })).toMatchObject({ active: true });

    // Outside the band the CEO decides after the Giám đốc Ban.
    const over = (await http().post('/sale/agents').set('Cookie', s1.cookie).send({ name: 'Sàn Phí Cao', commissionRate: 4, projects: ['05'], appraisal }).expect(201)).body;
    await http().post('/files').set('Cookie', s1.cookie).field('ownerType', 'saleagent').field('ownerId', over.id).attach('file', Buffer.from('pdf'), 'dkkd.pdf').expect(201);
    const r2 = await steps((await http().post(`/sale/agents/${over.id}/submit`).set('Cookie', s1.cookie).expect(200)).body.approvalRequestId);
    expect([r2.ruleCode, r2.steps.map((x) => x.positionCode)]).toEqual(['SALE_AGENT_BAN_OVER', ['HOME-BKD-01', 'HOME-BOD-01']]);
    void ceo;

    // The agent's account sees only project 05; a customer someone worked within 30 days stays theirs, then it is free.
    const portal = await signInAs('daily1', [], { saleAgentId: agent.id });
    expect((await http().get('/sale/projects').set('Cookie', portal.cookie).expect(200)).body.map((p: { value: string }) => p.value)).toEqual(['05']);
    await http().get('/sale/units/board?project=06').set('Cookie', portal.cookie).expect(403);
    await http().post('/sale/leads').set('Cookie', portal.cookie).send({ name: 'Khách Sàn', phone: '0913000002', projectCode: '06', consent: true }).expect(403);
    const old = await ctx.prisma.saleLead.create({ data: { code: 'LD-OLD', name: 'Khách Cũ', phone: '0913000001', projectCode: '05', status: 'ASSIGNED', assignedToId: s1.user.id, assignedAt: new Date() } });
    const reg = { name: 'Khách Cũ', phone: '0913000001', projectCode: '05', consent: true };
    await http().post('/sale/leads').set('Cookie', portal.cookie).send(reg).expect(409);
    await ctx.prisma.saleLead.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 40 * 86_400_000), assignedAt: new Date(Date.now() - 40 * 86_400_000) } });
    expect((await http().post('/sale/leads').set('Cookie', portal.cookie).send(reg).expect(201)).body).toMatchObject({ agentId: agent.id, source: 'AGENT', assignedToId: portal.user.id });

    // Step 8: no deal over the quarters set flags the agent; ending it shuts its accounts.
    await ctx.prisma.saleAgent.update({ where: { id: agent.id }, data: { approvedAt: new Date(Date.now() - 400 * 86_400_000) } });
    const review = (await http().get('/sale/agents/review').set('Cookie', head.cookie).expect(200)).body;
    expect(review.items.find((a: { id: string }) => a.id === agent.id)).toMatchObject({ flagged: true, deals: 0 });
    const end = (await http().post(`/sale/agents/${agent.id}/end`).set('Cookie', s1.cookie).send({ reason: 'Hai quý không có giao dịch' }).expect(200)).body;
    await approve(end.endRequestId, head.cookie).expect(200);
    expect(await ctx.prisma.saleAgent.findUniqueOrThrow({ where: { id: agent.id } })).toMatchObject({ active: false });
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: portal.user.id } })).status).toBe('DISABLED');
  });

  it('keeps the call list over sales and rent, logs promises, has the day-11 letter signed and sends the day-31 measure to the CEO', async () => {
    const { head, s1, care, legal, ceo, acct, fin, lease } = await setUp();
    const k = await contract('101', s1.user.id, { signedOn: addDays(today, -60), due1: addDays(today, -12), due2: addDays(today, 7), createdById: s1.user.id });
    const l = await ctx.prisma.saleLease.create({
      data: {
        code: 'HDT-1', projectCode: '05', tenantName: 'Công ty Thuê', tenantPhone: '0281234567', fromOn: new Date(addDays(today, -40)), toOn: new Date(addDays(today, 300)), status: 'ACTIVE', createdById: lease.user.id,
        periods: { create: [{ no: 1, fromOn: new Date(addDays(today, -40)), toOn: new Date(addDays(today, -10)), dueOn: new Date(addDays(today, -35)), amount: 30_000_000 }] },
      },
    });
    const rows = (await http().get('/sale/ban-debt/rows?project=05').set('Cookie', s1.cookie).expect(200)).body;
    expect(rows.items.map((r: { kind: string; stage: string; late: number }) => [r.kind, r.stage, r.late])).toEqual([['RENT', 'PROPOSAL', 35], ['SALE', 'LETTER', 12]]);
    expect(rows.totals).toMatchObject({ sale: '660000000', rent: '30000000' });

    // Step 4: the reason and the day promised.
    await http().post('/sale/ban-debt/calls').set('Cookie', s1.cookie).send({ contractId: k.id, reason: 'Chờ ngân hàng giải ngân', promisedOn: addDays(today, 10) }).expect(201);
    await http().post('/sale/ban-debt/calls').set('Cookie', s1.cookie).send({ contractId: k.id, leaseId: l.id, reason: 'x' }).expect(400);
    const forecast = (await http().get('/sale/ban-debt/forecast?project=05').set('Cookie', acct.cookie).expect(200)).body;
    expect(forecast.weeks).toHaveLength(13);
    expect(forecast.weeks.reduce((s: bigint, w: { promised: string }) => s + BigInt(w.promised), 0n)).toBe(660_000_000n);
    expect(forecast.weeks.reduce((s: bigint, w: { sale: string }) => s + BigInt(w.sale), 0n)).toBe(1_540_000_000n);
    expect(forecast.unpromised).toBe('30000000');

    // Step 5: the letter from day 11, drafted by CSKH, signed by the Giám đốc Ban.
    const letter = (await http().post('/sale/ban-debt/letters').set('Cookie', care.cookie).send({ contractId: k.id, newDue: addDays(today, 7) }).expect(201)).body;
    await http().post(`/sale/ban-debt/letters/${letter.id}/sign`).set('Cookie', care.cookie).expect(403);
    await http().post(`/sale/ban-debt/letters/${letter.id}/sign`).set('Cookie', head.cookie).expect(200);
    const printed = (await http().get(`/sale/ban-debt/actions/${letter.id}/print`).set('Cookie', care.cookie).expect(200)).body;
    expect(printed.body).toContain('VĂN BẢN NHẮC NỢ');
    expect(printed.body).toContain('Đã ký ngày');

    // Step 6: not before day 31 on a sale; the rent past its debt days goes now, Pháp chế then the CEO.
    await http().post('/sale/ban-debt/proposals').set('Cookie', head.cookie).send({ contractId: k.id, measure: 'INTEREST', reason: 'Khách chậm nhiều lần' }).expect(409);
    await http().post('/sale/ban-debt/proposals').set('Cookie', s1.cookie).send({ leaseId: l.id, measure: 'TERMINATE', reason: 'Quá hạn tiền thuê' }).expect(403);
    const prop = (await http().post('/sale/ban-debt/proposals').set('Cookie', head.cookie).send({ leaseId: l.id, measure: 'TERMINATE', reason: 'Quá hạn tiền thuê 35 ngày' }).expect(201)).body;
    const pr = await steps(prop.approvalRequestId);
    expect([pr.ruleCode, pr.steps.map((x) => x.positionCode)]).toEqual(['SALE_DEBT_BAN', ['HOME-ADM-02', 'HOME-BOD-01']]);
    await approve(pr.id, legal.cookie).expect(200);
    await approve(pr.id, ceo.cookie).expect(200);
    expect((await ctx.prisma.saleDebtAction.findUniqueOrThrow({ where: { id: prop.id } })).status).toBe('APPROVED');

    // The day-11 bell reached CSKH; the Khối's marks stay away from Ban contracts.
    await ctx.prisma.saleDebtAction.deleteMany({ where: { kind: 'LETTER' } });
    await remind();
    expect(await bells(care.user.id, 'Soạn văn bản nhắc nợ')).toBe(1);
    expect(await ctx.prisma.notification.count({ where: { title: { contains: 'gửi thông báo phạt' } } })).toBe(0);

    // BM-14: Kế toán Ban prepares, finance signs, a difference needs its reason.
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-1', contractId: k.id, installmentId: k.installments[0]!.id, amount: 100_000_000, paidOn: new Date(`${lastMonth}-15`), createdById: acct.user.id } });
    await http().post('/sale/ban-debt/reconciliations').set('Cookie', acct.cookie).send({ projectCode: '05', month: today.slice(0, 7) }).expect(409);
    const rec = (await http().post('/sale/ban-debt/reconciliations').set('Cookie', acct.cookie).send({ projectCode: '05', month: lastMonth }).expect(201)).body;
    // The lease's period due last month is on it too.
    expect(rec).toMatchObject({ collected: '100000000', value: '2230000000' });
    await http().post(`/sale/ban-debt/reconciliations/${rec.id}/confirm`).set('Cookie', fin.cookie).expect(400);
    await http().patch(`/sale/ban-debt/reconciliations/${rec.id}`).set('Cookie', fin.cookie).send({ bookCollected: 90_000_000 }).expect(200);
    await http().post(`/sale/ban-debt/reconciliations/${rec.id}/confirm`).set('Cookie', acct.cookie).expect(403);
    await http().post(`/sale/ban-debt/reconciliations/${rec.id}/confirm`).set('Cookie', fin.cookie).expect(400);
    await http().patch(`/sale/ban-debt/reconciliations/${rec.id}`).set('Cookie', fin.cookie).send({ bookCollected: 90_000_000, note: 'Phiếu PT-1 hạch toán tháng sau' }).expect(200);
    await http().post(`/sale/ban-debt/reconciliations/${rec.id}/confirm`).set('Cookie', fin.cookie).expect(200);
    expect((await http().get(`/sale/ban-debt/reconciliations/${rec.id}/print`).set('Cookie', acct.cookie).expect(200)).body.body).toContain('BM-14');

    // (a), (b): money on the project's account nobody placed, held then refunded after the Giám đốc Ban approves.
    const line = await ctx.prisma.saleBankLine.create({ data: { account: 'VCB 0011', on: new Date(addDays(today, -5)), amount: 15_000_000, content: 'CK KHONG RO NOI DUNG' } });
    expect((await http().get('/sale/ban-debt/bank?project=05').set('Cookie', acct.cookie).expect(200)).body.items[0]).toMatchObject({ id: line.id, overdue: true, age: 5 });
    await http().post(`/sale/ban-debt/bank/${line.id}/hold`).set('Cookie', acct.cookie).send({ note: 'Đã hỏi ngân hàng, chưa rõ người chuyển' }).expect(200);
    const ref = (await http().post(`/sale/ban-debt/bank/${line.id}/refund`).set('Cookie', acct.cookie).send({ amount: 15_000_000, reason: 'Khách xác nhận chuyển nhầm' }).expect(200)).body;
    await http().post(`/sale/ban-debt/bank/${line.id}/refunded`).set('Cookie', fin.cookie).send({ refundOn: today, refundRef: 'FT99' }).expect(409);
    await approve(ref.refundRequestId, head.cookie).expect(200);
    await http().post(`/sale/ban-debt/bank/${line.id}/refunded`).set('Cookie', fin.cookie).send({ refundOn: today, refundRef: 'FT99' }).expect(200);
    expect((await http().get('/sale/ban-debt/bank?project=05').set('Cookie', acct.cookie).expect(200)).body.total).toBe(0);
  });

  it('pays Chương IV commission by milestone and share, publishes lines for complaint, splits the Giám đốc Ban part to the CEO and claws back on liquidation', async () => {
    const { head, s1, s2, acct, fin, ceo, mkt, care, lease, titles } = await setUp();
    const signed = `${lastMonth}-05`;
    const k = await contract('201', s1.user.id, { signedOn: signed, due1: signed, createdById: s1.user.id });
    await ctx.prisma.saleContract.update({ where: { id: k.id }, data: { shares: [{ userId: s1.user.id, percent: 60 }, { userId: s2.user.id, percent: 40 }] } });
    // 30 % of 2.2 bn collected in the month: the first half of every part is due.
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-201', contractId: k.id, installmentId: k.installments[0]!.id, amount: 660_000_000, paidOn: new Date(`${lastMonth}-10`), createdById: acct.user.id } });
    const agent = await ctx.prisma.saleAgent.create({ data: { code: 'DL-1', name: 'Sàn A', commissionRate: 2, owner: 'BAN', projects: ['05'], approvedAt: new Date() } });
    const viaAgent = await contract('202', s1.user.id, { signedOn: signed, due1: signed, agentId: agent.id, group: 'D', createdById: s1.user.id });
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-202', contractId: viaAgent.id, installmentId: viaAgent.installments[0]!.id, amount: 2_100_000_000, paidOn: new Date(`${lastMonth}-20`), createdById: acct.user.id } });
    // The Khối sheet leaves Ban contracts alone.
    expect((await http().get(`/sale/commissions/draft?month=${lastMonth}`).set('Cookie', head.cookie).expect(200)).body.lines).toEqual([]);

    await http().post('/sale/ban-commissions').set('Cookie', s1.cookie).send({ month: lastMonth }).expect(403);
    const sheet = (await http().post('/sale/ban-commissions').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(201)).body;
    const sum = (kind: string, userId?: string) => sheet.lines.filter((l: { kind: string; userId: string | null }) => l.kind === kind && (!userId || l.userId === userId)).reduce((s: bigint, l: { amount: string }) => s + BigInt(l.amount), 0n);
    // Contract 201: 0.8 % × 2 bn × 50 % = 8 m, shared 60/40.
    expect([sum('DIRECT', s1.user.id), sum('DIRECT', s2.user.id)]).toEqual([4_800_000n, 3_200_000n]);
    // Contract 202 reached 95 %: both halves; the agent gets its 2 %, the consultant 0.2 % instead of 0.8 %, plus 0.3 % for a group D unit.
    expect(sum('AGENT_FEE')).toBe(40_000_000n);
    expect(sum('AGENT_STAFF', s1.user.id)).toBe(4_000_000n);
    expect(sum('HARD', s1.user.id)).toBe(6_000_000n);
    expect(sum('HEAD', head.user.id)).toBe(2_000_000n + 4_000_000n);
    expect(sum('EMULATION')).toBe(6_000_000n);
    // The support fund, 0.3 % of what reached a milestone, in equal points by default.
    expect(sum('SUPPORT')).toBe(9_000_000n);
    expect(sheet.points.map((p: { userId: string }) => p.userId).sort()).toEqual([mkt.user.id, lease.user.id, acct.user.id, care.user.id].sort());
    void titles;

    // KPI points move the support fund.
    const repoint = (await http().put(`/sale/ban-commissions/${sheet.id}/points`).set('Cookie', acct.cookie).send({ points: { [mkt.user.id]: 2, [care.user.id]: 1 } }).expect(200)).body;
    expect(repoint.lines.filter((l: { kind: string }) => l.kind === 'SUPPORT').map((l: { userId: string; amount: string }) => [l.userId, l.amount]).sort()).toEqual([[care.user.id, '3000000'], [mkt.user.id, '6000000']].sort());

    // Step 3: published, everyone sees their own lines and may complain within the days set.
    await http().post(`/sale/ban-commissions/${sheet.id}/publish`).set('Cookie', acct.cookie).expect(200);
    const mine = (await http().get('/sale/ban-commissions/mine').set('Cookie', s2.cookie).expect(200)).body;
    // Contract 201 was sold at list price: 10 % of the 2 % band, half now, shared 60/40 (Điều 17.4).
    expect(mine.map((l: { amount: string }) => l.amount)).toEqual(['3200000', '800000']);
    await http().post(`/sale/ban-commissions/lines/${mine[0].id}/complaint`).set('Cookie', s1.cookie).send({ complaint: 'Tôi chốt khách này một mình' }).expect(403);
    await http().post(`/sale/ban-commissions/lines/${mine[0].id}/complaint`).set('Cookie', s2.cookie).send({ complaint: 'Tỷ lệ của tôi là 50 %' }).expect(200);
    await http().post(`/sale/ban-commissions/${sheet.id}/submit`).set('Cookie', acct.cookie).expect(409);
    await http().post(`/sale/ban-commissions/lines/${mine[0].id}/answer`).set('Cookie', acct.cookie).send({ answer: 'Theo tỷ lệ Giám đốc Ban xác nhận trước ký: 40 %' }).expect(200);
    await ctx.prisma.saleBanCommission.update({ where: { id: sheet.id }, data: { complainBy: new Date(Date.now() - 1000) } });

    // Step 4: the staff part to the Giám đốc Ban, the Giám đốc Ban's own to the CEO; finance checks, then pays.
    const sent = (await http().post(`/sale/ban-commissions/${sheet.id}/submit`).set('Cookie', acct.cookie).expect(200)).body;
    const staff = await steps(sent.approvalRequestId);
    const own = await steps(sent.headRequestId);
    expect([staff.ruleCode, staff.steps.map((x) => x.positionCode), own.ruleCode, own.steps.map((x) => x.positionCode), Number(own.amount)]).toEqual(['SALE_COMMISSION_BAN', ['HOME-BKD-01'], 'SALE_COMMISSION_HEAD_BAN', ['HOME-BOD-01'], 6_000_000]);
    await approve(staff.id, head.cookie).expect(200);
    expect((await http().get(`/sale/ban-commissions/${sheet.id}`).set('Cookie', fin.cookie).expect(200)).body.status).toBe('IN_APPROVAL');
    await approve(own.id, ceo.cookie).expect(200);
    await http().post(`/sale/ban-commissions/${sheet.id}/check`).set('Cookie', acct.cookie).expect(403);
    await http().post(`/sale/ban-commissions/${sheet.id}/check`).set('Cookie', fin.cookie).expect(200);
    // QT-05 step 7: no payment before the agent confirms its line and files the invoice.
    await http().post(`/sale/ban-commissions/${sheet.id}/paid`).set('Cookie', fin.cookie).send({ paidOn: today }).expect(409);
    const portal = await signInAs('daily', [], { saleAgentId: agent.id });
    const fees = (await http().get('/sale/ban-commissions/mine').set('Cookie', portal.cookie).expect(200)).body.filter((x: { kind: string }) => x.kind === 'AGENT_FEE');
    expect(fees.map((x: { amount: string; canConfirm: boolean }) => [x.amount, x.canConfirm])).toEqual([['20000000', true], ['20000000', true]]);
    for (const f of fees) {
      await http().post(`/sale/ban-commissions/lines/${f.id}/confirm`).set('Cookie', portal.cookie).send({ invoiceNo: '0001234' }).expect(200);
      await http().post('/files').set('Cookie', portal.cookie).field('ownerType', 'salebanline').field('ownerId', f.id).attach('file', Buffer.from('pdf'), 'hoa-don.pdf').expect(201);
    }
    await http().post(`/sale/ban-commissions/lines/${fees[0].id}/confirm`).set('Cookie', s1.cookie).send({ invoiceNo: '1' }).expect(403);
    await http().post(`/sale/ban-commissions/${sheet.id}/paid`).set('Cookie', fin.cookie).send({ paidOn: today }).expect(200);

    // Điều 20.3: contract 201 liquidated: what was paid comes back from the next sheet, the excess carried on.
    await ctx.prisma.saleContract.update({ where: { id: k.id }, data: { status: 'LIQUIDATED', liquidatedOn: new Date(`${lastMonth}-25`) } });
    await ctx.prisma.saleBanCommission.update({ where: { id: sheet.id }, data: { month: addDays(`${lastMonth}-01`, -1).slice(0, 7) } });
    const next = (await http().post('/sale/ban-commissions').set('Cookie', acct.cookie).send({ month: lastMonth }).expect(201)).body;
    const s2lines = next.lines.filter((l: { userId: string }) => l.userId === s2.user.id).map((l: { kind: string; amount: string }) => [l.kind, l.amount]);
    // Direct 3.2 m and the list-price bonus 0.8 m both come back.
    expect(s2lines).toEqual(expect.arrayContaining([['CLAWBACK', '-4000000'], ['CARRY_NEXT', '4000000']]));
    expect(next.carry).toMatchObject({ [`u:${s2.user.id}`]: '4000000' });
  });

  it('routes Ban tickets by five categories and urgency, sends staff complaints to the Giám đốc Ban, closes after three failed calls and reports causes', async () => {
    const { head, care, acct, s1 } = await setUp();
    const k = await contract('301', s1.user.id, { createdById: s1.user.id });
    const base = { customerId: k.customerId, contractId: k.id, kind: 'COMPLAINT', channel: 'HOTLINE' };
    const staff = (await http().post('/sale/tickets').set('Cookie', care.cookie).send({ ...base, category: 'STAFF', title: 'Nhân viên tư vấn thiếu lịch sự' }).expect(201)).body;
    expect(staff).toMatchObject({ assignedSeat: 'HOME-BKD-01', projectCode: '05' });
    expect(await bells(head.user.id, 'Phản ánh về nhân sự')).toBe(1);
    const money = (await http().post('/sale/tickets').set('Cookie', care.cookie).send({ ...base, category: 'MONEY', title: 'Sai số tiền thông báo', urgent: true }).expect(201)).body;
    expect(money.assignedSeat).toBe('HOME-BKD-04');
    expect((Date.parse(money.resolveBy) - Date.parse(money.createdAt)) / 3_600_000).toBeCloseTo(24, 1);
    const tech = (await http().post('/sale/tickets').set('Cookie', care.cookie).send({ ...base, category: 'QUALITY', title: 'Thấm trần' }).expect(201)).body;
    expect(tech.assignedSeat).toBe('HOME-BKD-03');
    expect((Date.parse(tech.resolveBy) - Date.parse(tech.createdAt)) / 86_400_000).toBeCloseTo(5, 3);

    await http().post(`/sale/tickets/${money.id}/answer`).set('Cookie', acct.cookie).send({ answer: 'Đã điều chỉnh thông báo', cause: 'Sai lịch thanh toán' }).expect(200);
    await http().post(`/sale/tickets/${tech.id}/answer`).set('Cookie', care.cookie).send({ answer: 'Đã cử thợ', cause: 'sai lịch thanh toán' }).expect(200);

    // Step 6: closed without a rating only after the failed calls set.
    await http().post(`/sale/tickets/${tech.id}/close`).set('Cookie', care.cookie).send({ unreachable: true }).expect(409);
    for (let i = 0; i < 3; i++) await http().post(`/sale/tickets/${tech.id}/attempt`).set('Cookie', care.cookie).send({ note: `Gọi lần ${i + 1} không nghe máy` }).expect(200);
    expect((await http().post(`/sale/tickets/${tech.id}/close`).set('Cookie', care.cookie).send({ unreachable: true }).expect(200)).body).toMatchObject({ status: 'CLOSED', rating: null });

    // Step 7: past its deadline a ticket escalates to the Giám đốc Ban.
    await ctx.prisma.saleTicket.update({ where: { id: staff.id }, data: { resolveBy: new Date(Date.now() - 1000), respondBy: new Date(Date.now() - 1000) } });
    await remind();
    expect((await ctx.prisma.saleTicket.findUniqueOrThrow({ where: { id: staff.id } })).status).toBe('ESCALATED');
    expect(await bells(head.user.id, 'quá hạn xử lý')).toBe(1);

    const report = (await http().get(`/sale/tickets/report?month=${today.slice(0, 7)}&project=05`).set('Cookie', head.cookie).expect(200)).body;
    expect(report).toMatchObject({ total: 3, causes: [{ cause: 'sai lịch thanh toán', count: 2 }] });
    expect(report.byCategory.find((c: { category: string }) => c.category === 'STAFF').count).toBe(1);
  });

  it('marks who runs each project, prints the offer letter and the BM-21 liquidation record', async () => {
    const { lease, s1 } = await setUp();
    const projects = (await http().get('/sale/projects').set('Cookie', s1.cookie).expect(200)).body;
    expect(projects.map((p: { value: string; owner: string }) => [p.value, p.owner])).toEqual([['05', 'BAN'], ['06', 'BLOCK']]);
    const u = await unit('L-1', 'A');
    const l = await ctx.prisma.saleLease.create({
      data: { code: 'HDT-9', projectCode: '05', tenantName: 'Nguyễn Thuê', fromOn: new Date(addDays(today, -100)), toOn: new Date(addDays(today, 200)), status: 'ACTIVE', createdById: lease.user.id, lines: { create: [{ unitId: u.id, rent: 10_000_000, deposit: 20_000_000 }] } },
    });
    expect((await http().get(`/sale/leases/${l.id}/liquidation`).set('Cookie', lease.cookie).expect(200)).body.body).toContain('BM-21');
    const offer = await ctx.prisma.saleLeaseOffer.create({ data: { code: 'TCB-1', projectCode: '05', unitId: u.id, leaseId: l.id, createdById: s1.user.id } });
    await http().get(`/sale/lease-offers/${offer.id}/letter`).set('Cookie', s1.cookie).expect(409);
    await ctx.prisma.saleLeaseOffer.update({ where: { id: offer.id }, data: { price: 2_500_000_000, sentOn: new Date(today), replyBy: new Date(addDays(today, 10)) } });
    const letter = (await http().get(`/sale/lease-offers/${offer.id}/letter`).set('Cookie', s1.cookie).expect(200)).body;
    expect(letter.body).toContain('THƯ CHÀO BÁN');
    expect(letter.body).toContain('2.500.000.000 đồng');
  });
});
