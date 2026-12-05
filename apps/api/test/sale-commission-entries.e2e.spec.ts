import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// AC-KD-30 of the Khối's acceptance list, with their numbers.
describe('sales: commission lines', () => {
  it('computes 10 000 000 with 5 000 000 payable and 10 % tax for a CTV deal, and lets only the accountant pay', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const accountant = await signInAs('ketoan', ['HOME-FIN-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const agent = await ctx.prisma.saleAgent.create({ data: { code: 'DL-1', name: 'CTV Lê Văn Bình', appraisal: { kind: 'PERSON' }, pitRate: 10 } });
    const policy = (await http().post('/sale/commission-schemes').set('Cookie', head.cookie).send({ code: 'CSHH-1', name: '1 % không cố định', rate: 1, fixedAmount: 0, minPaidPct: 30, advancePct: 50 }).expect(201)).body;
    expect(policy.code).toBe('CSHH-1');
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Khách 1', phone: '0900000001' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', code: 'A-1', kind: 'APARTMENT', status: 'CONTRACTED' } });
    const contract = await ctx.prisma.saleContract.create({
      data: {
        code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, agentId: agent.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date('2026-12-01'), createdById: head.user.id,
        installments: { create: [{ no: 1, title: 'Đợt 1', amount: 300_000_000, paidAmount: 100_000_000, paidOn: new Date('2026-12-02'), dueOn: new Date('2026-12-10') }, { no: 2, title: 'Đợt 2', amount: 700_000_000, dueOn: new Date('2027-03-10') }] },
      },
    });

    await http().post('/sale/commission-entries/calc').set('Cookie', accountant.cookie).expect(403);
    expect((await http().post('/sale/commission-entries/calc').set('Cookie', head.cookie).expect(200)).body.touched).toBe(1);
    let line = (await http().get('/sale/commission-entries').set('Cookie', head.cookie).expect(200)).body.items[0];
    expect(line).toMatchObject({ kind: 'AUTO', amount: 10_000_000, payable: 5_000_000, tax: 1_000_000, net: 9_000_000, condContract: true, condPay: false, status: 'READY' });

    await http().post(`/sale/commission-entries/${line.id}/submit`).set('Cookie', head.cookie).expect(200);
    await http().post(`/sale/commission-entries/${line.id}/paid`).set('Cookie', accountant.cookie).send({ paidOn: '2026-12-20', voucher: 'PC-1' }).expect(409);
    await http().post(`/sale/commission-entries/${line.id}/approve`).set('Cookie', head.cookie).expect(200);
    await http().post(`/sale/commission-entries/${line.id}/paid`).set('Cookie', head.cookie).send({ paidOn: '2026-12-20', voucher: 'PC-1' }).expect(403);
    // 50 % of the net 9 000 000 is payable now.
    await http().post(`/sale/commission-entries/${line.id}/paid`).set('Cookie', accountant.cookie).send({ paidOn: '2026-12-20', voucher: 'PC-1', amount: 5_000_000 }).expect(409);
    const part = (await http().post(`/sale/commission-entries/${line.id}/paid`).set('Cookie', accountant.cookie).send({ paidOn: '2026-12-20', voucher: 'PC-1', amount: 4_500_000 }).expect(200)).body;
    expect([part.status, Number(part.paid)]).toEqual(['APPROVED', 4_500_000]);

    // The customer pays up to 30 %: the rest opens, the approved amount stays.
    await ctx.prisma.saleInstallment.updateMany({ where: { contractId: contract.id, no: 1 }, data: { paidAmount: 300_000_000 } });
    await http().post('/sale/commission-entries/calc').set('Cookie', head.cookie).expect(200);
    line = (await http().get('/sale/commission-entries').set('Cookie', head.cookie).expect(200)).body.items[0];
    expect(line).toMatchObject({ amount: 10_000_000, payable: 10_000_000, condPay: true, netPayable: 9_000_000 });
    const done = (await http().post(`/sale/commission-entries/${line.id}/paid`).set('Cookie', accountant.cookie).send({ paidOn: '2026-12-28', voucher: 'PC-2' }).expect(200)).body;
    expect([done.status, Number(done.paid)]).toEqual(['PAID', 9_000_000]);
    const recon = (await http().get('/sale/commission-entries/recon').set('Cookie', head.cookie).expect(200)).body;
    expect(recon[0]).toMatchObject({ amount: 10_000_000, tax: 1_000_000, net: 9_000_000, paid: 9_000_000, owed: 0 });
  });

  it('charges no tax on an agency, nor on a CTV under 2 000 000, and keeps an advance positive', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const agency = await ctx.prisma.saleAgent.create({ data: { code: 'DL-2', name: 'Sàn Đông Á', appraisal: { kind: 'AGENCY' } } });
    const ctv = await ctx.prisma.saleAgent.create({ data: { code: 'DL-3', name: 'CTV An', appraisal: { kind: 'PERSON' } } });
    const post = (agentId: string, amount: number, kind = 'BONUS') => http().post('/sale/commission-entries').set('Cookie', head.cookie).send({ kind, agentId, amount, dealRef: 'Thưởng quý' });
    expect((await post(agency.id, 5_000_000).expect(201)).body.tax).toBe('0');
    expect((await post(ctv.id, 1_999_999).expect(201)).body.tax).toBe('0');
    expect((await post(ctv.id, 2_000_000).expect(201)).body.tax).toBe('200000');
    expect(Number((await post(ctv.id, -3_000_000, 'ADVANCE').expect(201)).body.amount)).toBe(3_000_000);
    await post(ctv.id, -1_000_000, 'BONUS').expect(400);
    await post(ctv.id, -1_000_000, 'ADJUST').expect(201);
  });
});

