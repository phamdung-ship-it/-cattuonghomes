import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const pdf = Buffer.from('%PDF-1.4 x');

describe('filing assignments and deadline alerts (Phương án 3 Phần 5, spec 5.4)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  });

  it('gives each empty folder to the person who files it and lists what is missing', async () => {
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: legal, user: hieu } = await signInAs('hieu', ['HOME-PMO-02']);
    await http().post('/dossier/08/assignments').set('Cookie', legal).send({ scope: 'x', codes: ['03'], assignee: 'Hiếu', dueOn: today }).expect(403);
    await http().post('/dossier/08/assignments').set('Cookie', head).send({ scope: 'Nhóm 03', assignee: 'Hiếu', dueOn: today }).expect(400);
    const a = (await http().post('/dossier/08/assignments').set('Cookie', head).send({ scope: 'Nhóm 03 Bồi thường', codes: ['03'], assignee: 'Hiếu', userId: hieu.id, dueOn: addDays(today, -1) }).expect(201)).body;
    await http().post('/dossier/08/assignments').set('Cookie', head).send({ scope: 'Giấy chứng nhận', codes: ['01.3.04'], assignee: 'Hiếu', dueOn: addDays(today, 2) }).expect(201);

    await http().get('/dossier/08/assignments').set('Cookie', head).expect(200);
    const plan = (await ctx.prisma.dossierFolder.findFirst({ where: { projectCode: '08', code: '03.2' } }))!;
    await http().post('/files').set('Cookie', legal).field('ownerType', 'dossier').field('ownerId', plan.id).attach('file', pdf, 'phuong-an.pdf').expect(201);

    const list = (await http().get('/dossier/08/assignments').set('Cookie', legal).expect(200)).body;
    expect(list.items[0]).toMatchObject({ scope: 'Nhóm 03 Bồi thường', folders: 7, filled: 1, state: 'late', canDone: true });
    expect(list.items[1]).toMatchObject({ folders: 1, filled: 0, state: 'open', canDone: false });
    expect(list.missing.find((m: { code: string }) => m.code === '01.3.04')).toMatchObject({ owner: 'Hiếu' });
    expect(list.missing.some((m: { code: string }) => m.code === '03.2')).toBe(false);
    expect(list.missing.find((m: { code: string }) => m.code === '06.1').owner).toBeNull();

    // Spec 5.4: the person named is reminded, then PMO-01 hears once it is late; each alert goes once.
    const reminders = ctx.app.get(DeadlineReminders);
    await reminders.run();
    // The monthly plan reminder of the 25th (due, then late) is not this test's business.
    const notMonthly = { NOT: { title: { contains: 'Lập kế hoạch tháng' } } };
    const mine = await ctx.prisma.notification.findMany({ where: { userId: hieu.id, ...notMonthly }, orderBy: { createdAt: 'asc' } });
    // Told once when given the work, once when it ran late, and not again on the next run.
    expect(mine.map((n) => n.title)).toEqual(['Bạn được giao nộp hồ sơ: Nhóm 03 Bồi thường', 'Quá hạn: Nộp hồ sơ: Nhóm 03 Bồi thường']);
    await reminders.run();
    expect(await ctx.prisma.notification.count({ where: { userId: hieu.id, ...notMonthly } })).toBe(2);

    await http().post(`/dossier/08/assignments/${a.id}/done`).set('Cookie', legal).expect(201);
    expect((await http().get('/dossier/08/assignments').set('Cookie', legal).expect(200)).body.items[0].state).toBe('done');
  });

  it('escalates an overdue plan line to PMO-01 after three days, not lines from years ago', async () => {
    const { user: head } = await signInAs('tp', ['HOME-PMO-01']);
    const { user: legal } = await signInAs('pl', ['HOME-PMO-02']);
    await ctx.prisma.position.update({ where: { code: 'HOME-PMO-02' }, data: { reportsTo: 'HOME-PMO-01' } });
    await ctx.prisma.scheduleTask.createMany({ data: [
      { projectCode: '08', track: 'LEGAL', name: 'Nộp hồ sơ PCCC', code: 'PL-01', ownerPosition: 'HOME-PMO-02', endsOn: new Date(addDays(today, -4)) },
      { projectCode: '08', track: 'LEGAL', name: 'Việc năm 2022', ownerPosition: 'HOME-PMO-02', endsOn: new Date('2022-10-31') },
    ] });
    await ctx.app.get(DeadlineReminders).run();
    const own = await ctx.prisma.notification.findMany({ where: { userId: legal.id, NOT: [{ title: { startsWith: 'Bản tin sáng' } }, { title: { startsWith: 'Báo cáo ' } }, { title: { contains: 'Lập kế hoạch tháng' } }] } });
    expect(own.map((n) => n.title)).toEqual(['Quá hạn 4 ngày: PL-01 Nộp hồ sơ PCCC']);
    const boss = await ctx.prisma.notification.findMany({ where: { userId: head.id, NOT: [{ title: { startsWith: 'Bản tin sáng' } }, { title: { startsWith: 'Báo cáo ' } }, { title: { contains: 'Lập kế hoạch tháng' } }] }, orderBy: { createdAt: 'asc' } });
    expect(boss.map((n) => n.title)).toEqual(['Quá hạn 4 ngày: PL-01 Nộp hồ sơ PCCC']);
  });
});
