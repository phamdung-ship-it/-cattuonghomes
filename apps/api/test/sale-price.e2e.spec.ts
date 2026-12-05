import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('social-housing sale price', () => {
  it('computes the price from cost, capped profit and floor area, and the refund after the final account', async () => {
    await ctx.prisma.project.create({ data: { code: '50', name: 'Nhà ở xã hội thử' } });
    const { cookie: legal } = await signInAs('pl', ['HOME-PMO-02']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const price = { costs: [{ item: 'Xây dựng', amount: '900000000000' }, { item: 'Lãi vay', amount: '100000000000' }], profitRate: 10, saleArea: 50000, vatRate: 5 };

    await http().put('/projects/50/sale-price/PROPOSED').set('Cookie', qs).send(price).expect(403);
    await http().put('/projects/50/sale-price/PROPOSED').set('Cookie', legal).send({ ...price, profitRate: 12 }).expect(400);
    await http().put('/projects/50/sale-price/PROPOSED').set('Cookie', legal).send({ ...price, route: 'B' }).expect(200);

    let view = (await http().get('/projects/50/sale-price').set('Cookie', qs).expect(200)).body;
    expect(view).toMatchObject({ route: 'B', proposed: { perM2: 23_100_000, cost: '1000000000000' }, settled: null, difference: null });
    expect(view.steps[0]).toMatchObject({ code: 'GB.1', name: 'Lập hồ sơ đề nghị thẩm định giá bán', state: 'waiting' });
    expect(view.needs.every((n: { ok: boolean }) => !n.ok)).toBe(true);

    await http().put('/projects/50/sale-price/SETTLED').set('Cookie', legal).send({ ...price, costs: [{ item: 'Xây dựng', amount: '950000000000' }] }).expect(200);
    view = (await http().get('/projects/50/sale-price').set('Cookie', qs).expect(200)).body;
    expect(view.difference).toEqual({ perM2: -1_155_000, refundPer60m2: 69_300_000 });
  });
});
