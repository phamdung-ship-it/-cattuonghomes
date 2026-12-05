import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const month = vnDay(new Date()).slice(0, 7);

describe('monthly cash plan of the Khối app (FIN-03, FIN-05, FIN-15, FIN-16)', () => {
  it('plans a month, has it controlled and approved, then sums it and sets it against what was paid', async () => {
    const { user: planner, cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
    await ctx.prisma.legalEntity.create({ data: { code: 'PN1', name: 'Công ty A', search: 'cong ty a' } });

    const line = (b: object) => http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, entityCode: 'PN1', ...b });
    await line({ category: 'Thu bán hàng', amount: '100' }).expect(400);
    await http().post('/finance/plans').set('Cookie', staff).send({ direction: 'OUT', month, category: 'Thuế', amount: '100' }).expect(403);
    const a = (await line({ category: 'Chi phí hoạt động', counterparty: 'NCC A', note: 'Văn phòng', amount: '1000' }).expect(201)).body;
    await line({ category: 'Thuế', note: 'Thuế GTGT', amount: '500' }).expect(201);

    // A draft line does not move Rolling Cash; the plan is submitted as one request and sits at control.
    const before = (await http().get('/finance/cash').set('Cookie', chief).expect(200)).body;
    const sent = (await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'OUT', month }).expect(201)).body;
    expect(sent.lines).toBe(2);
    await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'OUT', month }).expect(400);
    let list = (await http().get(`/finance/plans?direction=OUT&month=${month}`).set('Cookie', chief).expect(200)).body;
    expect(list.counts).toMatchObject({ CONTROL: 2, DRAFT: 0 });
    await http().patch(`/finance/plans/${a.id}`).set('Cookie', clerk).send({ amount: '5' }).expect(409);
    await http().patch(`/finance/plans/${a.id}`).set('Cookie', chief).send({ approvedAmount: '800' }).expect(200);

    // Control first: approving at the control step does nothing, controlling does; then the director approves.
    await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'APPROVE' }).expect(409);
    expect((await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'CONTROL' }).expect(200)).body.done).toHaveLength(1);
    expect((await http().post('/finance/plans/decide').set('Cookie', boss).send({ direction: 'OUT', month, action: 'APPROVE' }).expect(200)).body.done).toHaveLength(1);
    list = (await http().get(`/finance/plans?direction=OUT&month=${month}`).set('Cookie', chief).expect(200)).body;
    expect(list.counts).toMatchObject({ APPROVED: 2 });
    expect(list.totals.approvedAmount).toBe('1300');
    await http().delete(`/finance/plans/${a.id}`).set('Cookie', clerk).expect(409);

    // The approved amounts count in Rolling Cash, the summary and the execution report.
    const after = (await http().get('/finance/cash').set('Cookie', chief).expect(200)).body;
    const out = (b: { rows: { month: string; other: string }[] }) => Number(b.rows.find((r) => r.month === month)?.other ?? 0);
    expect(out(after) - out(before)).toBe(1300);
    const summary = (await http().get(`/finance/plans/summary?month=${month}&entity=PN1`).set('Cookie', chief).expect(200)).body;
    expect(summary).toMatchObject({ totalIn: '0', totalOut: '1300', closing: '-1300' });
    expect(summary.outflow).toEqual([{ group: 'Chi phí hoạt động', count: 1, amount: '800' }, { group: 'Thuế', count: 1, amount: '500' }]);

    const spend = await ctx.prisma.spendRequest.create({ data: { code: 'DNC-1', kind: 'EXPENSE', payee: 'NCC A', purpose: 'Văn phòng', amount: '300', dueOn: new Date(`${month}-01`), status: 'PAID', createdById: planner.id, search: 'dnc-1' } });
    await ctx.prisma.spendPayment.create({ data: { requestId: spend.id, paidOn: new Date(`${month}-01`), amount: '300', createdById: planner.id } });
    const exec = (await http().get(`/finance/plans/execution?month=${month}`).set('Cookie', chief).expect(200)).body;
    expect(exec.outflow.find((r: { group: string }) => r.group === 'Chi phí hoạt động')).toEqual({ group: 'Chi phí hoạt động', plan: '800', actual: '300', left: '500', done: 37.5 });
    expect(exec.totalOut).toMatchObject({ plan: '1300', actual: '300' });
    // Per line: approved lines carry what was spent in their month, entity and group; PN1 has no project, so nothing yet.
    const lines = (await http().get(`/finance/plans?direction=OUT&month=${month}`).set('Cookie', chief).expect(200)).body.items;
    expect(lines.find((l: { id: string }) => l.id === a.id)).toMatchObject({ done: '0', donePct: 0 });

    // FIN-15A: a planned opening replaces the actual balance in the summary; one per legal entity, month and round.
    await http().post('/finance/plans/openings').set('Cookie', staff).send({ entityCode: 'PN1', month, amount: '2000' }).expect(403);
    const opening = (await http().post('/finance/plans/openings').set('Cookie', clerk).send({ entityCode: 'PN1', month, amount: '2000' }).expect(201)).body;
    await http().post('/finance/plans/openings').set('Cookie', clerk).send({ entityCode: 'PN1', month, amount: '1' }).expect(409);
    expect((await http().get(`/finance/plans/summary?month=${month}&entity=PN1`).set('Cookie', chief).expect(200)).body).toMatchObject({ opening: '2000', closing: '700' });
    await http().patch(`/finance/plans/openings/${opening.id}`).set('Cookie', clerk).send({ amount: '2500' }).expect(200);
    expect((await http().get(`/finance/plans/openings?month=${month}`).set('Cookie', chief).expect(200)).body.items).toEqual([expect.objectContaining({ entityName: 'Công ty A', amount: '2500' })]);
    await http().delete(`/finance/plans/openings/${opening.id}`).set('Cookie', clerk).expect(200);

    // FIN-12: the year view reads the latest approved annual plan of each legal entity, not the monthly plans.
    const fy = (await http().get('/finance/plans/year').set('Cookie', chief).expect(200)).body.year as number;
    expect((await http().get(`/finance/plans/year?year=${fy}`).set('Cookie', chief).expect(200)).body.outflow).toEqual([]);
    const plan = async (version: number, tax: string, approved: boolean) => {
      const p = await ctx.prisma.annualPlan.create({ data: { entityCode: 'PN1', fiscalYear: fy, version, approvedAt: approved ? new Date() : null } });
      await ctx.prisma.cashPlanLine.createMany({ data: [
        { direction: 'OUT', category: 'tax', month: `${fy}-04`, amount: tax, planned: true, entityCode: 'PN1', annualPlanId: p.id },
        { direction: 'IN', category: 'rental', month: `${fy + 1}-03`, amount: '900', planned: true, entityCode: 'PN1', annualPlanId: p.id },
      ] });
    };
    await plan(1, '400', true);
    await plan(2, '700', true);
    await plan(3, '999', false);
    const year = (await http().get(`/finance/plans/year?year=${fy}`).set('Cookie', chief).expect(200)).body;
    expect(year.outflow).toEqual([{ group: 'Chi thuế', cells: expect.any(Array), total: '700' }]);
    expect(year.inflow[0]).toMatchObject({ group: 'Thu cho thuê', total: '900' });
    expect(year.net.at(-1).cumulative).toBe('200');
  });
});
