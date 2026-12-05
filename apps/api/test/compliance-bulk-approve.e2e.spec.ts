import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('«Duyệt & kích hoạt tất cả» compliance duties', () => {
  it('approves the ticked proposals or all of them, head only, and opens their periods', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const add = async (title: string) => (await http().post('/legal/duties').set('Cookie', legal).send({ title, kind: 'REPORT', authority: 'Sở Xây dựng', basis: 'Luật Nhà ở', recurrence: 'MONTHLY', dueOn: '2026-12-20', ownerSeat: 'HOME-FIN-01' }).expect(201)).body.id as string;
    const [a, b, c] = [await add('Báo cáo A'), await add('Báo cáo B'), await add('Báo cáo C')];

    await http().post('/legal/duty-approvals').set('Cookie', legal).send({}).expect(403);
    expect((await http().post('/legal/duty-approvals').set('Cookie', head).send({ ids: [a] }).expect(200)).body.approved).toBe(1);
    const approved = async () => (await ctx.prisma.complianceTask.findMany({ where: { approvedAt: { not: null } }, select: { id: true } })).map((d) => d.id).sort();
    expect(await approved()).toEqual([a]);
    expect(await ctx.prisma.compliancePeriod.count({ where: { taskId: a } })).toBeGreaterThan(0);

    expect((await http().post('/legal/duty-approvals').set('Cookie', head).send({}).expect(200)).body.approved).toBe(2);
    expect(await approved()).toEqual([a, b, c].sort());
    expect(await ctx.prisma.compliancePeriod.count({ where: { taskId: c } })).toBeGreaterThan(0);

    const updates = (await http().get('/legal/duty-updates').set('Cookie', legal).expect(200)).body;
    expect(updates).toEqual({ steps: { newLaws: expect.any(Number), impactsOpen: expect.any(Number) }, items: [] });
  });
});
