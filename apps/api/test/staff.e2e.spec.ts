import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { closeLeavers } from '../src/ops/staff.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('staff files (OP-01, QT-NS-01, 04, 05)', () => {
  it('keeps the file, chases contracts, certificates and probation, and applies a grade change to the pay profile', async () => {
    const today = vnDay(new Date());
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: ksCookie, user: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await signInAs('pm', ['HOME-PMO-01']);

    await http().put(`/staff/${ks.id}`).set('Cookie', ksCookie).send({ address: 'x' }).expect(403);
    await http().put(`/staff/${ks.id}`).set('Cookie', hr).send({ gender: 'Nam', birthDate: '1990-05-01', education: 'Kỹ sư xây dựng\nThạc sĩ quản lý dự án', joinedOn: '2026-01-05', probationUntil: addDays(today, 3) }).expect(200);
    await http().post(`/staff/${ks.id}/contracts`).set('Cookie', hr).send({ kind: 'FIXED', number: '12/2026/HĐLĐ', signedOn: '2026-03-01', startsOn: '2026-03-05', endsOn: addDays(today, 20), position: 'Kỹ sư giám sát' }).expect(201);
    await http().post(`/staff/${ks.id}/certificates`).set('Cookie', hr).send({ name: 'Chứng chỉ giám sát hạng II', expiresOn: addDays(today, 10), required: true }).expect(201);
    await http().post(`/staff/${ks.id}/trainings`).set('Cookie', hr).send({ course: 'Định giá xây dựng', fromDay: '2026-06-01', toDay: '2026-06-30', cost: 12_000_000 }).expect(400);
    await http().post(`/staff/${ks.id}/trainings`).set('Cookie', hr).send({ course: 'Định giá xây dựng', fromDay: '2026-06-01', toDay: '2026-06-30', cost: 12_000_000, committedUntil: '2028-06-30' }).expect(201);

    // A change to a file already kept needs its reason, and the history shows it.
    await http().put(`/staff/${ks.id}`).set('Cookie', hr).send({ gender: 'Nam', birthDate: '1990-05-01', idNumber: '001090012345', education: 'Kỹ sư xây dựng\nThạc sĩ quản lý dự án', joinedOn: '2026-01-05', probationUntil: addDays(today, 3) }).expect(400);
    await http().put(`/staff/${ks.id}`).set('Cookie', hr).send({ gender: 'Nam', birthDate: '1990-05-01', idNumber: '001090012345', education: 'Kỹ sư xây dựng\nThạc sĩ quản lý dự án', joinedOn: '2026-01-05', probationUntil: addDays(today, 3), reason: 'Bổ sung CCCD' }).expect(200);
    await http().post(`/staff/${ks.id}/contracts`).set('Cookie', hr).send({ kind: 'FIXED', signedOn: '2025-03-01', startsOn: '2025-03-05', endsOn: '2026-03-04' }).expect(201);
    await http().post(`/staff/${ks.id}/contracts`).set('Cookie', hr).send({ kind: 'FIXED', signedOn: '2028-03-01', startsOn: '2028-03-05', endsOn: '2030-03-04' }).expect(400);

    const mine = (await http().get('/staff/me').set('Cookie', ksCookie).expect(200)).body;
    expect(mine.record.idNumber).toBe('001090012345');
    expect(mine.revisions.map((r: { reason: string }) => r.reason)).toEqual(['Bổ sung CCCD', 'Lập hồ sơ']);
    expect(mine).toMatchObject({ canEdit: false, mine: true, record: { education: 'Kỹ sư xây dựng\nThạc sĩ quản lý dự án' } });
    expect(mine.certificates[0]).toMatchObject({ expiring: true });
    await http().get('/staff').set('Cookie', ksCookie).expect(403);
    const list = (await http().get('/staff').set('Cookie', hr).expect(200)).body;
    expect(list.find((p: { userId: string }) => p.userId === ks.id)).toMatchObject({ state: 'PROBATION', contractEnding: true, certificatesExpiring: 1, missing: ['số điện thoại', 'địa chỉ', 'số sổ BHXH'] });
    const { cookie: fin } = await signInAs('fin', ['HOME-FIN-01']);
    expect((await http().get(`/staff/${ks.id}`).set('Cookie', fin).expect(200)).body).toMatchObject({ record: { idNumber: '•••••••••345' }, revisions: [] });

    const due = await ctx.app.get(DeadlineReminders).deadlines(addDays(today, 10));
    const keys = due.map((d) => d.key);
    expect(keys.some((k) => k.startsWith('labour:'))).toBe(true);
    expect(due.find((d) => d.key.startsWith('certificate:'))).toMatchObject({ seat: 'HOME-ADM-03', users: [ks.id] });
    expect(due.find((d) => d.key.startsWith('probation:'))).toMatchObject({ seat: 'HOME-PMO-01' });

    // Pay side: a raise recorded by payroll moves the pay profile on its date.
    await ctx.prisma.payProfile.create({ data: { userId: ks.id, grade: 'N3', step: 3, p3Percent: 25 } });
    await http().post(`/staff/${ks.id}/grades`).set('Cookie', ksCookie).send({ grade: 'N3', step: 4, effectiveOn: today, reason: 'Nâng bậc' }).expect(403);
    await http().post(`/staff/${ks.id}/grades`).set('Cookie', hr).send({ grade: 'N3', step: 4, effectiveOn: today, decision: '05/QĐ-HOME', reason: 'Xếp loại Đạt tốt 2 năm' }).expect(201);
    expect(await ctx.prisma.payProfile.findUnique({ where: { userId: ks.id } })).toMatchObject({ step: 4 });
  });

  it('takes a leaving through the decision, the head’s handover check, the settlement and the exit interview, and closes the account that evening', async () => {
    const today = vnDay(new Date());
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: kt } = await signInAs('kt', ['HOME-FIN-01']);
    const { cookie: ksCookie, user: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { user: ks2 } = await signInAs('ks2', ['HOME-PMO-06']);
    await signInAs('it', ['HOME-ADM-04']);
    const approve = async (rule: string, ...cookies: string[]) => {
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: rule, status: 'PENDING' } });
      for (const c of cookies) await http().post(`/approvals/${r.id}/approve`).set('Cookie', c).send({}).expect(200);
    };
    await ctx.prisma.labourContract.create({ data: { userId: ks.id, kind: 'INDEFINITE', signedOn: new Date('2024-01-01'), startsOn: new Date('2024-01-01') } });
    await ctx.prisma.training.create({ data: { userId: ks.id, course: 'Định giá xây dựng', fromDay: new Date(addDays(today, -40)), toDay: new Date(addDays(today, -30)), cost: 12_000_000, committedUntil: new Date(addDays(today, 700)) } });
    const leave = { kind: 'RESIGN', noticeOn: today, leftOn: addDays(today, 7), reason: 'Chuyển công tác', receiverId: ks2.id, plan: 'Bàn giao nhật ký G09 và hồ sơ nghiệm thu cho ks2' };

    await http().post(`/staff/${ks.id}/leave`).set('Cookie', hr).send(leave).expect(200);
    expect((await ctx.prisma.positionHolder.findFirstOrThrow({ where: { userId: ks.id } })).endsOn).not.toBeNull();
    expect(await ctx.prisma.notification.count({ where: { title: { contains: 'nghỉ việc từ' } } })).toBeGreaterThan(0);
    let view = (await http().get(`/staff/${ks.id}`).set('Cookie', hr).expect(200)).body.leaving;
    // Open-ended contract: 45 days' notice, 7 given.
    expect(view).toMatchObject({ decision: 'PENDING', notice: { required: 45, given: 7 }, receiver: 'ks2' });
    expect(view.settlement.trainingRefund).toBeGreaterThan(0);
    await approve('LEAVING', gd);

    // Step 2: the head reads the file and confirms the handover; the person cannot.
    await http().post(`/staff/${ks.id}/handover/confirm`).set('Cookie', ksCookie).expect(403);
    expect((await http().get(`/staff/${ks.id}`).set('Cookie', pm).expect(200)).body.canConfirmHandover).toBe(true);
    await http().post(`/staff/${ks.id}/handover/confirm`).set('Cookie', pm).expect(200);

    // Step 4: FIN-01 checks, BOD-01 approves, then it is paid.
    const settlement = { ...view.settlement, salary: 5_000_000, leave: 1_000_000, other: 0, insuranceClosed: true };
    expect((await http().put(`/staff/${ks.id}/settlement`).set('Cookie', hr).send(settlement).expect(200)).body.total).toBe(6_000_000 - settlement.advance - settlement.trainingRefund);
    await http().put(`/staff/${ks.id}/settlement`).set('Cookie', hr).send(settlement).expect(409);
    await http().post(`/staff/${ks.id}/settlement/paid`).set('Cookie', hr).expect(409);
    await approve('SETTLEMENT', kt, gd);
    await http().post(`/staff/${ks.id}/settlement/paid`).set('Cookie', ksCookie).expect(403);
    await http().post(`/staff/${ks.id}/settlement/paid`).set('Cookie', hr).expect(200);
    await http().put(`/staff/${ks.id}/exit`).set('Cookie', hr).send({ reasons: 'Gần nhà', wouldReturn: true, successor: 'ks2 tạm kiêm' }).expect(200);
    view = (await http().get(`/staff/${ks.id}`).set('Cookie', hr).expect(200)).body.leaving;
    expect(view).toMatchObject({ decision: 'APPROVED', settlementState: 'PAID', exit: { wouldReturn: true } });
    expect((await ctx.app.get(DeadlineReminders).deadlines(addDays(today, 30))).filter((d) => d.key.endsWith(ks.id))).toEqual([]);

    await http().post(`/staff/${ks.id}/leave/cancel`).set('Cookie', hr).expect(200);
    expect((await ctx.prisma.positionHolder.findFirstOrThrow({ where: { userId: ks.id } })).endsOn).toBeNull();
    expect(await ctx.prisma.separation.count()).toBe(0);

    // QT-NS-05 step 3: access goes on the last day itself, at the end of it.
    // Tomorrow, so the account is still open whatever time the suite runs (a last day of today closes at once after 18:00).
    const lastDay = addDays(today, 1);
    await http().post(`/staff/${ks.id}/leave`).set('Cookie', hr).send({ ...leave, kind: 'END_CONTRACT', leftOn: lastDay }).expect(200);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: ks.id } })).status).toBe('ACTIVE');
    const at = (h: number) => new Date(`${lastDay}T${String(h).padStart(2, '0')}:00:00+07:00`);
    expect(await closeLeavers(ctx.prisma, at(17))).toBe(0);
    expect(await closeLeavers(ctx.prisma, at(18))).toBe(1);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: ks.id } })).status).toBe('DISABLED');
    await http().post(`/staff/${ks.id}/leave/cancel`).set('Cookie', hr).expect(409);
  });

  it('numbers new staff accounts NV0001, NV0002… unless a code is typed', async () => {
    const { cookie: admin } = await signInAs('admin', [], { systemAdmin: true });
    const make = (username: string, employeeCode?: string) => http().post('/accounts').set('Cookie', admin).send({ username, fullName: username, password: 'Matkhau123', positions: ['HOME-PMO-06'], employeeCode });
    const first = (await make('nv.mot').expect(201)).body.employeeCode as string;
    expect(first).toMatch(/^NV\d{4}$/);
    expect((await make('nv.hai').expect(201)).body.employeeCode).toBe(`NV${String(Number(first.slice(2)) + 1).padStart(4, '0')}`);
    expect((await make('nv.ba', 'CT-07').expect(201)).body.employeeCode).toBe('CT-07');
  });
});
