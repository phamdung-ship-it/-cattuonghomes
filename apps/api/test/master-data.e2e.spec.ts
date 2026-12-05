import { monthEnd, monthStart } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const t1 = '2027-06-01';

describe('master data (MD-A, MD-C, spec 3.2)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat', t1On: new Date(t1), months: 50 } });
    const line = (data: Record<string, unknown>) => ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'CONSTRUCTION', name: 'x', duration: 5, ...data } });
    await line({ code: 'M3', name: 'Xong hạ tầng giai đoạn 1', track: 'MANAGEMENT', milestone: true, duration: 0, constraintOn: new Date(monthEnd(t1, 12)) });
    await line({ code: 'G07-08', constraintOn: new Date(monthStart(t1, 2)) });
    await line({ code: 'G07-03', constraintOn: new Date(monthStart(t1, 1)), actualStart: new Date('2027-06-02') });
    await line({ code: '232', track: 'LEGAL', constraintOn: new Date('2023-09-26') });
  });

  it('lists the nineteen tables with what each still lacks', async () => {
    const { cookie } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const r = (await http().get('/master-data/08').set('Cookie', cookie).expect(200)).body;
    expect(r.tables).toHaveLength(19);
    expect(r.tables[0]).toMatchObject({ code: 'MD-01', state: 'warn', note: 'Thiếu chủ đầu tư, địa điểm, tổng mức đầu tư' });
    expect(r.tables.find((t: { code: string }) => t.code === 'MD-06')).toMatchObject({ state: 'bad', note: 'Chưa nạp' });
    expect(r.canChangeT1).toBe(false);
  });

  it('previews a new T1, lets only the director apply it with a reason, and logs it', async () => {
    const { cookie: head } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const { cookie: bod } = await signInAs('gdk', ['HOME-BOD-01']);
    const next = '2027-09-01';
    const view = (await http().post('/master-data/08/t1/preview').set('Cookie', head).send({ t1On: next }).expect(200)).body;
    expect(view).toMatchObject({ from: t1, to: next, tasks: { moved: 1, kept: 2, done: 0 }, milestones: [{ code: 'M3', to: monthEnd(next, 12) }] });
    expect(view).not.toHaveProperty('moves');
    expect(await ctx.prisma.project.findUnique({ where: { code: '08' } }).then((p) => p!.t1On!.toISOString().slice(0, 10))).toBe(t1);

    await http().post('/master-data/08/t1').set('Cookie', head).send({ t1On: next, reason: 'Chờ gia hạn hợp đồng dự án' }).expect(403);
    await http().post('/master-data/08/t1').set('Cookie', bod).send({ t1On: next }).expect(400);
    await http().post('/master-data/08/t1').set('Cookie', bod).send({ t1On: next, reason: 'Chờ gia hạn hợp đồng dự án' }).expect(200);

    const lines = new Map((await ctx.prisma.scheduleTask.findMany({ where: { projectCode: '08' } })).map((t) => [t.code, t.constraintOn!.toISOString().slice(0, 10)]));
    expect(Object.fromEntries(lines)).toEqual({ M3: monthEnd(next, 12), 'G07-08': monthStart(next, 2), 'G07-03': monthStart(t1, 1), 232: '2023-09-26' });
    const log = (await http().get('/master-data/08').set('Cookie', head).expect(200)).body.changes;
    expect(log).toEqual([expect.objectContaining({ tableCode: 'MD-01', field: 't1On', before: t1, after: next, reason: 'Chờ gia hạn hợp đồng dự án', by: expect.any(String) })]);
  });

  it('applies a T1 the head of PMO proposes only when the director approves it', async () => {
    const { cookie: head } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const { cookie: bod } = await signInAs('gdk', ['HOME-BOD-01']);
    const next = '2027-08-01';
    const { id } = (await http().post('/master-data/08/t1/request').set('Cookie', head).send({ t1On: next, reason: 'Chờ gia hạn hợp đồng dự án' }).expect(200)).body;
    await http().post('/master-data/08/t1/request').set('Cookie', head).send({ t1On: next, reason: 'Gửi lại lần hai' }).expect(409);
    expect((await http().get('/master-data/08').set('Cookie', head).expect(200)).body.pendingT1).toMatchObject({ id, t1On: next });
    expect((await ctx.prisma.project.findUnique({ where: { code: '08' } }))!.t1On!.toISOString().slice(0, 10)).toBe(t1);

    await http().post(`/approvals/${id}/approve`).set('Cookie', bod).send({}).expect(200);
    const md = (await http().get('/master-data/08').set('Cookie', head).expect(200)).body;
    expect(md).toMatchObject({ project: { t1On: next }, pendingT1: null, changes: [expect.objectContaining({ after: next, reason: 'Chờ gia hạn hợp đồng dự án' })] });
  });
});
