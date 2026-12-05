import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { carriedFor, carryLeave, noticeFlag, workingDaysBetween } from '../src/ops/leave';
import { staffReportReminders } from '../src/ops/staff-reports.controller';
import { PrismaService } from '../src/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const profile = (userId: string, grade: string, extra: object = {}) => ctx.prisma.payProfile.create({ data: { userId, grade, step: 1, p3Percent: 20, ...extra } });

describe('operations close-out: NQ-01 leave rules, staff reports, succession, admin weekly', () => {
  it('reads NQ-01 notice, carry-over and remote-work rules', () => {
    const none = new Set<string>();
    // Monday 2026-11-23 for a one-day leave on Thursday: Tuesday and Wednesday in between, three needed.
    expect(workingDaysBetween('2026-11-23', '2026-11-26', none)).toBe(2);
    expect(noticeFlag('ANNUAL_LEAVE', '2026-11-26', '2026-11-26', '2026-11-23', none)).toContain('quy định 3 ngày');
    expect(noticeFlag('ANNUAL_LEAVE', '2026-11-27', '2026-11-27', '2026-11-23', none)).toBe('');
    expect(noticeFlag('ANNUAL_LEAVE', '2026-12-01', '2026-12-04', '2026-11-23', none)).toContain('quy định 7 ngày');
    expect(noticeFlag('SICK_LEAVE', '2026-11-23', '2026-11-23', '2026-11-23', none)).toBe('');
    expect(noticeFlag('OVERTIME', '2026-11-20', '2026-11-20', '2026-11-23', none)).toContain('sau ngày làm');
    expect(noticeFlag('OVERTIME', '2026-11-23', '2026-11-23', '2026-11-23', none)).toBe('');
    expect(carriedFor(5, 2027, 2027, 2, '2027-03-15')).toBe(5);
    expect(carriedFor(5, 2027, 2027, 2, '2027-04-01')).toBe(2);
    expect(carriedFor(5, 2026, 2027, 0, '2027-01-10')).toBe(0);
  });

  it('flags late filing to the approver, limits remote work and carries leave into January', async () => {
    const { cookie: ks, user } = await signInAs('ks', ['HOME-PMO-05']);
    await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: tpCookie, user: tp } = await signInAs('tp', ['HOME-PMO-01']);
    const today = vnDay(new Date());
    const ask = (cookie: string, body: object) => http().post('/attendance/requests').set('Cookie', cookie).send({ reason: 'Việc gia đình', ...body });

    await ask(ks, { kind: 'ANNUAL_LEAVE', fromDay: addDays(today, 1), toDay: addDays(today, 1) }).expect(201);
    const pending = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'ATTENDANCE' } });
    expect(pending.title).toContain('Đăng ký muộn');

    await ask(ks, { kind: 'REMOTE', fromDay: addDays(today, 7), toDay: addDays(today, 7) }).expect(409);
    await profile(user.id, 'N3');
    await profile(tp.id, 'N2');
    await ask(ks, { kind: 'REMOTE', fromDay: today, toDay: today }).expect(409);
    await ask(ks, { kind: 'REMOTE', fromDay: addDays(today, 7), toDay: addDays(today, 8) }).expect(400);
    await ask(ks, { kind: 'REMOTE', fromDay: addDays(today, 7), toDay: addDays(today, 7) }).expect(201);
    const wd = (new Date(`${addDays(today, 7)}T00:00:00Z`).getUTCDay() + 6) % 7;
    const sameWeek = wd === 0 ? addDays(today, 8) : addDays(today, 7 - wd);
    await ask(ks, { kind: 'REMOTE', fromDay: sameWeek, toDay: sameWeek }).expect(409);
    await ask(tpCookie, { kind: 'REMOTE', fromDay: addDays(today, 7), toDay: addDays(today, 7) }).expect(409);
    // The leave is tomorrow: on the last day of a month it sits in next month's sheet.
    const me = (await http().get(`/attendance/me?month=${addDays(today, 1).slice(0, 7)}`).set('Cookie', ks).expect(200)).body;
    expect(me).toMatchObject({ remoteAllowed: true, name: 'ks' });
    expect(me.requests.find((r: { kind: string }) => r.kind === 'ANNUAL_LEAVE').flag).toContain('Đăng ký muộn');

    // 1 January 2027: twelve days earned in 2026, three taken, five move over.
    await ctx.prisma.employeeRecord.create({ data: { userId: user.id, joinedOn: new Date('2024-06-01') } });
    await ctx.prisma.attendanceRequest.deleteMany({});
    await ctx.prisma.attendanceRequest.create({ data: { userId: user.id, kind: 'ANNUAL_LEAVE', fromDay: new Date('2026-08-03'), toDay: new Date('2026-08-05'), status: 'APPROVED' } });
    const { user: fresh } = await signInAs('moi', ['HOME-ADM-04']);
    await profile(fresh.id, 'N3');
    await ctx.prisma.employeeRecord.create({ data: { userId: fresh.id, joinedOn: new Date('2027-01-05') } });
    expect(await carryLeave(ctx.prisma, new Date('2027-01-01T02:00:00Z'))).toBe(3);
    expect(await ctx.prisma.payProfile.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({ leaveCarriedYear: 2027 });
    expect(Number((await ctx.prisma.payProfile.findUniqueOrThrow({ where: { userId: user.id } })).leaveCarried)).toBe(5);
    expect(Number((await ctx.prisma.payProfile.findUniqueOrThrow({ where: { userId: fresh.id } })).leaveCarried)).toBe(0);
    expect(await carryLeave(ctx.prisma, new Date('2027-01-01T05:00:00Z'))).toBe(1);
  });

  it('drafts the staff month report, lets only the admin head send it, and tells the director', async () => {
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: tphc } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: gd, user: director } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: ks, user } = await signInAs('ks', ['HOME-PMO-05']);
    await ctx.prisma.employeeRecord.create({ data: { userId: user.id, joinedOn: new Date('2026-10-12') } });
    await ctx.prisma.attendanceRequest.create({ data: { userId: user.id, kind: 'OVERTIME', fromDay: new Date('2026-10-14'), toDay: new Date('2026-10-14'), hours: 2, status: 'APPROVED', flag: 'Làm thêm giờ đăng ký sau ngày làm, chưa được duyệt trước.' } });

    await http().post('/ops/staff-reports').set('Cookie', ks).send({ kind: 'MONTH', period: '2026-10' }).expect(403);
    const r = (await http().post('/ops/staff-reports').set('Cookie', hr).send({ kind: 'MONTH', period: '2026-10' }).expect(201)).body;
    await http().post('/ops/staff-reports').set('Cookie', hr).send({ kind: 'MONTH', period: '2099-01' }).expect(409);
    expect(r.figures.headcount).toMatchObject({ seats: 21, filled: 4, people: 4 });
    expect(r.figures.movement.joined).toEqual([expect.objectContaining({ name: 'ks', on: '2026-10-12' })]);
    expect(r.figures.breaches).toHaveLength(1);
    await http().patch(`/ops/staff-reports/${r.id}`).set('Cookie', hr).send({ note: 'Cần tuyển giám sát thứ hai.' }).expect(200);
    await http().post(`/ops/staff-reports/${r.id}/approve`).set('Cookie', hr).expect(403);
    await http().post(`/ops/staff-reports/${r.id}/approve`).set('Cookie', tphc).expect(201);
    await http().patch(`/ops/staff-reports/${r.id}`).set('Cookie', hr).send({ note: 'x' }).expect(409);
    expect(await ctx.prisma.notification.count({ where: { userId: director.id, title: { contains: 'Báo cáo nhân sự tháng 10/2026' } } })).toBe(1);
    expect((await http().get(`/ops/staff-reports/${r.id}`).set('Cookie', gd).expect(200)).body).toMatchObject({ note: 'Cần tuyển giám sát thứ hai.', canApprove: false, prevPeriod: '2026-09', before: { period: '2026-09', headcount: { seats: 21 } } });
    await http().get('/ops/staff-reports').set('Cookie', ks).expect(403);

    const q = (await http().post('/ops/staff-reports').set('Cookie', hr).send({ kind: 'QUARTER', period: '2026-Q2' }).expect(201)).body;
    expect(q.figures.succession).toMatchObject({ seats: 6, covered: 0 });

    // The cron drafts last month's report and the quarter's in January, once.
    const notifications = ctx.app.get(NotificationsService);
    const prisma = ctx.app.get(PrismaService);
    await staffReportReminders(prisma, notifications, new Date('2027-01-02T03:00:00Z'));
    expect(await ctx.prisma.staffReport.count({ where: { OR: [{ kind: 'MONTH', period: '2026-12' }, { kind: 'QUARTER', period: '2026-Q3' }] } })).toBe(2);
    expect(await staffReportReminders(prisma, notifications, new Date('2027-01-02T04:00:00Z'))).toBe(0);
  });

  it('keeps successors for the key seats only, beside their competency score', async () => {
    const { cookie: tphc } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: hr, user: kt2 } = await signInAs('kt2', ['HOME-FIN-02']);
    const { user: ktt } = await signInAs('ktt', ['HOME-FIN-01']);
    await http().put('/ops/succession').set('Cookie', hr).send({ positionCode: 'HOME-FIN-01', userId: kt2.id, readiness: 'NOW', note: '' }).expect(403);
    await http().put('/ops/succession').set('Cookie', tphc).send({ positionCode: 'HOME-FIN-02', userId: ktt.id, readiness: 'NOW', note: '' }).expect(400);
    await http().put('/ops/succession').set('Cookie', tphc).send({ positionCode: 'HOME-FIN-01', userId: ktt.id, readiness: 'NOW', note: '' }).expect(409);
    await http().put('/ops/succession').set('Cookie', tphc).send({ positionCode: 'HOME-FIN-01', userId: kt2.id, readiness: 'ONE_YEAR', note: 'Cần chứng chỉ kế toán trưởng' }).expect(200);
    await http().put('/ops/succession').set('Cookie', tphc).send({ positionCode: 'HOME-FIN-01', userId: kt2.id, readiness: 'NOW', note: 'Đã có chứng chỉ' }).expect(200);
    const view = (await http().get('/ops/succession').set('Cookie', gd).expect(200)).body;
    expect(view.canEdit).toBe(false);
    expect(view.seats).toHaveLength(6);
    expect(view.seats.find((s: { code: string }) => s.code === 'HOME-FIN-01')).toMatchObject({ holder: 'ktt', candidates: [expect.objectContaining({ name: 'kt2', readiness: 'NOW', note: 'Đã có chứng chỉ' })] });
  });

  it('sends the Monday admin picture to the office, the admin head and the director, once', async () => {
    const { user: director } = await signInAs('gd', ['HOME-BOD-01']);
    const { user: hr } = await signInAs('hr', ['HOME-ADM-03']);
    await ctx.prisma.purchase.create({ data: { code: 'MS-2026-001', reason: 'Máy in', neededBy: new Date('2026-12-01'), amount: '12000000', state: 'PENDING', createdById: hr.id } });
    const cron = ctx.app.get(DeadlineReminders);
    // Monday 23/11/2026, 09:00 in Hà Nội.
    expect(await cron.lettersWeekly(new Date('2026-11-23T02:00:00Z'))).toBe(1);
    expect(await cron.lettersWeekly(new Date('2026-11-23T03:00:00Z'))).toBe(0);
    const bell = await ctx.prisma.notification.findFirstOrThrow({ where: { userId: director.id } });
    expect(bell.body).toContain('1 đề nghị mua sắm chờ duyệt');
  });
});
