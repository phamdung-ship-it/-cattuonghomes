import { readFileSync } from 'node:fs';
import { loadDhp, type TaskRow } from '../scripts/load-dhp';
import { vnDay } from '../src/positions/positions';
import { PapersService } from '../src/schedule/papers.service';
import { monthEnd, monthStart } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const plan = JSON.parse(readFileSync(`${__dirname}/../scripts/dhp/plan.json`, 'utf8'));
const today = vnDay(new Date());
// T1 two months back, so the sample has a past, a current and a future line whatever day the suite runs.
const t1 = monthStart(`${today.slice(0, 7)}-01`, -1);
const row = (code: string, owner: string, startMonth: number, endMonth: number, extra: Partial<TaskRow> = {}): TaskRow =>
  ({ code, lot: code.startsWith('G') ? code.slice(0, 3) : null, name: `Việc ${code}`, doer: 'Con người (định biên)', owner, aiStaff: null, startMonth, endMonth, early: false, ...extra });

interface Line { id: string; code: string; status: string; lot: { code: string } | null; owner: { code: string }; progress: number }

describe('my tasks and the project board (spec 6.11, DH-01)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await loadDhp(ctx.prisma, { ...plan, project: { ...plan.project, t1On: t1 } }, [
      row('DA-01', 'HOME-PMO-01', 1, 1),
      row('G01-01', 'HOME-PMO-04', 2, 6, { aiStaff: 'HOME-AI-04 Chuyên viên pháp chế số' }),
      row('G01-02', 'HOME-PMO-04', 20, 21),
      row('G07-01', 'HOME-PMO-04', 30, 31, { early: true }),
    ], false);
  });

  it('loads the plan in plan months and refuses to overwrite it without --replace', async () => {
    const lines = await ctx.prisma.scheduleTask.findMany({ where: { projectCode: '08' } });
    expect(lines).toHaveLength(1 + 17 + 1 + 2 + 4);
    const m3 = lines.find((l) => l.code === 'M3')!;
    expect(m3.constraintOn?.toISOString().slice(0, 10)).toBe(monthEnd(t1, 12));
    await expect(loadDhp(ctx.prisma, plan, [], false)).rejects.toThrow('--replace');
  });

  it('lists the seat’s own lines with their status, and closes one only with evidence', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const mine = (await http().get('/tasks/mine').set('Cookie', qs).expect(200)).body as { lines: Line[]; canSwitch: boolean };
    expect(mine.canSwitch).toBe(false);
    expect(Object.fromEntries(mine.lines.map((l) => [l.code, l.status]))).toEqual({ 'G01-01': 'todo', 'G01-02': 'later', 'G07-01': 'todo' });
    await http().get('/tasks/mine?seat=HOME-PMO-01').set('Cookie', qs).expect(403);

    const g = mine.lines.find((l) => l.code === 'G01-01')!;
    await http().post(`/tasks/${g.id}/done`).set('Cookie', qs).send({}).expect(400);
    await http().post('/files').set('Cookie', qs).field('ownerType', 'task').field('ownerId', g.id).attach('file', Buffer.from('pdf'), 'ho-so-moi-thau.pdf').expect(201);
    await http().post(`/tasks/${g.id}/done`).set('Cookie', qs).send({}).expect(200);
    await http().post(`/tasks/${g.id}/done`).set('Cookie', qs).send({ note: 'x' }).expect(400);

    const da = (await ctx.prisma.scheduleTask.findFirstOrThrow({ where: { code: 'DA-01' } })).id;
    await http().post(`/tasks/${da}/done`).set('Cookie', qs).send({ note: 'x' }).expect(403);
    const after = (await http().get('/tasks/mine').set('Cookie', qs).expect(200)).body.lines as Line[];
    expect(after.find((l) => l.code === 'G01-01')).toMatchObject({ status: 'done', progress: 100 });
  });

  it('moves a deadline only once the seat that gave the work approves it (NV-08)', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const line = await ctx.prisma.scheduleTask.findFirstOrThrow({ where: { code: 'G01-02' } });
    const end = line.endsOn!.toISOString().slice(0, 10);
    const later = new Date(Date.parse(end) + 21 * 86_400_000).toISOString().slice(0, 10);
    await http().post(`/tasks/${line.id}/extend`).set('Cookie', qs).send({ endsOn: end, reason: 'Chờ hồ sơ' }).expect(400);
    const sent = (await http().post(`/tasks/${line.id}/extend`).set('Cookie', qs).send({ endsOn: later, reason: 'Chờ thiết kế bổ sung' }).expect(200)).body;
    expect(sent.applied).toBe(false);
    await http().post(`/tasks/${line.id}/extend`).set('Cookie', qs).send({ endsOn: later, reason: 'Lần nữa' }).expect(409);
    const mine = (await http().get('/tasks/mine').set('Cookie', qs).expect(200)).body.lines as (Line & { extension: { endsOn: string } | null })[];
    expect(mine.find((l) => l.code === 'G01-02')!.extension).toMatchObject({ endsOn: later });
    expect((await ctx.prisma.scheduleTask.findUniqueOrThrow({ where: { id: line.id } })).endsOn!.toISOString().slice(0, 10)).toBe(end);

    await http().post(`/approvals/${sent.requestId}/approve`).set('Cookie', head).send({}).expect(200);
    const moved = (await ctx.prisma.scheduleTask.findUniqueOrThrow({ where: { id: line.id } })).endsOn!.toISOString().slice(0, 10);
    expect(moved > end && moved <= later).toBe(true);

    // The head of PMO sees every seat's work and moves a deadline at once.
    const other = await ctx.prisma.scheduleTask.findFirstOrThrow({ where: { code: 'G07-01' } });
    const otherEnd = other.endsOn!.toISOString().slice(0, 10);
    expect((await http().post(`/tasks/${other.id}/extend`).set('Cookie', head).send({ endsOn: new Date(Date.parse(otherEnd) + 30 * 86_400_000).toISOString().slice(0, 10), reason: 'Đổi thứ tự' }).expect(200)).body.applied).toBe(true);
    expect((await ctx.prisma.scheduleTask.findUniqueOrThrow({ where: { id: other.id } })).endsOn!.toISOString().slice(0, 10) > otherEnd).toBe(true);
  });

  it('closes a lot line from the lot’s papers and shows the next paper missing (spec 16.1)', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const line = await ctx.prisma.scheduleTask.findFirstOrThrow({ where: { code: 'G01-01' } });
    await ctx.prisma.scheduleTask.update({ where: { id: line.id }, data: { name: 'Lập hồ sơ mời thầu, lựa chọn nhà thầu' } });
    const need = async () => ((await http().get('/tasks/mine').set('Cookie', qs).expect(200)).body.lines as (Line & { paper: object })[]).find((l) => l.code === 'G01-01')!;
    expect((await need()).paper).toEqual({ label: 'Quyết định phê duyệt kế hoạch lựa chọn nhà thầu', auto: true, recurring: false, done: 0, total: 4, href: '/ho-so-goi-thau/G01' });
    await http().post(`/tasks/${line.id}/done`).set('Cookie', qs).send({}).expect(409);

    const papers = ctx.app.get(PapersService);
    await ctx.prisma.lotStep.createMany({ data: ['1.1', '1.2'].map((code, i) => ({ projectCode: '08', lotCode: 'G01', code, closedOn: new Date(`2026-0${i + 1}-15`) })) });
    expect(await papers.sync('08')).toBe(1);
    expect(await need()).toMatchObject({ progress: 50, paper: { label: 'Biên bản mở thầu, báo cáo đánh giá hồ sơ dự thầu', done: 2 } });
    await ctx.prisma.lotStep.createMany({ data: ['1.3', '1.4'].map((code) => ({ projectCode: '08', lotCode: 'G01', code, closedOn: new Date('2026-03-20') })) });
    await papers.sync('08');
    const closed = await ctx.prisma.scheduleTask.findUniqueOrThrow({ where: { id: line.id } });
    expect([closed.progress, closed.actualStart?.toISOString().slice(0, 10), closed.actualFinish?.toISOString().slice(0, 10)]).toEqual([100, '2026-01-15', '2026-03-20']);
    expect(await papers.sync('08')).toBe(0);
  });

  it('sends a blocker to the head of PMO, who can open any seat', async () => {
    const { cookie: head, user: boss } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const own = (await http().get('/tasks/mine').set('Cookie', head).expect(200)).body.lines as Line[];
    expect(own.map((l) => [l.code, l.status])).toEqual([['DA-01', 'overdue']]);
    const theirs = (await http().get('/tasks/mine?seat=HOME-PMO-04').set('Cookie', head).expect(200)).body.lines as Line[];
    expect(theirs).toHaveLength(3);

    const g = theirs.find((l) => l.code === 'G01-02')!;
    await http().post(`/tasks/${g.id}/state`).set('Cookie', qs).send({ state: 'STUCK' }).expect(400);
    await http().post(`/tasks/${g.id}/state`).set('Cookie', qs).send({ state: 'STUCK', note: 'Chưa có bản vẽ' }).expect(200);
    expect(await ctx.prisma.notification.findMany({ where: { userId: boss.id } })).toEqual([expect.objectContaining({ title: 'Vướng mắc: G01-02 Việc G01-02', body: 'Chưa có bản vẽ' })]);
    await http().post(`/tasks/${g.id}/state`).set('Cookie', qs).send({ state: 'DOING' }).expect(200);
    const line = await ctx.prisma.scheduleTask.findUniqueOrThrow({ where: { id: g.id } });
    expect(line).toMatchObject({ state: 'DOING', stateNote: null });
    expect(line.actualStart?.toISOString().slice(0, 10)).toBe(today);
  });

  it('puts lots, milestones, workload and missing data on the board', async () => {
    const { cookie } = await signInAs('giamdoc', ['HOME-BOD-01']);
    const b = (await http().get('/schedule/08/board').set('Cookie', cookie).expect(200)).body;
    expect(b.project).toMatchObject({ t1On: t1, months: 50, monthNow: 3 });
    expect(b.lots).toHaveLength(9);
    expect(b.milestones).toHaveLength(17);
    expect(b.counts).toMatchObject({ tasks: 4, done: 0, overdue: 1, early: 1, earlyOpen: 1, milestonesDone: 0 });
    expect(b.trend).toHaveLength(6);
    expect(b.trend.at(-1).month).toBe(today.slice(0, 7));
    expect(b.trend.reduce((n: number, m: { done: number }) => n + m.done, 0)).toBe(0);
    expect(b.workload).toEqual([{ seat: 'HOME-PMO-04', title: expect.any(String), open: 2 }, { seat: 'HOME-PMO-01', title: expect.any(String), open: 1 }]);
    expect(b.missing.map((m: { table: string }) => m.table)).toEqual(['Hợp đồng gói thầu', 'Ngân sách theo gói']);
  });
});
