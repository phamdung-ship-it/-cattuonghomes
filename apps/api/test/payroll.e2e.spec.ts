import { daysOf, dayWeight } from '../src/ops/payroll-engine';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const M = '2026-10';

describe('attendance and 3P payroll (OP-02, QT-NS-02)', () => {
  it('flags an off-site punch without refusing it', async () => {
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await http().post('/attendance/punch').set('Cookie', ks).send({ kind: 'OUT' }).expect(409);
    await http().post('/attendance/places').set('Cookie', hr).send({ name: 'Văn phòng Khối', lat: 21.1861, lng: 106.0763, radiusM: 200 }).expect(201);
    await http().post('/attendance/places').set('Cookie', ks).send({ name: 'x', lat: 0, lng: 0, radiusM: 200 }).expect(403);
    expect((await http().post('/attendance/punch').set('Cookie', ks).send({ kind: 'IN', lat: 21.1865, lng: 106.0765, accuracyM: 15 }).expect(201)).body).toMatchObject({ offSite: false, place: 'Văn phòng Khối' });
    await http().post('/attendance/punch').set('Cookie', ks).send({ kind: 'IN' }).expect(409);
    expect((await http().post('/attendance/punch').set('Cookie', ks).send({ kind: 'OUT', lat: 21.03, lng: 105.85 }).expect(201)).body).toMatchObject({ offSite: true });
    await http().post('/attendance/punch').set('Cookie', ks).send({ kind: 'OUT' }).expect(409);
    await http().post('/attendance/punch').set('Cookie', ks).send({ kind: 'IN' }).expect(409);
    const me = (await http().get('/attendance/me').set('Cookie', ks).expect(200)).body;
    expect(me.today).toHaveLength(2);
  });

  it('takes a month from punches and approved requests through the heads, the 3P payroll, its approval and the payslip', async () => {
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: ksCookie, user: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: pmCookie, user: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: kt } = await signInAs('kt', ['HOME-FIN-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);

    const ask = async (body: object) => (await http().post('/attendance/requests').set('Cookie', ksCookie).send({ reason: 'Việc gia đình', ...body }).expect(201)).body;
    const approveAll = async () => {
      for (const r of await ctx.prisma.approvalRequest.findMany({ where: { ruleCode: 'ATTENDANCE', status: 'PENDING' } })) await http().post(`/approvals/${r.id}/approve`).set('Cookie', pmCookie).send({}).expect(200);
    };
    await ask({ kind: 'ANNUAL_LEAVE', fromDay: '2026-10-05', toDay: '2026-10-05' });
    await ask({ kind: 'TRIP', fromDay: '2026-10-06', toDay: '2026-10-07' });
    await ask({ kind: 'OVERTIME', fromDay: '2026-10-11', toDay: '2026-10-11', hours: 4 });
    const dropped = await ask({ kind: 'UNPAID_LEAVE', fromDay: '2026-10-08', toDay: '2026-10-08' });
    await http().post(`/attendance/requests/${dropped.id}/cancel`).set('Cookie', ksCookie).expect(200);
    await approveAll();
    const me = (await http().get(`/attendance/me?month=${M}`).set('Cookie', ksCookie).expect(200)).body;
    expect(me.requests.map((r: { status: string }) => r.status).sort()).toEqual(['APPROVED', 'APPROVED', 'APPROVED', 'CANCELLED']);
    expect(me.leave).toMatchObject({ entitled: 12, used: 1, left: 11 });

    // Every other working day of the month has a punch.
    const days = daysOf(M).filter((d) => dayWeight(d, new Set()) > 0 && !['2026-10-05', '2026-10-06', '2026-10-07'].includes(d));
    await ctx.prisma.attendancePunch.createMany({ data: days.map((d) => ({ userId: ks.id, at: new Date(`${d}T01:00:00Z`), day: new Date(d), kind: 'IN' as const })) });

    await http().post(`/payroll/${M}/open`).set('Cookie', ksCookie).expect(403);
    await http().post(`/payroll/${M}/open`).set('Cookie', hr).expect(200);
    let sheet = (await http().get(`/payroll/${M}/timesheets`).set('Cookie', hr).expect(200)).body;
    expect(sheet.period.standardDays).toBe(24.5);
    const row = (id: string) => sheet.rows.find((r: { userId: string }) => r.userId === id);
    expect(row(ks.id)).toMatchObject({ worked: 21.5, trip: 2, paidLeave: 1, missing: 0, otWeekend: 4 });
    expect(row(pm.id)).toMatchObject({ worked: 0, missing: 24.5 });
    // The row opens day by day: the 5th is annual leave, the 6th a trip; only the payroll desk or the head sees it.
    const grid = (await http().get(`/payroll/${M}/timesheets/${row(ks.id).id}/days`).set('Cookie', hr).expect(200)).body;
    expect(grid.find((d: { day: string }) => d.day === '2026-10-05').requests[0]).toMatchObject({ kind: 'ANNUAL_LEAVE', status: 'APPROVED' });
    expect(grid.find((d: { day: string }) => d.day === '2026-10-09').first).toBeTruthy();
    await http().get(`/payroll/${M}/timesheets/${row(pm.id).id}/days`).set('Cookie', ksCookie).expect(403);
    await http().put(`/payroll/${M}/timesheets/${row(pm.id).id}`).set('Cookie', hr).send({ worked: 24.5, trip: 0, paidLeave: 0, unpaidLeave: 0, otWeekday: 0, otWeekend: 0, otHoliday: 0, note: 'Làm ở công trường, chưa cài chấm công' }).expect(200);

    // A head sees and confirms only their people; the head's own row goes to the one above.
    const pmView = (await http().get(`/payroll/${M}/timesheets`).set('Cookie', pmCookie).expect(200)).body;
    expect(pmView.rows.map((r: { userId: string }) => r.userId)).toEqual([ks.id]);
    await http().post(`/payroll/${M}/timesheets/confirm`).set('Cookie', pmCookie).send({ ids: [row(pm.id).id] }).expect(403);
    await http().post(`/payroll/${M}/timesheets/confirm`).set('Cookie', pmCookie).send({ ids: [row(ks.id).id] }).expect(200);
    await http().post(`/payroll/${M}/calculate`).set('Cookie', hr).expect(409);
    sheet = (await http().get(`/payroll/${M}/timesheets`).set('Cookie', gd).expect(200)).body;
    const gdRows = sheet.rows.filter((r: { canConfirm: boolean }) => r.canConfirm).map((r: { id: string }) => r.id);
    await http().post(`/payroll/${M}/timesheets/confirm`).set('Cookie', gd).send({ ids: gdRows }).expect(200);
    sheet = (await http().get(`/payroll/${M}/timesheets`).set('Cookie', hr).expect(200)).body;
    const rest = sheet.rows.filter((r: { confirmedAt: string | null; userId: string }) => !r.confirmedAt).map((r: { id: string }) => r.id);
    await http().post(`/payroll/${M}/timesheets/confirm`).set('Cookie', gd).send({ ids: rest }).expect(403);
    const { cookie: adm } = await signInAs('tphc', ['HOME-ADM-01']);
    await http().post(`/payroll/${M}/timesheets/confirm`).set('Cookie', adm).send({ ids: rest }).expect(200);

    await http().put('/payroll/scale/all').set('Cookie', hr).send({ rows: [{ grade: 'N3', step: 3, amount: 14_500_000 }] }).expect(200);
    const profiles = (await http().get('/payroll/profiles/all').set('Cookie', hr).expect(200)).body;
    const suggest = profiles.find((p: { userId: string }) => p.userId === ks.id).suggest;
    expect(suggest).toMatchObject({ grade: 'N3', step: 3, p3Percent: 25 });
    await http().put(`/payroll/profiles/${ks.id}`).set('Cookie', hr).send({ ...suggest, dependants: 0, insured: true, leaveCarried: 0, bankAccount: '0123456789', bankName: 'Vietcombank' }).expect(200);

    await http().post(`/payroll/${M}/calculate`).set('Cookie', hr).expect(200);
    let pay = (await http().get(`/payroll/${M}`).set('Cookie', kt).expect(200)).body;
    // 14,5 tr + P2 2,5 tr + lunch 1 tr + 4 h on Sunday at 200 %; only the normal hours of overtime and not the lunch are taxed.
    expect(pay.slips.find((s: { userId: string }) => s.userId === ks.id)).toMatchObject({ gross: 18_591_837, net: 16_806_291 });
    expect(pay.noProfile.length).toBeGreaterThan(0);
    await http().get(`/payroll/${M}`).set('Cookie', ksCookie).expect(403);

    await http().post(`/payroll/${M}/adjustments`).set('Cookie', hr).send({ userId: ks.id, label: 'Trừ tạm ứng', amount: -200_000 }).expect(201);
    pay = (await http().get(`/payroll/${M}`).set('Cookie', hr).expect(200)).body;
    expect(pay.slips.find((s: { userId: string }) => s.userId === ks.id).net).toBe(16_606_291);

    // BH-01, CĐ-01 and NOP read the same run.
    const ins = (await http().get(`/payroll/${M}/insurance`).set('Cookie', kt).expect(200)).body;
    const line = ins.rows.find((r: { userId: string }) => r.userId === ks.id);
    expect(line.base).toBeGreaterThan(0);
    expect(line.emp.social).toBe(Math.round(line.base * 0.08));
    expect(line.er).toMatchObject({ social: Math.round(line.base * 0.175), union: Math.round(line.base * 0.02) });
    const year = (await http().get(`/payroll/insurance/year/${M.slice(0, 4)}`).set('Cookie', kt).expect(200)).body;
    expect(year.months.find((m: { month: string }) => m.month === M)).toMatchObject({ union: line.er.union });

    // Each company's sheet: the person counts under the company on the labour contract running that month.
    await ctx.prisma.legalEntity.create({ data: { code: 'PN1', name: 'Công ty A', search: 'cong ty a' } });
    await ctx.prisma.labourContract.create({ data: { userId: ks.id, kind: 'INDEFINITE', signedOn: new Date('2025-01-01'), startsOn: new Date('2025-01-01'), legalEntityCode: 'PN1' } });
    const byCo = (await http().get(`/payroll/${M}/insurance`).set('Cookie', kt).expect(200)).body;
    expect(byCo.rows.find((r: { userId: string }) => r.userId === ks.id).entity).toBe('PN1');
    expect(byCo.entities).toEqual([{ code: 'PN1', name: 'Công ty A' }]);
    expect((await http().get(`/payroll/${M}`).set('Cookie', kt).expect(200)).body.slips.find((s: { userId: string }) => s.userId === ks.id).entity).toBe('PN1');
    const other = (await http().get(`/payroll/insurance/year/${M.slice(0, 4)}?entity=PN9`).set('Cookie', kt).expect(200)).body;
    expect(other.months.find((m: { month: string }) => m.month === M)).toMatchObject({ union: 0, people: 0 });
    await http().get(`/payroll/${M}/insurance`).set('Cookie', ksCookie).expect(403);

    await http().post(`/payroll/${M}/submit`).set('Cookie', hr).expect(200);
    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'PAYROLL' } });
    expect((await http().get(`/payroll/${M}`).set('Cookie', kt).expect(200)).body.period.waiting).toMatchObject({ canDecide: true });
    expect((await http().get(`/payroll/${M}`).set('Cookie', hr).expect(200)).body.period.waiting).toMatchObject({ canDecide: false });
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', kt).send({}).expect(200);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd).send({}).expect(200);
    expect(await ctx.prisma.notification.count({ where: { userId: ks.id, title: { contains: 'Phiếu lương tháng 10/2026' } } })).toBe(1);
    const slips = (await http().get('/payroll/me/slips').set('Cookie', ksCookie).expect(200)).body;
    expect(slips[0]).toMatchObject({ month: M, net: 16_606_291 });

    await http().post('/attendance/requests').set('Cookie', ksCookie).send({ kind: 'CORRECTION', fromDay: '2026-10-20', toDay: '2026-10-20', reason: 'Quên chấm' }).expect(409);
    await http().post(`/payroll/${M}/paid`).set('Cookie', hr).expect(200);
  });
});
