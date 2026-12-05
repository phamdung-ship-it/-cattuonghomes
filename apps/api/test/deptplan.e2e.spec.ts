import { seedDeptPlans } from '../src/ops/seed-dept-plans';
import { seedKpis } from '../src/ops/seed-kpis';
import { PrismaService } from '../src/prisma.service';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('department year plans (Phụ lục L tầng 2)', () => {
  it('cascades department KPI → quarter action → a person’s monthly line → done, and rolls back up', async () => {
    const prisma = ctx.app.get(PrismaService);
    await seedKpis(prisma, 2027);
    await seedDeptPlans(prisma, 2027);
    const { cookie: tp } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: kt, user: ktUser } = await signInAs('ketoan', ['HOME-FIN-02']);
    const { cookie: hc } = await signInAs('qs', ['HOME-PMO-04']);

    // Phụ lục L mục 4 is laid down for the five departments.
    const list = (await http().get('/dept-plans/2027').set('Cookie', tp).expect(200)).body;
    expect(list.map((d: { code: string }) => d.code).sort()).toEqual(['ADM', 'FIN', 'IC', 'PMO', 'SAL']);
    const fin = (await http().get('/dept-plans/FIN/2027').set('Cookie', tp).expect(200)).body;
    expect(fin.canEdit).toBe(true);
    expect(fin.mission).toMatch(/dòng tiền/);
    const q2 = fin.actions.find((a: { quarter: number | null }) => a.quarter === 2);

    // Only the head (or BSC) edits; the action is tied to one of the department's KPIs.
    await http().put(`/dept-plans/actions/${q2.id}`).set('Cookie', kt).send({ title: q2.title, quarter: 2, kpiId: fin.kpis[0].id }).expect(403);
    const otherKpi = (await http().get('/dept-plans/PMO/2027').set('Cookie', tp).expect(200)).body.kpis[0].id;
    await http().put(`/dept-plans/actions/${q2.id}`).set('Cookie', tp).send({ title: q2.title, quarter: 2, kpiId: otherKpi }).expect(400);
    await http().put(`/dept-plans/actions/${q2.id}`).set('Cookie', tp).send({ title: q2.title, quarter: 2, kpiId: fin.kpis[0].id }).expect(200);
    await http().put('/dept-plans/FIN/2027').set('Cookie', hc).send({ mission: 'x', resources: '', coordination: '', risks: '', outputs: '', targets: [] }).expect(403);

    // August is in fiscal quarter 2: the picker offers its focus tasks and the monthly actions, not quarter 1.
    const offer = (await http().get(`/work-plans/dept-actions?month=2027-08&userId=${ktUser.id}`).set('Cookie', tp).expect(200)).body;
    expect(offer.every((a: { quarter: number | null }) => a.quarter === 2 || a.quarter === null)).toBe(true);
    const q1 = fin.actions.find((a: { quarter: number | null }) => a.quarter === 1);
    // The head hands the action down into August; a quarter-1 action does not fit August.
    const line = { month: '2027-08', userId: ktUser.id, title: 'Lịch thanh toán hạ tầng ĐHP tháng 8', dueOn: '2027-08-20' };
    await http().post('/work-plans/items').set('Cookie', tp).send({ ...line, actionId: q1.id }).expect(400);
    const { id: item } = (await http().post('/work-plans/items').set('Cookie', tp).send({ ...line, actionId: q2.id }).expect(201)).body;
    const unplanned = (await http().post('/work-plans/items').set('Cookie', kt).send({ month: '2027-08', title: 'Hỗ trợ kiểm kê quỹ', dueOn: '2027-08-25' }).expect(201)).body.id;
    expect((await http().get(`/work-plans/items/${item}`).set('Cookie', kt).expect(200)).body).toMatchObject({ source: 'Kế hoạch phòng', action: { id: q2.id } });
    expect((await http().get(`/work-plans/items/${unplanned}`).set('Cookie', kt).expect(200)).body.source).toBe('Phát sinh');

    // Done and accepted, it shows on the department plan under its action and KPI.
    await prisma.workItem.update({ where: { id: item }, data: { state: 'DONE' } });
    const after = (await http().get('/dept-plans/FIN/2027').set('Cookie', kt).expect(200)).body;
    expect(after.canEdit).toBe(false);
    expect(after.actions.find((a: { id: string }) => a.id === q2.id)).toMatchObject({ items: 1, itemsDone: 1, people: ['ketoan'] });
    expect(after.kpis[0]).toMatchObject({ actions: 1 });
    await http().delete(`/dept-plans/actions/${q2.id}`).set('Cookie', tp).expect(409);
  });
});
