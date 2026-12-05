import { DeadlineReminders } from '../src/notifications/deadlines';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('reports to the authorities and the morning digest (NK-06, TD-06)', () => {
  it('drafts the month’s reports on the 20th, signs them, and sends only with the signed copy', async () => {
    const { cookie: pm, user: pmUser } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-05']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh', totalInvestment: '1000000000', active: true } });
    await ctx.prisma.contract.create({ data: { projectCode: '12', number: 'HĐ-01', name: 'Thi công', contractor: 'A', value: '400000000', paid: '100000000', status: 'ACTIVE', signedOn: new Date('2026-10-01') } });

    const reminders = ctx.app.get(DeadlineReminders);
    // 19/12 is too early; 20/12 at 09:00 drafts the four reports due in December, once.
    await reminders.run(new Date('2026-12-19T02:00:00Z'));
    expect(await ctx.prisma.stateReport.count()).toBe(0);
    await reminders.run(new Date('2026-12-20T02:00:00Z'));
    await reminders.run(new Date('2026-12-20T03:00:00Z'));
    const rows = (await http().get('/state-reports?project=12').set('Cookie', pm).expect(200)).body.rows;
    expect(rows.map((r: { kind: string }) => r.kind).sort()).toEqual(['HOUSING', 'INVESTMENT', 'STATISTICS', 'SUPERVISION']);
    expect(await ctx.prisma.notification.count({ where: { userId: pmUser.id, title: { contains: 'chờ ký' } } })).toBe(4);
    const report = rows.find((r: { kind: string }) => r.kind === 'INVESTMENT');
    expect(report.figures).toContainEqual({ label: 'Vốn đã giải ngân', value: expect.stringContaining('10% tổng mức') });

    await http().post(`/state-reports/${report.id}/sign`).set('Cookie', site).expect(403);
    await http().post(`/state-reports/${report.id}/sign`).set('Cookie', pm).expect(201);
    await http().patch(`/state-reports/${report.id}`).set('Cookie', pm).send({ note: 'x' }).expect(409);
    await http().post(`/state-reports/${report.id}/sent`).set('Cookie', pm).send({ sentOn: '2026-12-21' }).expect(400);
    await http().post('/files').set('Cookie', pm).field('ownerType', 'state-report').field('ownerId', report.id).attach('file', Buffer.from('bc'), 'BC.pdf').expect(201);
    expect((await http().post(`/state-reports/${report.id}/sent`).set('Cookie', pm).send({ sentOn: '2026-12-21', sentRef: 'BC-123' }).expect(201)).body).toMatchObject({ status: 'SENT', sentOn: '2026-12-21' });
  });

  it('sends each person one morning bell with their lines due, late and approvals waiting', async () => {
    const { user } = await signInAs('gs', ['HOME-PMO-05']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh', active: true } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Đổ bê tông', ownerPosition: 'HOME-PMO-05', endsOn: new Date('2026-12-01') } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Nghiệm thu', ownerPosition: 'HOME-PMO-05', endsOn: new Date('2026-11-25') } });
    const reminders = ctx.app.get(DeadlineReminders);
    await reminders.digest(new Date('2026-11-30T23:30:00Z'));
    expect(await ctx.prisma.notification.count({ where: { userId: user.id, title: { startsWith: 'Bản tin sáng' } } })).toBe(0);
    await reminders.digest(new Date('2026-12-01T00:30:00Z'));
    await reminders.digest(new Date('2026-12-01T01:30:00Z'));
    expect((await ctx.prisma.notification.findMany({ where: { userId: user.id, title: { startsWith: 'Bản tin sáng' } } })).map((n) => n.title)).toEqual(['Bản tin sáng 01/12/2026: 1 việc đến hạn hôm nay, 1 việc quá hạn']);
  });
});
