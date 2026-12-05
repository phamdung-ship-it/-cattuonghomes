import { seedCompetencies } from '../scripts/seed';
import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

interface Row { competencyId: string; group: string; required: number }

describe('competency framework and the yearly review (Phụ lục A)', () => {
  it('runs self, head, calibration and BOD-01 approval, and turns gaps into development goals', async () => {
    await seedCompetencies(ctx.prisma);
    const today = vnDay(new Date());
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-01']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: ksCookie, user: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);

    const fw = (await http().get('/competency/framework').set('Cookie', ksCookie).expect(200)).body;
    expect(fw.canEdit).toBe(false);
    expect(fw.shared).toHaveLength(9);
    const seat = fw.positions.find((p: { code: string }) => p.code === 'HOME-PMO-05');
    expect(seat.specialist).toHaveLength(4);
    expect(seat.jd.purpose).not.toBe('');
    await http().put('/competency/framework/HOME-PMO-05/jd').set('Cookie', ksCookie).send({ ...seat.jd }).expect(403);

    expect((await http().post('/competency/rounds').set('Cookie', hr).send({ year: 2027, selfDue: addDays(today, 5), managerDue: addDays(today, 10) }).expect(201)).body).toMatchObject({ reviews: 4 });
    const mine = (await http().get('/competency/reviews').set('Cookie', ksCookie).expect(200)).body.mine;
    const id = mine[0].id as string;
    const form = (await http().get(`/competency/reviews/${id}`).set('Cookie', ksCookie).expect(200)).body;
    expect(form.can).toMatchObject({ self: true, manager: false });
    const rows = form.rows as Row[];
    expect(rows).toHaveLength(13);
    const pro = rows.find((r) => r.group === 'PRO')!;
    // One specialist competency a level short of what the seat needs.
    const levels = rows.map((r) => ({ competencyId: r.competencyId, level: r.competencyId === pro.competencyId ? r.required - 1 : r.required, evidence: 'Nhật ký công trường' }));

    await http().put(`/competency/reviews/${id}/manager`).set('Cookie', pm).send({ rows: levels, submit: true }).expect(409);
    await http().put(`/competency/reviews/${id}/self`).set('Cookie', ksCookie).send({ rows: levels.slice(1), submit: true }).expect(400);
    await http().put(`/competency/reviews/${id}/self`).set('Cookie', ksCookie).send({ rows: levels, submit: true }).expect(200);
    expect((await ctx.app.get(DeadlineReminders).deadlines(today)).find((d) => d.key === `competency:${id}:manager`)).toMatchObject({ seat: 'HOME-PMO-01' });

    expect((await http().get('/competency/reviews').set('Cookie', pm).expect(200)).body.team.map((r: { id: string }) => r.id)).toEqual([id]);
    await http().put(`/competency/reviews/${id}/manager`).set('Cookie', gd).send({ rows: levels }).expect(403);
    await http().put(`/competency/reviews/${id}/manager`).set('Cookie', pm).send({ rows: levels, note: 'Cần học thêm về thí nghiệm', submit: true }).expect(200);
    const done = (await http().get(`/competency/reviews/${id}`).set('Cookie', hr).expect(200)).body;
    expect(done.score).toBeLessThan(100);
    expect(done.can).toMatchObject({ calibrate: true });

    // The other reviews are finished outside this test; one is still open, so the round cannot go yet.
    const others = await ctx.prisma.competencyReview.findMany({ where: { year: 2027, NOT: { id } } });
    await ctx.prisma.competencyReview.updateMany({ where: { id: { in: others.slice(1).map((r) => r.id) } }, data: { state: 'DONE' } });
    await http().post('/competency/rounds/2027/submit').set('Cookie', hr).expect(409);
    await ctx.prisma.competencyReview.update({ where: { id: others[0]!.id }, data: { state: 'DONE' } });

    await http().post('/competency/rounds/2027/submit').set('Cookie', hr).expect(200);
    await http().put(`/competency/reviews/${id}/calibrate`).set('Cookie', hr).send({ rows: levels }).expect(409);
    const request = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'COMPETENCY' } });
    await http().post(`/approvals/${request.id}/approve`).set('Cookie', gd).send({}).expect(200);

    expect((await ctx.prisma.competencyRound.findUniqueOrThrow({ where: { year: 2027 } })).state).toBe('APPROVED');
    const goals = (await http().get('/competency/idp/me').set('Cookie', ksCookie).expect(200)).body.goals;
    expect(goals).toHaveLength(1);
    expect(goals[0].title).toContain(`lên mức ${pro.required}`);
    await http().put(`/competency/idp/goal/${goals[0].id}`).set('Cookie', ksCookie).send({ title: 'Đổi tên', competencyId: goals[0].competencyId, method: goals[0].method, dueOn: goals[0].dueOn, evidence: 'Chứng chỉ LAS', doneOn: today }).expect(200);
    expect(await ctx.prisma.idpGoal.findUniqueOrThrow({ where: { id: goals[0].id } })).toMatchObject({ evidence: 'Chứng chỉ LAS', title: goals[0].title });
    await http().get(`/competency/idp/${ks.id}`).set('Cookie', pm).expect(403);
  });
});
