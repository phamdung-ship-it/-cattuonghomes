import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const month = vnDay(new Date()).slice(0, 7);

describe('budget summary for the whole Khối (FIN-15)', () => {
  it('sums every legal entity, taking the actual balance of those without a planned opening', async () => {
    const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
    await ctx.prisma.legalEntity.createMany({ data: [{ code: 'PN1', name: 'Công ty Mẫu A', search: 'cong ty mau a' }, { code: 'PN2', name: 'Công ty Mẫu B', search: 'cong ty mau b' }] });
    const account = await ctx.prisma.projectAccount.create({ data: { entityCode: 'PN2', owner: 'Công ty Mẫu B', bank: 'NH Mẫu', number: '999' } });
    const before = new Date(new Date(`${month}-01`).getTime() - 86_400_000);
    await ctx.prisma.cashBalance.create({ data: { on: before, account: 'NH Mẫu 999', amount: '700', accountId: account.id } });
    await http().post('/finance/plans/openings').set('Cookie', clerk).send({ entityCode: 'PN1', month, amount: '2000' }).expect(201);
    const line = (entityCode: string, amount: string) => ({ month, direction: 'OUT' as const, category: 'Thuế', amount, planned: true, entityCode, approvedAt: new Date() });
    await ctx.prisma.cashPlanLine.createMany({ data: [line('PN1', '100'), line('PN2', '50')] });

    const summary = (q: string) => http().get(`/finance/plans/summary?month=${month}${q}`).set('Cookie', clerk).expect(200).then((r) => r.body);
    expect(await summary('')).toMatchObject({ opening: '2700', totalOut: '150', closing: '2550' });
    expect(await summary('&entity=PN1')).toMatchObject({ opening: '2000', totalOut: '100' });
    expect(await summary('&entity=PN2')).toMatchObject({ opening: '700', totalOut: '50' });
  });
});
