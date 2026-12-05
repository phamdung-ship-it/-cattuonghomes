import { seedCompetencies } from '../scripts/seed';
import { DocumentReader } from '../src/intake/reader';
import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('hiring and onboarding (QT-NS-01)', () => {
  it('takes a head’s request through approval, screening, interview, offer, the first day and the probation review', async () => {
    await seedCompetencies(ctx.prisma);
    await ctx.prisma.salaryScale.create({ data: { grade: 'N4', step: 2, amount: 10_500_000 } });
    const today = vnDay(new Date());
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: tp } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await signInAs('it', ['HOME-ADM-04']);
    const approve = async (rule: string, ...cookies: string[]) => {
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: rule, status: 'PENDING' } });
      for (const c of cookies) await http().post(`/approvals/${r.id}/approve`).set('Cookie', c).send({}).expect(200);
    };

    // Step 1: only the head of the seat (or HR) asks; ADM-01 checks, BOD-01 approves.
    const ask = { positionCode: 'HOME-PMO-06', headcount: 1, reason: 'Mở công trường G09, thiếu giám sát', budget: 10_500_000, neededBy: addDays(today, 40) };
    await http().post('/hiring').set('Cookie', ks).send(ask).expect(403);
    const { id, code } = (await http().post('/hiring').set('Cookie', pm).send(ask).expect(201)).body;
    expect(code).toMatch(/^YCTD-\d{4}-001$/);
    await http().post(`/hiring/${id}/candidates`).set('Cookie', hr).send({ fullName: 'Phạm Văn Bình' }).expect(409);
    await approve('HIRING', tp, gd);
    expect((await http().get('/hiring').set('Cookie', pm).expect(200)).body.rows[0]).toMatchObject({ state: 'APPROVED' });

    // Step 2: the CV attached, read by the AI against the seat's competencies.
    const cid = (await http().post(`/hiring/${id}/candidates`).set('Cookie', hr).send({ fullName: 'Phạm Văn Bình', email: 'binh.pham@example.com', source: 'TopCV' }).expect(201)).body.id;
    await http().post(`/hiring/candidates/${cid}/screen`).set('Cookie', hr).expect(409);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    await http().post(`/hiring/candidates/${cid}/screen`).set('Cookie', hr).expect(400);
    await http().post('/files').set('Cookie', hr).field('ownerType', 'candidate').field('ownerId', cid).attach('file', Buffer.from('Kỹ sư xây dựng, 6 năm giám sát hiện trường'), 'cv.txt').expect(201);
    const detail = (await http().get(`/hiring/candidates/${cid}`).set('Cookie', hr).expect(200)).body;
    const comps = detail.competencies as { id: string; group: string; required: number }[];
    vi.spyOn(reader, 'screen').mockImplementation(async (input) => ({ summary: 'Phù hợp', fit: 0.8, levels: input.competencies.map((c) => ({ competencyId: c.id, level: c.required, reason: 'CV' })) }));
    expect((await http().post(`/hiring/candidates/${cid}/screen`).set('Cookie', hr).expect(200)).body.fit).toBe(0.8);
    expect((await ctx.prisma.candidate.findUniqueOrThrow({ where: { id: cid } })).stage).toBe('SHORTLIST');

    // Step 3: a specialist competency short fails the bar; met, it passes.
    const levels = (short: boolean) => comps.map((c, i) => ({ competencyId: c.id, level: short && i === 0 ? c.required - 1 : c.required }));
    expect(comps[0]!.group).toBe('PRO');
    expect((await http().put(`/hiring/candidates/${cid}/interview`).set('Cookie', hr).send({ on: today, panel: 'Trưởng phòng QLDA, Trưởng phòng HCTH', levels: levels(true) }).expect(200)).body.passed).toBe(false);
    await http().post(`/hiring/candidates/${cid}/offer`).set('Cookie', hr).send({ grade: 'N4', step: 2, startOn: addDays(today, 3), backgroundChecked: true, conflictChecked: true }).expect(409);
    expect((await http().put(`/hiring/candidates/${cid}/interview`).set('Cookie', hr).send({ on: today, panel: 'Hội đồng', levels: levels(false) }).expect(200)).body.passed).toBe(true);

    // Step 4: checks done, BOD-01 approves the offer.
    await http().post(`/hiring/candidates/${cid}/offer`).set('Cookie', hr).send({ grade: 'N4', step: 2, startOn: addDays(today, 3), backgroundChecked: false, conflictChecked: true }).expect(400);
    await http().post(`/hiring/candidates/${cid}/offer`).set('Cookie', hr).send({ grade: 'N4', step: 2, startOn: today, backgroundChecked: true, conflictChecked: true }).expect(200);
    await http().post(`/hiring/candidates/${cid}/hire`).set('Cookie', hr).expect(409);
    await approve('OFFER', gd);

    // Step 5: account, seat, staff file, probation contract and grade; the request closes when filled.
    const hired = (await http().post(`/hiring/candidates/${cid}/hire`).set('Cookie', hr).expect(200)).body;
    expect(hired).toMatchObject({ username: 'binh.pham' });
    expect(hired.employeeCode).toMatch(/^NV\d{4}$/);
    expect(await ctx.prisma.employeeRecord.findUniqueOrThrow({ where: { userId: hired.userId } })).toMatchObject({ probationUntil: new Date(addDays(today, 59)) });
    expect(await ctx.prisma.labourContract.findFirstOrThrow({ where: { userId: hired.userId } })).toMatchObject({ kind: 'PROBATION' });
    expect(await ctx.prisma.positionHolder.findFirstOrThrow({ where: { userId: hired.userId } })).toMatchObject({ positionCode: 'HOME-PMO-06' });
    expect((await ctx.prisma.hiringRequest.findUniqueOrThrow({ where: { id } })).state).toBe('CLOSED');
    expect(await ctx.prisma.notification.count({ where: { title: { contains: 'nhận việc' } } })).toBeGreaterThan(0);

    // Onboarding and step 6: the head of PMO-06 (PMO-01) reviews; BOD-01 approves; the grade follows.
    await http().put(`/hiring/onboarding/${hired.userId}`).set('Cookie', pm).send({ rules: true, erp: true, ai: true, safety: true, account: true, device: false }).expect(200);
    const probation = (await http().get('/hiring').set('Cookie', pm).expect(200)).body.probation;
    expect(probation.find((p: { userId: string }) => p.userId === hired.userId)).toMatchObject({ canReview: true, onboarding: { device: false, rules: true } });
    await http().post(`/hiring/probation/${hired.userId}`).set('Cookie', ks).send({ result: 'PASS', note: 'Hoàn thành tốt', grade: 'N4', step: 2 }).expect(403);
    await http().post(`/hiring/probation/${hired.userId}`).set('Cookie', pm).send({ result: 'PASS', note: 'Hoàn thành tốt việc giám sát', grade: 'N4', step: 3 }).expect(201);
    await http().post(`/hiring/probation/${hired.userId}`).set('Cookie', pm).send({ result: 'PASS', note: 'Gửi lại lần nữa', grade: 'N4', step: 3 }).expect(409);
    await approve('PROBATION', gd);
    expect(await ctx.prisma.gradeChange.findFirstOrThrow({ where: { userId: hired.userId, step: 3 } })).toMatchObject({ effectiveOn: new Date(addDays(today, 60)) });

    const due = await ctx.app.get(DeadlineReminders).deadlines(addDays(today, 60));
    expect(due.some((d) => d.key === `hiring:${id}`)).toBe(false);
  });
});
