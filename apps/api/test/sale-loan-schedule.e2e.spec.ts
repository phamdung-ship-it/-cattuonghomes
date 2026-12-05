import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('sales: loan schedule', () => {
  it('draws the interest and principal periods of a loan agreement and keeps a paid period when drawn again', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Khách 1', phone: '0900000001' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', code: 'A-1', kind: 'APARTMENT', status: 'CONTRACTED' } });
    const k = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', contractNo: '0205/HĐV/KH-N1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, price: 600_000_000, total: 600_000_000, status: 'SIGNED', createdById: head.user.id } });
    const terms = { contractId: k.id, effOn: '2026-01-15', termMonths: 6, intPeriod: 3, intMode: 'RENT', rent: 1_000_000, principal: 'AT_MATURITY' };

    expect((await http().get('/sale/loan-schedule/contracts').set('Cookie', head.cookie).expect(200)).body.map((c: { number: string }) => c.number)).toEqual(['0205/HĐV/KH-N1']);
    await http().post('/sale/loan-schedule/plan').set('Cookie', head.cookie).send(terms).expect(201);
    let rows = (await http().get('/sale/loan-schedule').set('Cookie', head.cookie).expect(200)).body;
    expect(rows.map((r: { kind: string; amount: number }) => [r.kind, r.amount])).toEqual([['INTEREST', 3_000_000], ['INTEREST', 3_000_000], ['PRINCIPAL', 600_000_000]]);

    await http().put(`/sale/loan-schedule/${rows[0].id}`).set('Cookie', head.cookie).send({ paidOn: '2026-04-14', paidAmount: 3_000_000 }).expect(200);
    await http().post('/sale/loan-schedule/plan').set('Cookie', head.cookie).send({ ...terms, rent: 2_000_000 }).expect(201);
    rows = (await http().get('/sale/loan-schedule').set('Cookie', head.cookie).expect(200)).body;
    expect(rows.map((r: { amount: number }) => r.amount)).toEqual([3_000_000, 6_000_000, 600_000_000]);
  });
});