describe('sales: handover tracking fields', () => {
  it('keeps the Khối handover fields: condition, documents, owner, guide, card and the manual state', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const care = head;
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Khách 1', phone: '0900000001' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', code: 'A-1', kind: 'APARTMENT', status: 'CONTRACTED' } });
    const k = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date('2026-12-01'), createdById: head.user.id } });
    const body = { titleSteps: [], condState: 'OK', docs: ['Chìa khóa', 'Không có trong danh sách'], confirmed: true, ownerId: head.user.id, guided: true, cardGiven: true, holdState: 'POSTPONED', postponeReason: 'Khách xin dời' };
    await http().put(`/sale/handovers/${k.id}`).set('Cookie', care.cookie).send(body).expect(200);
    const row = (await http().get('/sale/handovers').set('Cookie', care.cookie).expect(200)).body.items[0];
    expect(row).toMatchObject({ condState: 'OK', docs: ['Chìa khóa'], confirmed: true, ownerId: head.user.id, guided: true, cardGiven: true, holdState: 'POSTPONED', postponeReason: 'Khách xin dời' });
    await http().put(`/sale/handovers/${k.id}`).set('Cookie', care.cookie).send({ ...body, condState: 'BAD' }).expect(400);
  });
});

describe('sales: agent record', () => {
  it('keeps email, address and the exchange kind', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const a = (await http().post('/sale/agents').set('Cookie', head.cookie).send({ name: 'Sàn Việt', commissionRate: 1, email: 'san@viet.vn', address: 'Hà Nội', appraisal: { kind: 'EXCHANGE', legal: '', license: '', area: '', staff: 0, results: '' } }).expect(201)).body;
    expect(a).toMatchObject({ email: 'san@viet.vn', address: 'Hà Nội' });
    expect((await ctx.prisma.saleAgent.findUniqueOrThrow({ where: { id: a.id } })).appraisal).toMatchObject({ kind: 'EXCHANGE' });
  });
});

describe('sales: monthly report record', () => {
  it('keeps the figures while open, lists the report with its author, then closes it', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    await http().post('/sale/month-report/compute').set('Cookie', head.cookie).send({ month: '2026-11', note: 'Tồn đọng: 3 hồ sơ' }).expect(201);
    let list = (await http().get('/sale/month-reports').set('Cookie', head.cookie).expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ month: '2026-11', status: 'DRAFT', createdBy: head.user.fullName });
    await http().post('/sale/month-report/close').set('Cookie', head.cookie).send({ month: '2026-11' }).expect(201);
    await http().post('/sale/month-report/compute').set('Cookie', head.cookie).send({ month: '2026-11' }).expect(409);
    list = (await http().get('/sale/month-reports').set('Cookie', head.cookie).expect(200)).body;
    expect(list[0].status).toBe('CLOSED');
  });
});

describe('sales: print templates', () => {
  it('keeps their template fields and lets only the rules holder change them', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const seller = await signInAs('nvkd', ['HOME-SAL-02']);
    const body = { code: 'MB-01', name: 'Thông báo thu tiền', kind: 'thong_bao', ent: 'receipt', content: 'Kính gửi {ten_kh}', bo: 'hdmb', scope: 'CTS-K', bedrooms: 2, active: true };
    await http().post('/sale/print-templates').set('Cookie', seller.cookie).send(body).expect(403);
    const t = (await http().post('/sale/print-templates').set('Cookie', head.cookie).send(body).expect(201)).body;
    await http().post('/sale/print-templates').set('Cookie', head.cookie).send(body).expect(409);
    await http().patch(`/sale/print-templates/${t.id}`).set('Cookie', head.cookie).send({ ...body, kind: 'ban_ve' }).expect(400);
    const list = (await http().get('/sale/print-templates').set('Cookie', seller.cookie).expect(200)).body;
    expect(list.canEdit).toBe(false);
    expect(list.items[0]).toMatchObject({ code: 'MB-01', boLabel: 'HĐ mua bán', bedrooms: 2, scope: 'CTS-K', active: true });
    expect((await http().get(`/sale/print-templates/${t.id}`).set('Cookie', seller.cookie).expect(200)).body.content).toBe('Kính gửi {ten_kh}');
  });
});
