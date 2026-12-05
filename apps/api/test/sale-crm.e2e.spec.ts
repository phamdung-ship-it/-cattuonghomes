import { DocumentReader } from '../src/intake/reader';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PrismaService } from '../src/prisma.service';
import { saleReminders } from '../src/sale/reminders';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const run = (now = new Date()) => saleReminders(ctx.app.get(PrismaService), ctx.app.get(NotificationsService), now);
const DAY = 86_400_000;

/** A project with one signed contract of `total`, its first installment paid in full on `paidOn`. */
async function signedContract(salesUserId: string, customerId: string, extra: { agentId?: string; paidOn?: string; code?: string } = {}) {
  const code = extra.code ?? 'K1';
  await ctx.prisma.project.upsert({ where: { code: '08' }, create: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' }, update: {} });
  const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', code: `A-${code}`, kind: 'APARTMENT', status: 'CONTRACTED' } });
  return ctx.prisma.saleContract.create({
    data: {
      code: `HD-${code}`, projectCode: '08', unitId: unit.id, customerId, salesUserId, agentId: extra.agentId ?? null, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date('2026-10-01'), createdById: salesUserId,
      installments: { create: [
        { no: 1, title: 'Đợt 1', amount: 300_000_000, paidAmount: extra.paidOn ? 300_000_000 : 100_000_000, paidOn: extra.paidOn ? new Date(extra.paidOn) : null, dueOn: new Date('2026-10-10') },
        { no: 2, title: 'Đợt 2', amount: 700_000_000, dueOn: new Date('2027-01-10') },
      ] },
    },
  });
}

describe('sales: leads, customers, agents, marketing, care', () => {
  it('assigns leads round robin, guards duplicates from a sàn, converts and takes back leads left uncalled', async () => {
    const { cookie: tp } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { user: a } = await signInAs('nva', ['HOME-SAL-02']);
    const { cookie: bCookie, user: b } = await signInAs('nvb', ['HOME-SAL-02']);
    const { cookie: other } = await signInAs('kt', ['HOME-PMO-05']);
    await http().get('/sale/leads').set('Cookie', other).expect(403);

    const first = (await http().post('/sale/leads').set('Cookie', tp).send({ name: 'Nguyễn Văn An', phone: '0901 234 567', source: 'FACEBOOK', consent: true, budget: 2_000_000_000 }).expect(201)).body;
    const second = (await http().post('/sale/leads').set('Cookie', tp).send({ name: 'Trần Thị Bình', phone: '0912345678', source: 'REFERRAL', consent: false }).expect(201)).body;
    expect(first).toMatchObject({ phone: '0901234567', status: 'ASSIGNED', duplicate: null });
    expect(first.consentAt).toBeTruthy();
    expect(first.score).toBe(15 + 12 + 8 + 6 + 8);
    expect(new Set([first.assignedToId, second.assignedToId])).toEqual(new Set([a.id, b.id]));
    expect(await ctx.prisma.notification.count({ where: { userId: first.assignedToId, title: { contains: 'Khách tiềm năng mới' } } })).toBe(1);

    const dup = (await http().post('/sale/leads').set('Cookie', tp).send({ name: 'An', phone: '+84 901 234 567', consent: true }).expect(201)).body;
    expect(dup.duplicateOf).toBe(first.code);

    const agent = await ctx.prisma.saleAgent.create({ data: { code: 'DL-1', name: 'Sàn Hưng Thịnh' } });
    const { cookie: san } = await signInAs('san1', [], { saleAgentId: agent.id });
    const refused = await http().post('/sale/leads').set('Cookie', san).send({ name: 'Xuân', phone: '0901234567', consent: true }).expect(409);
    expect(refused.body.message).toBe('Khách đã có trong hệ thống.');
    const own = (await http().post('/sale/leads').set('Cookie', san).send({ name: 'Lê Văn Cường', phone: '0987654321', consent: true }).expect(201)).body;
    expect(own).toMatchObject({ agentId: agent.id, source: 'AGENT', status: 'ASSIGNED' });
    const seen = (await http().get('/sale/leads').set('Cookie', san).expect(200)).body;
    expect(seen.items.map((l: { code: string }) => l.code)).toEqual([own.code]);
    await http().get(`/sale/leads/${first.id}`).set('Cookie', san).expect(404);
    const all = (await http().get('/sale/leads?status=ASSIGNED').set('Cookie', tp).expect(200)).body;
    expect(all.kpi).toMatchObject({ total: 4, assigned: 4 });

    const bLead = first.assignedToId === b.id ? first : second;
    const contacted = (await http().post(`/sale/leads/${bLead.id}/interactions`).set('Cookie', bCookie).send({ kind: 'CALL', content: 'Gọi tư vấn căn 2PN' }).expect(201)).body;
    expect(contacted.status).toBe('CONTACTED');
    expect(contacted.contactedAt).toBeTruthy();
    const { customerId } = (await http().post(`/sale/leads/${bLead.id}/convert`).set('Cookie', bCookie).expect(200)).body;
    expect((await ctx.prisma.saleLead.findUniqueOrThrow({ where: { id: bLead.id } })).status).toBe('QUALIFIED');
    expect(await ctx.prisma.saleInteraction.count({ where: { customerId } })).toBe(1);
    await http().delete(`/sale/leads/${bLead.id}`).set('Cookie', bCookie).expect(409);

    // The lead of the other seat holder stays uncalled past 24 hours and moves to the next one.
    const aLead = first.assignedToId === a.id ? first : second;
    await ctx.prisma.saleLead.update({ where: { id: aLead.id }, data: { assignedAt: new Date(Date.now() - 25 * 3_600_000) } });
    await run();
    const moved = await ctx.prisma.saleLead.findUniqueOrThrow({ where: { id: aLead.id } });
    expect(moved.assignedToId).toBe(b.id);
    expect(await ctx.prisma.notification.count({ where: { title: { contains: `Đã phân bổ lại khách tiềm năng ${aLead.code}` } } })).toBe(1);
  });

  it('keeps the customer book with the 360 view, masked ID numbers and the picker shape', async () => {
    const { cookie: nv, user } = await signInAs('nv', ['HOME-SAL-02']);
    const { cookie: kt } = await signInAs('ktt', ['HOME-FIN-01']);
    const c = (await http().post('/sale/customers').set('Cookie', nv).send({ kind: 'PERSON', name: 'Phạm Minh Đức', phone: '0903111222', idNo: '001099012345', birthDate: '1990-05-01', consent: true }).expect(201)).body;
    // AC-KD-31: the same CCCD is refused; the same phone only warns.
    expect((await http().post('/sale/customers').set('Cookie', nv).send({ kind: 'PERSON', name: 'Người khác', phone: '0903999000', idNo: '001099012345', consent: false }).expect(409)).body.message).toBe(`Trùng giấy tờ định danh với khách hàng ${c.code} · Phạm Minh Đức.`);
    const twin = (await http().post('/sale/customers').set('Cookie', nv).send({ kind: 'ORGANIZATION', name: 'Công ty A', phone: '0903 111 222', consent: false }).expect(201)).body;
    expect(twin.warning).toBe(`Số điện thoại trùng với khách hàng ${c.code} · Phạm Minh Đức.`);
    await http().delete(`/sale/customers/${twin.id}`).set('Cookie', nv).expect(200);
    await http().post('/sale/customers').set('Cookie', kt).send({ kind: 'PERSON', name: 'X', phone: '0903999888', consent: false }).expect(403);
    await signedContract(user.id, c.id, { paidOn: '2026-10-05' });

    const list = (await http().get('/sale/customers').set('Cookie', kt).expect(200)).body;
    expect(list.kpi).toEqual({ total: 1, person: 1, organization: 0, consent: 1 });
    expect(list.items[0].idNo).toBe('•••••••••345');
    expect((await http().get('/sale/customers').set('Cookie', nv).expect(200)).body.items[0].idNo).toBe('•••••••••345');
    const { cookie: tp } = await signInAs('tp', ['HOME-SAL-01']);
    expect((await http().get('/sale/customers').set('Cookie', tp).expect(200)).body.items[0].idNo).toBe('001099012345');
    await http().patch(`/sale/customers/${c.id}`).set('Cookie', nv).send({ kind: 'PERSON', name: 'Phạm Minh Đức', phone: '0903111222', idNo: '•••••••••345', birthDate: '1990-05-01', consent: true }).expect(200);
    expect((await ctx.prisma.saleCustomer.findUniqueOrThrow({ where: { id: c.id } })).idNo).toBe('001099012345');
    expect((await http().get('/sale/customers/options?q=duc').set('Cookie', nv).expect(200)).body).toEqual([{ value: c.id, label: `${c.code} · Phạm Minh Đức · 0903111222` }]);

    const view = (await http().get(`/sale/customers/${c.id}`).set('Cookie', nv).expect(200)).body;
    expect(view.contracts[0]).toMatchObject({ code: 'HD-K1', total: '1000000000', paid: '300000000', outstanding: '700000000' });
    await http().delete(`/sale/customers/${c.id}`).set('Cookie', nv).expect(409);
  });

  it('runs agents, portal accounts and the monthly commission sheet through approval', async () => {
    const { cookie: tp, user: tpUser } = await signInAs('tp', ['HOME-SAL-01']);
    const { cookie: ketoan } = await signInAs('kt2', ['HOME-FIN-02']);
    const { cookie: ktt } = await signInAs('ktt2', ['HOME-FIN-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const agent = (await http().post('/sale/agents').set('Cookie', tp).send({ name: 'Sàn Đông Á', commissionRate: 2.5, contractNo: 'HĐĐL-01', contractFrom: '2026-01-01', contractTo: '2027-12-31' }).expect(201)).body;
    await http().post('/sale/agents').set('Cookie', ketoan).send({ name: 'Y', commissionRate: 1 }).expect(403);
    const account = (await http().post(`/sale/agents/${agent.id}/accounts`).set('Cookie', tp).send({ username: 'san.donga', fullName: 'Nhân viên sàn', password: 'tam-thoi-123' }).expect(201)).body;
    const login = await http().post('/auth/login').send({ username: 'san.donga', password: 'tam-thoi-123' }).expect(200);
    expect(login.body).toBeTruthy();
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: account.id } })).saleAgentId).toBe(agent.id);
    await http().delete(`/sale/agents/${agent.id}`).set('Cookie', tp).expect(409);

    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Khách 1', phone: '0900000001' } });
    await signedContract(tpUser.id, customer.id, { agentId: agent.id, paidOn: '2026-10-05', code: 'K1' });
    await signedContract(tpUser.id, customer.id, { paidOn: '2026-10-20', code: 'K2' });
    await signedContract(tpUser.id, customer.id, { code: 'K3' });
    const draft = (await http().get('/sale/commissions/draft?month=2026-10').set('Cookie', tp).expect(200)).body;
    expect(draft.lines.map((l: { contractCode: string; amount: string; payee: string }) => [l.contractCode, l.payee, l.amount])).toEqual([['HD-K1', 'AGENT', '25000000'], ['HD-K2', 'STAFF', '5000000']]);
    expect(draft.total).toBe('30000000');
    const sheet = (await http().post('/sale/commissions').set('Cookie', tp).send({ month: '2026-10' }).expect(201)).body;
    expect((await http().get('/sale/commissions/draft?month=2026-11').set('Cookie', tp).expect(200)).body.lines).toEqual([]);
    await http().post(`/sale/commissions/${sheet.id}/submit`).set('Cookie', tp).expect(200);
    const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'SALE_COMMISSION' } });
    for (const c of [ketoan, ktt, gd]) await http().post(`/approvals/${r.id}/approve`).set('Cookie', c).send({}).expect(200);
    expect((await ctx.prisma.saleCommission.findUniqueOrThrow({ where: { id: sheet.id } })).status).toBe('APPROVED');
    await http().post(`/sale/commissions/${sheet.id}/paid`).set('Cookie', ketoan).send({ paidOn: '2026-11-18' }).expect(200);

    await run(new Date('2026-12-05T03:00:00Z'));
    expect(await ctx.prisma.notification.count({ where: { title: 'Chưa lập bảng hoa hồng tháng 2026-11' } })).toBe(1);
  });

  it('keeps a CTV\'s ID, commission bank account, staff in charge and PIT rate, masked for readers without PII', async () => {
    const { cookie: tp, user: tpUser } = await signInAs('tp', ['HOME-SAL-01']);
    const { cookie: kt } = await signInAs('ktt', ['HOME-FIN-01']);
    const payee = { name: 'CTV Lê Văn Bình', commissionRate: 1.5, idNo: '001099012345', bankAccount: '0123456789', bankName: 'Vietcombank', bankHolder: 'LE VAN BINH', pitRate: 10 };
    await http().post('/sale/agents').set('Cookie', tp).send({ ...payee, staffId: '00000000-0000-4000-8000-000000000000' }).expect(400);
    const a = (await http().post('/sale/agents').set('Cookie', tp).send({ ...payee, staffId: tpUser.id }).expect(201)).body;
    expect((await http().get('/sale/agents').set('Cookie', tp).expect(200)).body.items[0]).toMatchObject({ ...payee, staffId: tpUser.id, staff: expect.stringContaining('tp') });
    expect((await http().get('/sale/agents').set('Cookie', kt).expect(200)).body.items[0]).toMatchObject({ idNo: '•••••••••345', bankAccount: '•••••••789' });
    await http().patch(`/sale/agents/${a.id}`).set('Cookie', tp).send({ ...payee, idNo: '•••••••••345', bankAccount: '•••••••789', pitRate: 5 }).expect(200);
    expect(await ctx.prisma.saleAgent.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ idNo: '001099012345', bankAccount: '0123456789', staffId: null });
    await http().patch(`/sale/agents/${a.id}`).set('Cookie', tp).send({ ...payee, pitRate: 40 }).expect(400);
  });

  it('plans campaigns through the marketing line, measures leads, drafts content with AI and clears it with Pháp chế', async () => {
    const { cookie: mkt } = await signInAs('mkt', ['HOME-SAL-03']);
    await signInAs('tp3', ['HOME-SAL-01']);
    const { cookie: pc } = await signInAs('pc', ['HOME-ADM-02']);
    const c = (await http().post('/sale/campaigns').set('Cookie', mkt).send({ name: 'Mở bán đợt 1', channel: 'FACEBOOK', budget: 20_000_000, fromOn: '2026-09-01', toOn: '2026-09-30', goalLeads: 100 }).expect(201)).body;
    await http().post(`/sale/campaigns/${c.id}/submit`).set('Cookie', mkt).expect(200);
    const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'MARKETING' } });
    expect(Number(r.amount)).toBe(20_000_000);
    await ctx.prisma.saleCampaign.update({ where: { id: c.id }, data: { status: 'APPROVED' } });
    await http().patch(`/sale/campaigns/${c.id}`).set('Cookie', mkt).send({ name: 'Mở bán đợt 1', channel: 'FACEBOOK', budget: 20_000_000, fromOn: '2026-09-01', toOn: '2026-09-30', spent: 18_000_000 }).expect(200);
    await http().patch(`/sale/campaigns/${c.id}`).set('Cookie', mkt).send({ name: 'Mở bán đợt 1', channel: 'FACEBOOK', budget: 50_000_000, fromOn: '2026-09-01', toOn: '2026-09-30' }).expect(409);
    for (const [phone, status] of [['0901000001', 'NEW'], ['0901000002', 'QUALIFIED'], ['0901000003', 'CONVERTED']] as const) {
      await ctx.prisma.saleLead.create({ data: { code: `LD-${phone}`, name: phone, phone, status, campaignId: c.id } });
    }
    const row = (await http().get('/sale/campaigns').set('Cookie', mkt).expect(200)).body.items[0];
    expect(row).toMatchObject({ leads: 3, qualified: 2, converted: 1, costPerLead: 6_000_000, reportDue: '2026-10-15' });

    await run(new Date('2026-10-16T03:00:00Z'));
    expect(await ctx.prisma.notification.count({ where: { title: { contains: `báo cáo kết quả chiến dịch ${c.code}` } } })).toBe(2);

    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const brief = vi.spyOn(reader, 'brief').mockResolvedValue({ title: '- Nhà ở xã hội Đại Hưng Phát', body: 'Nội dung nháp.' });
    expect((await http().post('/sale/contents/ai-draft').set('Cookie', mkt).send({ campaignId: c.id, channel: 'FACEBOOK', brief: 'Giới thiệu mở bán' }).expect(200)).body).toEqual({ title: 'Nhà ở xã hội Đại Hưng Phát', body: 'Nội dung nháp.' });
    expect(brief.mock.calls[0]![0].facts).toContain('Chiến dịch: Mở bán đợt 1');
    const content = (await http().post('/sale/contents').set('Cookie', mkt).send({ title: 'Bài mở bán', campaignId: c.id, body: 'Nội dung' }).expect(201)).body;
    await http().post(`/sale/contents/${content.id}/check`).set('Cookie', mkt).expect(403);
    expect((await http().post(`/sale/contents/${content.id}/check`).set('Cookie', pc).expect(200)).body.status).toBe('CHECKED');
  });

  it('holds the answer while the department head approves the handling plan of a hand-over complaint', async () => {
    const { cookie: nv, user } = await signInAs('nvcs', ['HOME-SAL-02']);
    const { cookie: kt } = await signInAs('ktkt', ['HOME-PMO-03']);
    const { cookie: pm } = await signInAs('tpql', ['HOME-PMO-01']);
    const { cookie: tp } = await signInAs('tpkd', ['HOME-SAL-01']);
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-8', name: 'Khách 8', phone: '0900000008' } });
    const contract = await signedContract(user.id, customer.id);
    const base = { customerId: customer.id, contractId: contract.id, kind: 'COMPLAINT', category: 'QUALITY', channel: 'HANDOVER', title: 'Nứt tường khi nhận nhà' };
    await http().post('/sale/tickets').set('Cookie', nv).send({ ...base, department: 'IT' }).expect(400);
    const t = (await http().post('/sale/tickets').set('Cookie', nv).send({ ...base, department: 'TECH' }).expect(201)).body;
    expect(t).toMatchObject({ channel: 'HANDOVER', department: 'TECH', planStatus: '' });

    await http().post(`/sale/tickets/${t.id}/plan`).set('Cookie', kt).send({ plan: 'Trám vết nứt, sơn lại trong 3 ngày' }).expect(200);
    expect((await http().post(`/sale/tickets/${t.id}/answer`).set('Cookie', kt).send({ answer: 'Đã sửa' }).expect(409)).body.message).toContain('chờ trưởng bộ phận');
    await http().post(`/sale/tickets/${t.id}/plan/review`).set('Cookie', tp).send({ approve: true }).expect(403);
    const queue = (await http().get('/sale/tickets').set('Cookie', pm).expect(200)).body;
    expect(queue.items.map((x: { id: string; canReviewPlan: boolean }) => [x.id, x.canReviewPlan])).toEqual([[t.id, true]]);
    await http().post(`/sale/tickets/${t.id}/plan/review`).set('Cookie', pm).send({ approve: false }).expect(400);
    await http().post(`/sale/tickets/${t.id}/plan/review`).set('Cookie', pm).send({ approve: false, note: 'Kiểm tra kết cấu trước' }).expect(200);
    await http().post(`/sale/tickets/${t.id}/plan`).set('Cookie', kt).send({ plan: 'Khảo sát kết cấu, rồi trám và sơn lại' }).expect(200);
    await http().post(`/sale/tickets/${t.id}/plan/review`).set('Cookie', pm).send({ approve: true }).expect(200);
    await http().post(`/sale/tickets/${t.id}/answer`).set('Cookie', kt).send({ answer: 'Đã khảo sát và sửa xong' }).expect(200);
    expect((await http().get(`/sale/tickets/${t.id}`).set('Cookie', nv).expect(200)).body).toMatchObject({ plan: 'Khảo sát kết cấu, rồi trám và sơn lại', planStatus: 'APPROVED', status: 'ANSWERED' });
  });

  it('routes tickets to the seat that answers, times the SLA and moves units on hand-over and pink book', async () => {
    const { cookie: nv, user } = await signInAs('nvcs', ['HOME-SAL-02']);
    const { cookie: kt, user: tech } = await signInAs('ktkt', ['HOME-PMO-03']);
    const { cookie: outsider } = await signInAs('ns', ['HOME-ADM-04']);
    await signInAs('tp5', ['HOME-SAL-01']);
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-9', name: 'Khách 9', phone: '0900000009' } });
    const contract = await signedContract(user.id, customer.id);
    const t = (await http().post('/sale/tickets').set('Cookie', nv).send({ customerId: customer.id, contractId: contract.id, kind: 'COMPLAINT', category: 'QUALITY', channel: 'HOTLINE', title: 'Thấm trần nhà vệ sinh' }).expect(201)).body;
    expect(t.assignedSeat).toBe('HOME-PMO-03');
    // BR-KD-110: a normal ticket is answered within 72 hours of receipt, settled within 7 days.
    expect(new Date(t.resolveBy).getTime() - new Date(t.respondBy).getTime()).toBe(4 * DAY);
    // AC-KD-28: urgent, received at 09:00 with no deadline typed → due 09:00 the next day; past it the SLA reads «Quá hạn Nh».
    const urgent = (await http().post('/sale/tickets').set('Cookie', nv).send({ customerId: customer.id, contractId: contract.id, kind: 'COMPLAINT', category: 'QUALITY', channel: 'HOTLINE', title: 'Mất nước', priority: 'URGENT', receivedAt: '2026-12-01T09:00:00+07:00' }).expect(201)).body;
    expect([urgent.respondBy, urgent.urgent]).toEqual(['2026-12-02T02:00:00.000Z', true]);
    expect((await http().get(`/sale/tickets/${urgent.id}`).set('Cookie', nv).expect(200)).body.sla).toMatch(/^Quá hạn \d+h$/);
    await http().delete(`/sale/tickets/${urgent.id}`).set('Cookie', nv).expect(200);
    expect((await http().get('/sale/tickets').set('Cookie', outsider).expect(200)).body.total).toBe(0);
    const mine = (await http().get('/sale/tickets').set('Cookie', kt).expect(200)).body;
    expect(mine.items[0]).toMatchObject({ code: t.code, canAnswer: true });
    expect((await http().get(`/sale/tickets/${t.id}`).set('Cookie', kt).expect(200)).body).toMatchObject({ customer: { code: 'KH-9' }, canAnswer: true });
    await http().get(`/sale/tickets/${t.id}`).set('Cookie', outsider).expect(404);
    await http().post(`/sale/tickets/${t.id}/answer`).set('Cookie', outsider).send({ answer: 'x x' }).expect(404);

    await run(new Date(Date.now() + 4 * DAY));
    expect(await ctx.prisma.notification.count({ where: { title: `Quá hạn phản hồi khách: ${t.code}` } })).toBe(2);
    await http().post(`/sale/tickets/${t.id}/close`).set('Cookie', nv).send({ rating: 5 }).expect(400);
    await http().post(`/sale/tickets/${t.id}/answer`).set('Cookie', kt).send({ answer: 'Đã cử thợ xử lý chống thấm.' }).expect(200);
    await http().post(`/sale/tickets/${t.id}/close`).set('Cookie', kt).send({ rating: 5 }).expect(403);
    expect((await http().post(`/sale/tickets/${t.id}/close`).set('Cookie', nv).send({ rating: 4 }).expect(200)).body).toMatchObject({ status: 'CLOSED', rating: 4 });

    const unit = () => ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: contract.unitId } }).then((u) => u.status);
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send({ plannedOn: '2026-11-01', titleSteps: [] }).expect(200);
    expect((await http().get('/sale/handovers?late=true').set('Cookie', nv).expect(200)).body.items[0]).toMatchObject({ late: true, step: null });
    const track = { plannedOn: '2026-11-01', titleSteps: [], ticks: ['ELIGIBLE', 'PRINTED', 'DEBT'], handedById: user.id, operatorId: tech.id, electricity: 1250.5, water: 34, postponeReason: 'Khách xin dời lịch' };
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send({ ...track, ticks: ['SIGNED'] }).expect(400);
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send({ ...track, operatorId: '00000000-0000-4000-8000-000000000000' }).expect(400);
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send(track).expect(200);
    expect((await http().get('/sale/handovers').set('Cookie', nv).expect(200)).body.items[0]).toMatchObject({
      ticks: ['PRINTED', 'DEBT', 'ELIGIBLE'], handedById: user.id, handedBy: expect.stringContaining('nvcs'), operator: expect.stringContaining('ktkt'), electricity: 1250.5, water: 34, postponeReason: 'Khách xin dời lịch',
    });
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send({ plannedOn: '2026-11-01', handedOn: '2026-11-03', rating: 5, titleSteps: [{ step: 'TAX', on: '2026-11-05' }] }).expect(400);
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send({ plannedOn: '2026-11-01', handedOn: '2026-11-03', rating: 5, titleSteps: [{ step: 'SUBMITTED', on: '2026-11-05' }] }).expect(200);
    expect(await unit()).toBe('HANDED_OVER');
    expect((await http().get('/sale/handovers?step=SUBMITTED').set('Cookie', nv).expect(200)).body.total).toBe(1);
    await http().put(`/sale/handovers/${contract.id}`).set('Cookie', nv).send({ plannedOn: '2026-11-01', handedOn: '2026-11-03', titleSteps: ['SUBMITTED', 'TAX', 'ISSUED', 'DELIVERED'].map((step, i) => ({ step, on: `2026-11-0${5 + i}` })) }).expect(200);
    expect(await unit()).toBe('TITLED');
    expect((await http().get('/sale/handovers?step=SUBMITTED').set('Cookie', nv).expect(200)).body.total).toBe(0);
  });
});
