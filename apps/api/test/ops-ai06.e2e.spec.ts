import { DocumentReader } from '../src/intake/reader';
import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays, weekOf } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('Executive assistant (AI-06 on OP-03 and OP-07)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('drafts minutes from rough notes into the form without saving, owners taken from the seats', async () => {
    const { cookie: sec } = await signInAs('hc', ['HOME-ADM-03']);
    const { user: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(false);
    await http().post('/ops-meetings/ai-draft').set('Cookie', sec).send({ text: 'x' }).expect(409);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    await http().post('/ops-meetings/ai-draft').set('Cookie', qs).send({ text: 'x' }).expect(403);
    await http().post('/ops-meetings/ai-draft').set('Cookie', sec).send({}).expect(400);

    const minutes = vi.spyOn(reader, 'minutes').mockResolvedValue({
      summary: 'Rà soát tiến độ G09.', decisions: ['Duyệt phương án cấp điện tạm'],
      conclusions: [{ content: 'Nộp hồ sơ PCCC', ownerSeat: 'HOME-PMO-01', dueOn: '2026-12-04' }, { content: 'Chốt giá thép', ownerSeat: '', dueOn: '' }],
    });
    const draft = (await http().post('/ops-meetings/ai-draft').set('Cookie', sec)
      .field('text', 'anh Tuấn nộp PCCC trước thứ Sáu').field('title', 'Họp điều hành tuần').field('heldOn', '2026-11-30')
      .attach('file', Buffer.from('Ghi âm: chốt giá thép'), 'ghi-am.txt').expect(200)).body;
    expect(minutes.mock.calls[0]![0]).toMatchObject({ heldOn: '2026-11-30', parts: [{ kind: 'text', text: 'anh Tuấn nộp PCCC trước thứ Sáu' }, { kind: 'text', text: 'Ghi âm: chốt giá thép' }] });
    expect(minutes.mock.calls[0]![0].seats.some((s) => s.code === 'HOME-PMO-01')).toBe(true);
    expect(draft).toEqual({
      notes: 'Rà soát tiến độ G09.',
      actions: [
        { content: 'Duyệt phương án cấp điện tạm', decision: true, ownerId: null, owner: '', unit: null, dueOn: null },
        { content: 'Nộp hồ sơ PCCC', decision: false, ownerId: pm.id, owner: 'pm', unit: null, dueOn: '2026-12-04' },
        { content: 'Chốt giá thép', decision: false, ownerId: null, owner: '', unit: null, dueOn: null },
      ],
    });
    expect(await ctx.prisma.meeting.count()).toBe(0);

    // The weekly executive meeting's agenda points at that week's BC-W-01.
    const exec = (await http().get('/ops-meetings/draft?kind=EXECUTIVE&date=2026-12-02').set('Cookie', sec).expect(200)).body;
    expect(exec).toMatchObject({ aiReady: true, agenda: 'Báo cáo điều hành tuần: /bao-cao-dieu-hanh?week=2026-11-30' });
  });

  it('drafts BC-Q-01 parts 2 and 4 for ADM-01, who saves them on the quarter', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-01']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: tp } = await signInAs('tp', ['HOME-PMO-01']);
    const kpi = (await http().post('/ops/kpis').set('Cookie', hc).send({ year: 2026, level: 'DEPARTMENT', departmentCode: 'PMO', perspective: 'PROCESS', name: 'Hồ sơ pháp lý đúng hạn', unit: '%', target: '90', weight: '100' }).expect(201)).body;
    await http().post('/ops/cycles').set('Cookie', hc).send({ year: 2026, quarter: 3 }).expect(201);
    await http().put(`/ops/cycles/2026-Q3/readings/${kpi.id}`).set('Cookie', tp).send({ actual: '60', evidence: 'Sở chậm trả kết quả PCCC' }).expect(200);

    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const brief = vi.spyOn(reader, 'brief').mockResolvedValue({ causes: '- Hồ sơ pháp lý đạt 60/90 %: Sở chậm trả PCCC.', lessons: '- Nộp sớm 2 tuần.' });
    await http().post('/ops/cycles/2026-Q3/summary/ai').set('Cookie', qs).expect(403);
    const a = (await http().post('/ops/cycles/2026-Q3/summary/ai').set('Cookie', hc).expect(200)).body;
    expect(a).toEqual({ causes: '- Hồ sơ pháp lý đạt 60/90 %: Sở chậm trả PCCC.', lessons: '- Nộp sớm 2 tuần.' });
    expect(brief.mock.calls[0]![0].facts).toContain('Hồ sơ pháp lý đúng hạn | ≥ 90 % | 60 | 66.67 | Sở chậm trả kết quả PCCC');
    expect(await ctx.prisma.kpiCycle.findUniqueOrThrow({ where: { code: '2026-Q3' } })).toMatchObject({ causes: '' });

    await http().put('/ops/cycles/2026-Q3/summary').set('Cookie', qs).send({ causes: 'x', lessons: 'y' }).expect(403);
    await http().put('/ops/cycles/2026-Q3/summary').set('Cookie', hc).send({ causes: a.causes, lessons: 'Nộp hồ sơ PCCC sớm 2 tuần.' }).expect(200);
    const view = (await http().get('/ops/cycles/2026-Q3').set('Cookie', qs).expect(200)).body;
    expect(view.cycle).toMatchObject({ causes: a.causes, lessons: 'Nộp hồ sơ PCCC sớm 2 tuần.' });
    expect(view.aiReady).toBe(true);
  });

  it('drafts BC-W-01 on Monday 08:00, lets ADM-03 write parts 3–4 with AI, and freezes it when sent to BOD-01', async () => {
    const { cookie: sec, user: secUser } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: gd, user: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);
    const today = vnDay(new Date());
    const week = weekOf(today);
    await http().post('/ops-meetings').set('Cookie', sec).send({ kind: 'EXECUTIVE', heldOn: addDays(week, -7), title: 'Họp điều hành tuần', actions: [{ content: 'Gửi hồ sơ PCCC', ownerId: qsUser.id, dueOn: addDays(today, -2) }, { content: 'Dừng mở bán G08', decision: true }] }).expect(201);

    const runner = ctx.app.get(DeadlineReminders);
    await runner.run(new Date(`${week}T00:30:00Z`));
    expect(await ctx.prisma.execReport.count()).toBe(0);
    await runner.run(new Date(`${week}T01:30:00Z`));
    await runner.run(new Date(`${week}T02:30:00Z`));
    expect(await ctx.prisma.execReport.count()).toBe(1);
    expect(await ctx.prisma.notification.count({ where: { userId: secUser.id, title: { contains: 'Báo cáo điều hành tuần' } } })).toBe(1);

    await http().get(`/ops/exec-reports/${week}`).set('Cookie', qs).expect(403);
    const r = (await http().get(`/ops/exec-reports/${today}`).set('Cookie', gd).expect(200)).body;
    expect(r).toMatchObject({ week, canWrite: false, sentAt: null });
    expect(r.figures.tiles.map((t: { key: string }) => t.key)).toEqual(['project', 'sales', 'cash', 'staff', 'legal', 'risk']);
    expect(r.figures.tiles.find((t: { key: string }) => t.key === 'sales').light).toBeNull();
    expect(r.figures.tiles.find((t: { key: string }) => t.key === 'staff').light).toBe('red');
    expect(r.figures.numbers.find((n: { label: string }) => n.label === 'Việc quá hạn').now).toBe(1);
    expect(r.figures.late).toEqual([expect.objectContaining({ title: 'Kết luận họp: Gửi hồ sơ PCCC', who: 'qs' })]);
    expect(r.figures.lastDecisions).toEqual(expect.arrayContaining([expect.objectContaining({ content: 'Dừng mở bán G08', decision: true })]));

    await http().patch(`/ops/exec-reports/${week}`).set('Cookie', gd).send({ decisions: 'x', risks: '' }).expect(403);
    await http().post(`/ops/exec-reports/${week}/send`).set('Cookie', sec).expect(400);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const brief = vi.spyOn(reader, 'brief').mockResolvedValue({ decisions: '- Duyệt hồ sơ PCCC (PMO-04 trình).', risks: '- Không có rủi ro mới.' });
    const ai = (await http().post(`/ops/exec-reports/${week}/ai`).set('Cookie', sec).expect(200)).body;
    expect(brief.mock.calls[0]![0].facts).toContain('Kết luận họp: Gửi hồ sơ PCCC – qs');
    await http().patch(`/ops/exec-reports/${week}`).set('Cookie', sec).send(ai).expect(200);
    await http().post(`/ops/exec-reports/${week}/send`).set('Cookie', sec).expect(200);
    expect(await ctx.prisma.notification.count({ where: { userId: boss.id, link: `/bao-cao-dieu-hanh?week=${week}` } })).toBe(1);

    const sent = (await http().get(`/ops/exec-reports/${week}`).set('Cookie', sec).expect(200)).body;
    expect(sent).toMatchObject({ decisions: ai.decisions, sentBy: 'hc', canWrite: false });
    await http().patch(`/ops/exec-reports/${week}`).set('Cookie', sec).send(ai).expect(409);
    await http().post(`/ops/exec-reports/${addDays(week, 7)}/ai`).set('Cookie', sec).expect(409);
  });
});
