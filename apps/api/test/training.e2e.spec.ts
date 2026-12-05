import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('training plan, contracts and reviews (QT-NS-04)', () => {
  it('plans the year from goals and certificates, ties big courses to an approved contract, and reviews each course', async () => {
    const today = vnDay(new Date());
    const year = Number(today.slice(0, 4));
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: ksCookie, user: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const approve = async (rule: string) => {
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: rule, status: 'PENDING' } });
      await http().post(`/approvals/${r.id}/approve`).set('Cookie', gd).send({}).expect(200);
    };

    // Step 1: lines suggested from a course goal and a required certificate lapsing this year, plus one typed in.
    await ctx.prisma.idpGoal.create({ data: { userId: ks.id, title: 'Thí nghiệm, kiểm định: lên mức 3', method: 'COURSE', dueOn: new Date(`${year}-09-30`) } });
    await ctx.prisma.certificate.create({ data: { userId: ks.id, name: 'Chứng chỉ giám sát hạng II', required: true, expiresOn: new Date(`${year}-12-31`) } });
    await http().get(`/training/plans/${year}`).set('Cookie', ksCookie).expect(403);
    expect((await http().post(`/training/plans/${year}/suggest`).set('Cookie', hr).expect(200)).body).toEqual({ added: 2 });
    expect((await http().post(`/training/plans/${year}/suggest`).set('Cookie', hr).expect(200)).body).toEqual({ added: 0 });
    const erp = (await http().post(`/training/plans/${year}/items`).set('Cookie', hr).send({ title: 'ERP và trợ lý AI', kind: 'INTERNAL', quarter: 1, userIds: [], hours: 8, cost: 0 }).expect(201)).body;
    const plan = (await http().get(`/training/plans/${year}`).set('Cookie', hr).expect(200)).body;
    expect(plan).toMatchObject({ state: 'DRAFT' });
    expect(plan.items.find((i: { id: string }) => i.id === erp.id)).toMatchObject({ who: 'Toàn Khối' });
    await http().post(`/training/plans/${year}/submit`).set('Cookie', hr).expect(200);
    await http().put(`/training/items/${erp.id}`).set('Cookie', hr).send({ title: 'ERP', kind: 'INTERNAL', quarter: 1, userIds: [], hours: 8, cost: 0 }).expect(409);
    await approve('TRAINING_PLAN');
    expect((await http().get(`/training/plans/${year}`).set('Cookie', hr).expect(200)).body.state).toBe('APPROVED');

    // Step 3: 12 million needs a training contract approved by BOD-01.
    const big = (await http().post(`/staff/${ks.id}/trainings`).set('Cookie', hr).send({ course: 'Định giá xây dựng', fromDay: addDays(today, -100), toDay: addDays(today, -95), hours: 40, cost: 12_000_000, committedUntil: addDays(today, 700), planItemId: erp.id }).expect(201)).body;
    const contract = () => http().get(`/staff/${ks.id}`).set('Cookie', hr).expect(200).then((r) => r.body.trainings.find((t: { id: string }) => t.id === big.id).contract);
    expect(await contract()).toBe('PENDING');
    await approve('TRAINING_CONTRACT');
    expect(await contract()).toBe('APPROVED');

    // Step 4: the head reviews three months on; the reminder goes to the head's seat.
    expect((await ctx.app.get(DeadlineReminders).deadlines(today)).find((d) => d.key === `training-eval:${big.id}`)).toMatchObject({ seat: 'HOME-PMO-01' });
    expect((await http().get('/training/evaluations').set('Cookie', pm).expect(200)).body.rows.map((e: { id: string }) => e.id)).toEqual([big.id]);
    await http().put(`/training/evaluations/${big.id}`).set('Cookie', ksCookie).send({ evaluation: 'Tự đánh giá' }).expect(403);
    await http().put(`/training/evaluations/${big.id}`).set('Cookie', pm).send({ evaluation: 'Đạt bài kiểm tra 8/10; đã tự lập dự toán gói G09' }).expect(200);
    expect((await http().get('/training/evaluations').set('Cookie', pm).expect(200)).body.rows).toEqual([]);

    // Step 5: the quarter's report.
    const quarter = Math.floor((Number(addDays(today, -100).slice(5, 7)) - 1) / 3) + 1;
    const startYear = Number(addDays(today, -100).slice(0, 4));
    const report = (await http().get(`/training/report?year=${startYear}&quarter=${quarter}`).set('Cookie', hr).expect(200)).body;
    expect(report.rows.find((r: { userId: string }) => r.userId === ks.id)).toMatchObject({ courses: 1, hours: 40, cost: 12_000_000 });
    expect(report.totals).toMatchObject({ courses: 1, certificates: 100 });
  });
});
