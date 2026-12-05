import { DeadlineReminders } from '../src/notifications/deadlines';
import { confirmBy, datesOf } from '../src/ops/meetings.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('Khối meetings, conclusions and decisions (OP-07)', () => {
  it('works out the dates of a standing meeting and when its minutes are due', () => {
    expect(datesOf({ cadence: 'WEEKLY', weekday: 1 }, '2026-12')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    expect(datesOf({ cadence: 'MONTHLY', weekday: 2 }, '2026-12')).toEqual(['2026-12-01']);
    expect(datesOf({ cadence: 'QUARTERLY', weekday: 3 }, '2026-12')).toEqual([]);
    expect(datesOf({ cadence: 'QUARTERLY', weekday: 3 }, '2027-01')).toEqual(['2027-01-06']);
    // 08:30 + 45 minutes + 2 hours, Vietnam time.
    expect(confirmBy({ heldOn: new Date('2026-12-07'), startsAt: '08:30', durationMin: 45, createdAt: new Date() }).toISOString()).toBe('2026-12-07T04:15:00.000Z');
  });

  it('makes each conclusion a task when the minutes are saved, routes an unowned one to the unit head, and keeps decisions in the register', async () => {
    const { cookie: sec } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: bossCookie, user: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: qsCookie, user: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { user: pm } = await signInAs('pm', ['HOME-PMO-01']);

    const series = (await http().post('/ops-meetings/series').set('Cookie', sec).send({ kind: 'EXECUTIVE', title: 'Họp điều hành tuần', cadence: 'WEEKLY', weekday: 1, startsAt: '08:30', durationMin: 45, chairSeat: 'HOME-BOD-01' }).expect(201)).body;
    await http().post('/ops-meetings/series').set('Cookie', qsCookie).send({ kind: 'OTHER', title: 'x', cadence: 'WEEKLY', weekday: 1, startsAt: '08:30', durationMin: 45 }).expect(403);
    let cal = (await http().get('/ops-meetings?month=2026-12').set('Cookie', sec).expect(200)).body;
    expect(cal.planned.map((p: { date: string }) => p.date)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    const draft = (await http().get(`/ops-meetings/draft?series=${series.id}`).set('Cookie', sec).expect(200)).body;
    expect(draft).toMatchObject({ kind: 'EXECUTIVE', chairId: boss.id, startsAt: '08:30' });

    const minutes = {
      kind: 'EXECUTIVE', seriesId: series.id, heldOn: '2026-12-07', startsAt: '08:30', durationMin: 45, chairId: boss.id, title: 'Họp điều hành tuần', notes: 'Tiến độ đúng kế hoạch.\n  Pháp lý chậm 2 bước.',
      actions: [
        { content: 'Gửi dự toán gói 3', ownerId: qs.id, dueOn: '2026-12-10' },
        { content: 'Rà soát tiến độ pháp lý', unit: 'PMO', dueOn: '2026-12-12' },
        { content: 'Duyệt chủ trương mở bán đợt 2', decision: true },
      ],
    };
    await http().post('/ops-meetings').set('Cookie', sec).send({ ...minutes, actions: [{ content: 'Không người', dueOn: '2026-12-10' }] }).expect(400);
    const { id } = (await http().post('/ops-meetings').set('Cookie', sec).send(minutes).expect(201)).body;
    const told = (user: string, text: string) => ctx.prisma.notification.count({ where: { userId: user, title: { contains: text } } });
    expect(await told(qs.id, 'Gửi dự toán gói 3')).toBe(1);
    expect(await told(pm.id, 'Rà soát tiến độ pháp lý')).toBe(1);
    expect(await told(boss.id, 'chờ xác nhận')).toBe(1);
    cal = (await http().get('/ops-meetings?month=2026-12').set('Cookie', sec).expect(200)).body;
    expect(cal.planned).toHaveLength(3);

    let m = (await http().get(`/ops-meetings/${id}`).set('Cookie', sec).expect(200)).body;
    const [task, unitTask, decision] = m.actions;
    expect(unitTask).toMatchObject({ ownerId: pm.id, unit: 'PMO' });
    expect(m.notes).toBe('Tiến độ đúng kế hoạch.\nPháp lý chậm 2 bước.');
    // Live before the chair confirms: the owner reports it done straight away.
    await http().post(`/meetings/actions/${task.id}/done`).set('Cookie', qsCookie).send({ note: 'Đã gửi' }).expect(200);
    await http().post(`/meetings/actions/${decision.id}/done`).set('Cookie', sec).expect(404);

    const keep = (a: { id: string; content: string; decision: boolean; ownerId: string | null; unit: string | null; dueOn: string | null }) => ({ id: a.id, content: a.content, decision: a.decision, ownerId: a.unit ? null : a.ownerId, unit: a.unit, dueOn: a.dueOn });
    await http().patch(`/ops-meetings/${id}`).set('Cookie', sec).send({ ...minutes, actions: [keep(unitTask), keep(decision)] }).expect(409);
    await http().patch(`/ops-meetings/${id}`).set('Cookie', sec).send({ ...minutes, actions: [keep(task), { ...keep(unitTask), dueOn: '2026-12-15' }, keep(decision)] }).expect(200);
    expect(await told(pm.id, 'Rà soát tiến độ pháp lý')).toBe(2);
    expect(await told(qs.id, 'Gửi dự toán gói 3')).toBe(1);
    m = (await http().get(`/ops-meetings/${id}`).set('Cookie', sec).expect(200)).body;
    expect(m.actions[0].doneAt).not.toBeNull();

    await http().post(`/ops-meetings/${id}/confirm`).set('Cookie', sec).expect(403);
    await http().post(`/ops-meetings/${id}/confirm`).set('Cookie', bossCookie).expect(200);
    await http().patch(`/ops-meetings/${id}`).set('Cookie', sec).send(minutes).expect(409);

    const reg = (await http().get('/ops-meetings/register').set('Cookie', qsCookie).expect(200)).body;
    expect(reg.tasks.map((t: { content: string }) => t.content)).toEqual(['Rà soát tiến độ pháp lý', 'Gửi dự toán gói 3']);
    expect(reg.decisions.map((d: { content: string }) => d.content)).toEqual(['Duyệt chủ trương mở bán đợt 2']);

    const due = await ctx.app.get(DeadlineReminders).deadlines('2026-12-15');
    expect(due.find((d) => d.key.startsWith(`meeting-action:${unitTask.id}`))).toMatchObject({ users: [pm.id], superior: 'HOME-ADM-01', escalate: 'HOME-BOD-01' });
    expect(due.some((d) => d.key.startsWith(`meeting-action:${task.id}`))).toBe(false);
  });
});
