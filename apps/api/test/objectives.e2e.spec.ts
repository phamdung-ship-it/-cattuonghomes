import { DocumentReader } from '../src/intake/reader';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('year objectives without a KPI set (L17)', () => {
  it('cascades company objectives → AI key results → department objectives → a month goal, and opens a quarter with no KPI', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-01']);
    const { cookie: tp } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: kt } = await signInAs('ketoan', ['HOME-FIN-02']);

    // No objectives and no KPI: the quarter still cannot open.
    await http().post('/ops/cycles').set('Cookie', hc).send({ year: 2027, quarter: 1 }).expect(400);

    // Company objectives on the BSC fronts, with no target or weight.
    await http().post('/ops/objectives').set('Cookie', tp).send({ year: 2027, perspective: 'FINANCE', title: 'Không được lập' }).expect(403);
    const cash = (await http().post('/ops/objectives').set('Cookie', hc).send({ year: 2027, perspective: 'FINANCE', title: 'Dòng tiền dự án luôn dương' }).expect(201)).body;
    const people = (await http().post('/ops/objectives').set('Cookie', hc).send({ year: 2027, perspective: 'LEARNING', title: 'Mọi phòng dùng nhân sự số hằng tuần' }).expect(201)).body;
    await http().post('/ops/objectives').set('Cookie', hc).send({ year: 2027, title: 'Thiếu mặt trận' }).expect(400);

    // The head asks the AI for key results; it sees the company objectives and the department's duties.
    const reader = ctx.app.get(DocumentReader);
    await http().post('/ops/objectives/2027/FIN/ai').set('Cookie', tp).expect(409);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    await http().post('/ops/objectives/2027/PMO/ai').set('Cookie', tp).expect(403);
    // Without the seats' duties the model can only guess, so the head is sent to write them first.
    await http().post('/ops/objectives/2027/FIN/ai').set('Cookie', tp).expect(400);
    const seat = await ctx.prisma.position.findFirstOrThrow({ where: { department: 'FIN', active: true } });
    await ctx.prisma.position.update({ where: { code: seat.code }, data: { jd: { duties: 'Lập kế hoạch dòng tiền, theo dõi công nợ khách hàng mua nhà' } } });
    const brief = vi.spyOn(reader, 'brief').mockImplementation(async (input) => {
      expect(input.facts).toContain('Dòng tiền dự án luôn dương');
      // Each line becomes a key result, so the model is told to leave the section empty rather than explain.
      expect(input.sections.every((x) => x.list)).toBe(true);
      expect(input.sharp).toBe(true);
      return { o0: '- Lập kế hoạch dòng tiền 12 tháng trước ngày 10 hằng tháng\n2. Thu hồi công nợ quá hạn dưới 30 ngày', o1: '' };
    });
    const { items } = (await http().post('/ops/objectives/2027/FIN/ai').set('Cookie', tp).expect(200)).body;
    expect(brief).toHaveBeenCalledOnce();
    expect(items).toEqual([
      { parentId: cash.id, title: 'Lập kế hoạch dòng tiền 12 tháng trước ngày 10 hằng tháng' },
      { parentId: cash.id, title: 'Thu hồi công nợ quá hạn dưới 30 ngày' },
    ]);

    // The head edits one, keeps both; a key result must hang from a company objective.
    await http().post('/ops/objectives/2027/FIN/accept').set('Cookie', tp).send({ items: [{ parentId: '00000000-0000-4000-8000-000000000000', title: 'Lạc' }] }).expect(400);
    await http().post('/ops/objectives/2027/FIN/accept').set('Cookie', kt).send({ items }).expect(403);
    await http().post('/ops/objectives/2027/FIN/accept').set('Cookie', tp).send({ items: [items[0], { ...items[1], title: 'Thu hồi công nợ quá hạn dưới 20 ngày' }] }).expect(201);
    const list = (await http().get('/ops/objectives/2027').set('Cookie', kt).expect(200)).body;
    const fin = list.objectives.filter((o: { departmentCode: string | null }) => o.departmentCode === 'FIN');
    expect(fin).toHaveLength(2);
    expect(fin[1]).toMatchObject({ parentId: cash.id, perspective: 'FINANCE', title: 'Thu hồi công nợ quá hạn dưới 20 ngày' });
    expect(list).toMatchObject({ canEditCompany: false, canEditDepartments: [] });

    // The accountant's May plan takes its goal from a department objective; one from another department is refused.
    const { id: plan } = (await http().post('/work-plans').set('Cookie', kt).send({ month: '2027-05' }).expect(201)).body;
    const view = (await http().get(`/work-plans/${plan}`).set('Cookie', kt).expect(200)).body;
    expect(view.kpis).toEqual([]);
    expect(view.objectives.map((o: { value: string }) => o.value)).toEqual(fin.map((o: { id: string }) => o.id));
    await http().put(`/work-plans/${plan}`).set('Cookie', kt).send({ goals: [{ text: 'Sai phòng', objectiveId: people.id }], aiUses: [], risks: [] }).expect(400);
    await http().put(`/work-plans/${plan}`).set('Cookie', kt).send({ goals: [{ text: 'Thu hồi 3 khoản nợ quá hạn', objectiveId: fin[1].id }], aiUses: [], risks: [] }).expect(200);
    expect((await http().get(`/work-plans/${plan}`).set('Cookie', kt).expect(200)).body.goals).toEqual([{ text: 'Thu hồi 3 khoản nợ quá hạn', kpiId: null, objectiveId: fin[1].id }]);

    // The quarter opens on objectives alone and shows them.
    await http().post('/ops/cycles').set('Cookie', hc).send({ year: 2027, quarter: 1 }).expect(201);
    const cycle = (await http().get('/ops/cycles/2027-Q1').set('Cookie', hc).expect(200)).body;
    expect(cycle.kpis).toEqual([]);
    expect(cycle.objectives).toHaveLength(4);

    // Removing a company objective takes its key results with it.
    await http().delete(`/ops/objectives/${cash.id}`).set('Cookie', tp).expect(403);
    await http().delete(`/ops/objectives/${cash.id}`).set('Cookie', hc).expect(200);
    expect(await ctx.prisma.objective.count({ where: { year: 2027 } })).toBe(1);
  });

  it('hands a company objective to the departments picked, for the months picked, and starts those months with it (L63)', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-01']);
    const { cookie: kt } = await signInAs('ketoan', ['HOME-FIN-02']);

    await http().post('/ops/objectives').set('Cookie', hc).send({ year: 2027, perspective: 'FINANCE', title: 'Sai phòng', departments: ['NOPE'] }).expect(400);
    await http().post('/ops/objectives').set('Cookie', hc).send({ year: 2027, perspective: 'FINANCE', title: 'Sai tháng', months: [13] }).expect(400);
    const cash = (await http().post('/ops/objectives').set('Cookie', hc).send({ year: 2027, perspective: 'FINANCE', title: 'Quyết toán thuế đúng hạn', months: [6, 4], departments: ['FIN', 'PMO'] }).expect(201)).body;
    expect(cash.months).toEqual([4, 6]);
    const held = await ctx.prisma.objective.findMany({ where: { parentId: cash.id }, orderBy: { departmentCode: 'asc' } });
    expect(held.map((k) => [k.departmentCode, k.title, k.months])).toEqual([['FIN', 'Quyết toán thuế đúng hạn', [4, 6]], ['PMO', 'Quyết toán thuế đúng hạn', [4, 6]]]);

    // Taking PMO off the list drops its copy; FIN keeps its own, edits included.
    await ctx.prisma.objective.update({ where: { id: held[0]!.id }, data: { title: 'Nộp tờ khai quyết toán trước 31/03' } });
    await http().put(`/ops/objectives/${cash.id}`).set('Cookie', hc).send({ title: cash.title, departments: ['FIN'], months: [6] }).expect(200);
    expect((await ctx.prisma.objective.findMany({ where: { parentId: cash.id } })).map((k) => [k.departmentCode, k.title, k.months])).toEqual([['FIN', 'Nộp tờ khai quyết toán trước 31/03', [6]]]);

    // June starts with the objective set for June; May does not, but can still pick it.
    const { id: june } = (await http().post('/work-plans').set('Cookie', kt).send({ month: '2027-06' }).expect(201)).body;
    const jv = (await http().get(`/work-plans/${june}`).set('Cookie', kt).expect(200)).body;
    expect(jv.goals).toEqual([{ text: 'Nộp tờ khai quyết toán trước 31/03', kpiId: null, objectiveId: held[0]!.id }]);
    expect(jv.objectives[0]).toEqual({ value: held[0]!.id, label: 'Tháng này · Nộp tờ khai quyết toán trước 31/03' });
    const { id: may } = (await http().post('/work-plans').set('Cookie', kt).send({ month: '2027-05' }).expect(201)).body;
    expect((await http().get(`/work-plans/${may}`).set('Cookie', kt).expect(200)).body.goals).toEqual([]);
  });
});
