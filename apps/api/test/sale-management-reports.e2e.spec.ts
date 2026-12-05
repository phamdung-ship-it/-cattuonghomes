import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('sales: management reports', () => {
  it('answers every summary report with its columns and totals the debt of a signed contract', async () => {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Khách 1', phone: '0900000001' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', code: 'A-1', kind: 'APARTMENT', status: 'CONTRACTED' } });
    await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date('2026-12-02'), installments: { create: [{ no: 1, title: 'Đợt 1', amount: 300_000_000, paidAmount: 100_000_000, dueOn: new Date('2026-12-10') }] } } });
    for (const kind of ['revenue', 'cashflow', 'docs', 'handover', 'tickets', 'kpi', 'funnel', 'overdue_trend', 'late_interest', 'commission', 'lead_time']) {
      const r = (await http().get(`/sale/management-report/${kind}?from=2026-12-01&to=2026-12-31`).set('Cookie', head.cookie).expect(200)).body;
      expect(r.cols.length).toBeGreaterThan(2);
    }
    const rev = (await http().get('/sale/management-report/revenue?from=2026-12-01&to=2026-12-31').set('Cookie', head.cookie).expect(200)).body.rows[0];
    expect(rev).toMatchObject({ group: '08', contracts: 1, signedP: 1_000_000_000, total: 300_000_000, paid: 100_000_000, left: 200_000_000 });
    await http().get('/sale/management-report/nope').set('Cookie', head.cookie).expect(400);
  });
});
