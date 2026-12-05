import { legalReminders } from '../src/legal/reminders';
import { fill } from '../src/legal/compliance';
import * as mail from '../src/notifications/mail';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

describe('Theo dõi tuân thủ (legal spec v3 §6): approval, periods, receipts, reminders', () => {
  it('runs a duty only once approved, keeps each month as its own period, and refuses «done» without a receipt (TT-01, TT-03)', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: chief, user: chiefUser } = await signInAs('ktt', ['HOME-FIN-01']);

    const duty = (await http().post('/legal/duties').set('Cookie', legal).send({ title: 'Báo cáo thuế GTGT', kind: 'REPORT', authority: 'Chi cục Thuế', basis: 'Luật Quản lý thuế 2019', recurrence: 'MONTHLY', dueOn: '2026-10-20', ownerSeat: 'HOME-FIN-01' }).expect(201)).body;
    // Not approved yet: no period, no reminder, «chờ duyệt» in the list.
    expect((await http().get('/legal/periods').set('Cookie', chief).expect(200)).body.items).toHaveLength(0);
    expect((await http().get('/legal/duties').set('Cookie', legal).expect(200)).body.items[0].state).toBe('pending');
    await http().post(`/legal/duties/${duty.id}/approve`).set('Cookie', legal).expect(403);
    await http().post(`/legal/duties/${duty.id}/approve`).set('Cookie', head).expect(200);

    const oct = (await http().get('/legal/periods').set('Cookie', chief).expect(200)).body.items[0];
    expect(oct).toMatchObject({ periodKey: '2026-10', status: 'OPEN', mine: true });
    // TT-03: pressing done without a receipt number or file is not filing.
    await http().post(`/legal/periods/${oct.id}/submit`).set('Cookie', chief).send({ submittedOn: '2026-10-18' }).expect(400);
    await http().post(`/legal/periods/${oct.id}/submit`).set('Cookie', chief).send({ submittedOn: '2026-10-18', receiptNo: '11/2026/BN', receivedBy: 'Cổng thuế điện tử' }).expect(200);
    // Pháp chế sends it back once, the owner files again, then it is accepted.
    await http().post(`/legal/periods/${oct.id}/return`).set('Cookie', legal).send({ note: 'Thiếu tờ khai đính kèm' }).expect(200);
    expect((await ctx.prisma.notification.findMany({ where: { userId: chiefUser.id, title: { startsWith: 'Cần bổ sung' } } }))).toHaveLength(1);
    await http().post(`/legal/periods/${oct.id}/submit`).set('Cookie', chief).send({ submittedOn: '2026-10-19', receiptNo: '11/2026/BN' }).expect(200);
    await http().post(`/legal/periods/${oct.id}/accept`).set('Cookie', chief).send({}).expect(403);
    expect((await http().post(`/legal/periods/${oct.id}/accept`).set('Cookie', legal).send({}).expect(200)).body.next).toBe('2026-11-20');

    // TT-01: October and November are two periods, each with its own record; October stays accepted.
    const items = (await http().get('/legal/periods').set('Cookie', legal).expect(200)).body.items as { periodKey: string; status: string; receiptNo: string }[];
    expect(items.map((p) => [p.periodKey, p.status, p.receiptNo])).toEqual([['2026-10', 'ACCEPTED', '11/2026/BN'], ['2026-11', 'OPEN', '']]);
  });

  it('reminds the owner at the configured milestones once each, and the manager and head when late (TT-02, TT-06)', async () => {
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { user: chiefUser } = await signInAs('ktt', ['HOME-FIN-01']);
    const { user: headUser } = await signInAs('tphc2', ['HOME-ADM-01']);
    const owner = await ctx.prisma.position.findUnique({ where: { code: 'HOME-FIN-01' }, select: { reportsTo: true } });

    await http().post('/legal/duties').set('Cookie', head).send({ title: 'Báo cáo giám sát đầu tư', kind: 'REPORT', authority: 'Sở Kế hoạch và Đầu tư', recurrence: 'ONCE', dueOn: addDays(today, 7), ownerSeat: 'HOME-FIN-01' }).expect(201);
    const send = vi.spyOn(mail, 'sendMail').mockResolvedValue(1);
    await ctx.prisma.user.update({ where: { id: chiefUser.id }, data: { email: 'ktt@example.vn' } });
    const db = ctx.app.get(PrismaService);
    const notifications = ctx.app.get(NotificationsService);

    await legalReminders(db, notifications, new Date());
    await legalReminders(db, notifications, new Date());
    const seven = await ctx.prisma.notification.findMany({ where: { userId: chiefUser.id, title: { startsWith: 'Còn 7 ngày' } } });
    expect(seven).toHaveLength(1);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(['ktt@example.vn'], 'Nhắc hạn nghĩa vụ: Báo cáo giám sát đầu tư – kỳ ' + addDays(today, 7), expect.stringContaining('Sở Kế hoạch và Đầu tư'), expect.stringContaining('/ky-tuan-thu?id=')));
    expect(await ctx.prisma.notification.count({ where: { userId: headUser.id } })).toBe(0);

    // A day past due: the owner, its manager and the head of Pháp chế hear it.
    await legalReminders(db, notifications, new Date(Date.parse(addDays(today, 8)) + 3 * 3600e3));
    expect(await ctx.prisma.notification.count({ where: { userId: headUser.id, title: { startsWith: 'Quá hạn' } } })).toBe(1);
    if (owner?.reportsTo) expect(await ctx.prisma.notification.count({ where: { title: { startsWith: 'Quá hạn' } } })).toBeGreaterThan(1);
    send.mockRestore();
  });

  it('fills the reminder template and leaves an unknown placeholder visible', () => {
    expect(fill('Hạn {han} – {nghia_vu} {la}', { han: '20/11/2026', nghia_vu: 'Báo cáo thuế' })).toBe('Hạn 20/11/2026 – Báo cáo thuế {la}');
  });
});
