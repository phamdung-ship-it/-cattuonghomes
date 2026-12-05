import { CostAlerts } from '../src/cost/cost-alerts';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('contract rules left from wave 3: blocks logged, cost alerts evaluated', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '07', name: 'Cát Tường Smart City', search: 'cat tuong smart city' } });
  });

  it('logs BR-316, BR-319 and BR-320 refusals in «Lịch sử chặn»', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const base = { projectCode: '07', kind: 'CONSULTING', name: 'Khảo sát', contractor: 'Công ty KS', value: '100' };
    const c = (await http().post('/contracts').set('Cookie', qs).send({ ...base, number: '12/2026/HĐTV' }).expect(201)).body;
    expect((await http().post('/contracts').set('Cookie', qs).send({ ...base, number: '12/2026/hdtv' }).expect(409)).body.message).toContain('trùng');
    await http().post(`/contracts/${c.id}/advances`).set('Cookie', qs).send({ requestedOn: '2026-01-15', amount: '10' }).expect(409);
    await ctx.prisma.contract.update({ where: { id: c.id }, data: { status: 'ACTIVE', signedOn: new Date('2026-02-01') } });
    await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-01-20', valueBeforeTax: '10' }).expect(400);
    const a = (await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-03-01', valueBeforeTax: '10' }).expect(201)).body;
    await http().post(`/contracts/${c.id}/invoices`).set('Cookie', qs).send({ number: '001', issuedOn: '2026-02-15', beforeTax: '10', acceptanceId: a.id }).expect(400);
    await http().post(`/contracts/${c.id}/invoices`).set('Cookie', qs).send({ number: '001', issuedOn: '2026-03-02', beforeTax: '10', acceptanceId: a.id }).expect(201);
    const blocks = (await http().get('/cost/blocks?project=07').set('Cookie', qs).expect(200)).body.items.map((b: { rule: string; kind: string }) => `${b.rule} ${b.kind}`).sort();
    expect(blocks).toEqual(['BR-316 Hợp đồng', 'BR-319 Tạm ứng', 'BR-320 Hóa đơn', 'BR-320 Nghiệm thu']);
  });

  it('raises BR-318, BR-328, BR-331, BR-338 and BR-340', async () => {
    const p = ctx.prisma;
    await p.parameter.upsert({ where: { code: 'TS-T3-NGAY-BAT-DAU-KIEM-SOAT' }, create: { code: 'TS-T3-NGAY-BAT-DAU-KIEM-SOAT', name: 'x', module: 'T3', valueType: 'CHUOI', value: '2026-11-02' }, update: { value: '2026-11-02' } });
    // Other files leave holidays and thresholds behind; this test sets its own.
    await p.holiday.deleteMany({ where: { day: { gte: new Date('2026-02-01'), lte: new Date('2026-03-01') } } });
    for (const [code, value] of [['TS-T3-VAT-LECH-TOI-DA', '1000'], ['TS-T3-THANHTOAN-HAN-NGAY-LV', '14']]) await p.parameter.upsert({ where: { code }, create: { code, name: code, module: 'T3', valueType: 'SO_NGUYEN', value }, update: { value } });
    const c = await p.contract.create({ data: { projectCode: '07', kind: 'CONSULTING', number: 'HĐ-1', name: 'Tư vấn', contractor: 'A', value: '1000', status: 'ACTIVE', signedOn: new Date('2026-01-01'), paymentTermDays: 5 } });
    await p.contractAcceptance.create({ data: { contractId: c.id, number: 1, minutesOn: new Date('2026-02-01'), valueBeforeTax: '100', tax: '0', value: '100', extraValue: '20' } });
    await p.contractInvoice.create({ data: { contractId: c.id, symbol: 'K', number: '1', issuedOn: new Date('2026-02-02'), kind: 'ACCEPTANCE', beforeTax: '1000000', vatRate: 8, tax: '50000', total: '1050000' } });
    await p.paymentClaim.create({ data: { contractId: c.id, number: 1, periodTo: new Date('2026-02-01'), completed: '100', previous: '0', current: '100', recovery: '0', retention: '0', penalty: '0', requested: '100', status: 'APPROVED', approvedAt: new Date('2026-02-02'), createdById: (await signInAs('qs', ['HOME-PMO-04'])).user.id } });
    const stopped = await p.contract.create({ data: { projectCode: '07', kind: 'CONSULTING', name: 'Dừng giữa chừng', contractor: 'B', value: '10', status: 'CLOSED', sourceKey: 'khach:1' } });
    const alerts = ctx.app.get(CostAlerts);
    expect((await alerts.br318('07')).map((x) => x.content)).toEqual(['HĐ-1 nghiệm thu đợt 1: phát sinh làm trước khi có PLHĐ']);
    expect((await alerts.br328('07')).map((x) => x.key.split(':')[1]).sort()).toEqual(['total', 'vat']);
    expect((await alerts.br331('07')).map((x) => x.objectId)).toEqual([stopped.id]);
    expect((await alerts.br338('07', '2026-03-01')).map((x) => x.dueOn)).toEqual(['2026-02-09']);
    expect(await alerts.br338('07', '2026-02-05')).toEqual([]);
    expect((await alerts.br340('07')).map((x) => x.content)).toEqual(['Dừng giữa chừng: dữ liệu lịch sử vi phạm quy tắc — thiếu số HĐ, thiếu ngày ký']);
  });

  it('extends a bond through BOND_VERSION and keeps its earlier versions; a signed contract cannot edit it in place', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: kt } = await signInAs('kt', ['HOME-FIN-02']);
    const { cookie: gd } = await signInAs('gd', ['HOME-PMO-01']);
    const c = (await http().post('/contracts').set('Cookie', qs).send({ projectCode: '07', kind: 'CONSULTING', number: 'HĐ-BL', name: 'Tư vấn', contractor: 'A', value: '100', bonds: [{ kind: 'ADVANCE', number: 'BL-1', issuer: 'Ngân hàng A', amount: '30', expiresOn: '2026-12-31' }] }).expect(201)).body;
    const bondId = c.bonds[0].id;
    await ctx.prisma.contract.update({ where: { id: c.id }, data: { status: 'ACTIVE', signedOn: new Date('2026-01-01') } });
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ bonds: [{ id: bondId, kind: 'ADVANCE', number: 'BL-1', issuer: 'Ngân hàng A', amount: '30', expiresOn: '2027-06-30' }] }).expect(409);
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ note: 'giữ bảo lãnh', bonds: [{ id: bondId, kind: 'ADVANCE', number: 'BL-1', issuer: 'Ngân hàng A', amount: '30', expiresOn: '2026-12-31' }] }).expect(200);
    await http().post(`/contract-retention/bonds/${bondId}/versions`).set('Cookie', qs).send({ expiresOn: '2027-06-30', reason: 'ngắn' }).expect(400);
    const { requestId } = (await http().post(`/contract-retention/bonds/${bondId}/versions`).set('Cookie', qs).send({ expiresOn: '2027-06-30', amount: '30', reason: 'Gia hạn theo tiến độ mới' }).expect(201)).body;
    await http().post(`/contract-retention/bonds/${bondId}/versions`).set('Cookie', qs).send({ expiresOn: '2027-07-30', reason: 'Gia hạn lần nữa luôn' }).expect(409);
    for (const who of [kt, gd]) await http().post(`/approvals/${requestId}/approve`).set('Cookie', who).send({}).expect(200);
    const b = (await http().get(`/contract-retention/bonds/${bondId}`).set('Cookie', qs).expect(200)).body;
    expect(b).toMatchObject({ version: 2, expiresOn: '2027-06-30', proposal: null, history: [{ version: 1, expiresOn: '2026-12-31', reason: 'Gia hạn theo tiến độ mới' }] });
    const list = (await http().get('/contract-retention/bonds?project=07').set('Cookie', qs).expect(200)).body.items;
    expect(list[0]).toMatchObject({ version: 2, pending: false, obligation: '0 đ dư tạm ứng' });
  });

  it('prints a payment request with the hash of its approved figures', async () => {
    const { cookie: qs, user } = await signInAs('qs', ['HOME-PMO-04']);
    const { user: gs } = await signInAs('gs', ['HOME-PMO-03']);
    const c = await ctx.prisma.contract.create({ data: { projectCode: '07', kind: 'CONSULTING', number: 'HĐ-TT', name: 'Tư vấn', contractor: 'A', value: '1000', status: 'ACTIVE', signedOn: new Date('2026-01-01') } });
    const claim = await ctx.prisma.paymentClaim.create({ data: { contractId: c.id, number: 1, periodTo: new Date('2026-02-01'), completed: '100', previous: '0', current: '100', recovery: '0', retention: '5', penalty: '0', requested: '95', status: 'CONFIRMED', createdById: user.id, confirmedById: gs.id } });
    expect((await http().get(`/payments/claims/${claim.id}/print`).set('Cookie', qs).expect(200)).body).toMatchObject({ matches: null, approvedHash: null, requested: '95', contract: { project: 'Cát Tường Smart City' } });
    await http().post(`/payments/claims/${claim.id}/approve`).set('Cookie', qs).expect(201);
    const printed = (await http().get(`/payments/claims/${claim.id}/print`).set('Cookie', qs).expect(200)).body;
    expect(printed).toMatchObject({ matches: true, hash: expect.stringMatching(/^[0-9a-f]{64}$/), createdBy: 'qs', confirmedBy: 'gs', approvedBy: 'qs' });
    await ctx.prisma.paymentClaim.update({ where: { id: claim.id }, data: { requested: '96' } });
    expect((await http().get(`/payments/claims/${claim.id}/print`).set('Cookie', qs).expect(200)).body.matches).toBe(false);
  });

  it('lists the alert test minutes from the register on «Chất lượng dữ liệu hợp đồng»', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    await ctx.prisma.documentType.upsert({ where: { code: 'LVB-BB' }, create: { code: 'LVB-BB', name: 'Biên bản' }, update: {} });
    await ctx.prisma.projectDocument.create({ data: { projectCode: '07', code: 'VB-BB-1', rootId: '00000000-0000-4000-8000-0000000000b1', docType: 'LVB-BB', number: '01/BB-KT', summary: 'Biên bản kiểm thử cảnh báo Trục 3 đợt 1' } });
    await ctx.prisma.projectDocument.create({ data: { projectCode: '07', code: 'VB-BB-2', rootId: '00000000-0000-4000-8000-0000000000b2', docType: 'LVB-BB', number: '02/BB', summary: 'Biên bản giao ban' } });
    const q = (await http().get('/contract-quality?project=07').set('Cookie', qs).expect(200)).body;
    expect(q.testRuns.map((t: { number: string }) => t.number)).toEqual(['01/BB-KT']);
  });
});
