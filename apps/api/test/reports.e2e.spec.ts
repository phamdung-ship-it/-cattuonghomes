import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('daily and monthly reports (NK-04, NK-05)', () => {
  it('sums a day on site per lot, flags lots that sent nothing, and publishes a month with frozen figures', async () => {
    const { cookie: site, user } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const { user: director } = await signInAs('gd', ['HOME-BOD-01']);
    const today = vnDay(new Date());
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    for (const code of ['G01', 'G02']) await ctx.prisma.lot.create({ data: { projectCode: '08', code, name: `Gói ${code}`, startMonth: 1, endMonth: 6, startOrderedOn: new Date(today) } });
    await ctx.prisma.siteLog.create({ data: { projectCode: '08', lotCode: 'G01', on: new Date(today), activity: 'Đổ bê tông móng', quantity: '45', unit: 'm3', labour: 18, machines: 'Bơm bê tông', reportedById: user.id } });

    const day = (await http().get(`/reports/daily/08?day=${today}`).set('Cookie', site).expect(200)).body;
    expect(day.totals).toMatchObject({ logs: 1, labour: 18, missing: ['G02'], unconfirmed: 1 });
    expect(day.lots[0]).toMatchObject({ lot: 'G01', work: ['Đổ bê tông móng 45 m3'], machines: 'Bơm bê tông' });

    // One letter filed by the reader this month into 06.1.
    await http().get('/dossier/08').set('Cookie', head).expect(200);
    const inbound = await ctx.prisma.dossierFolder.findFirstOrThrow({ where: { projectCode: '08', code: '06.1' } });
    const documentId = crypto.randomUUID();
    await ctx.prisma.storedFile.create({ data: { ownerType: 'dossier', ownerId: inbound.id, documentId, version: 1, name: 'cv.pdf', mime: 'application/pdf', size: 1, sha256: 'x', storageKey: `test/${documentId}`, uploadedById: user.id } });
    await ctx.prisma.intakeItem.create({ data: { projectCode: '08', documentId, status: 'FILED', docType: 'LETTER' } });

    const month = today.slice(0, 7);
    const draft = (await http().get(`/reports/monthly/08/${month}`).set('Cookie', head).expect(200)).body;
    expect(draft.figures.records).toMatchObject({ received: 1, filed: 1, auto: 1, waiting: 0 });
    expect(draft.figures.records.groups.find((g: { code: string }) => g.code === '06')).toEqual({ code: '06', name: 'Văn bản đi đến, báo cáo', received: 1, empty: 2 });
    expect(draft.assessment).toContain('Hồ sơ: nhận 1 tài liệu');
    expect(draft).toMatchObject({ status: 'DRAFT', saved: false });
    expect(draft.assessment).toContain('Tiến độ đến');
    expect(draft.before.month).not.toBe(month);
    expect(draft.before.progress).toEqual(expect.objectContaining({ planned: expect.any(Number), actual: expect.any(Number) }));
    await http().put(`/reports/monthly/08/${month}`).set('Cookie', site).send({ assessment: 'Bản nháp của giám sát' }).expect(200);
    await http().post(`/reports/monthly/08/${month}/publish`).set('Cookie', site).send({ assessment: 'x' }).expect(403);
    await http().post(`/reports/monthly/08/${month}/publish`).set('Cookie', head).send({ assessment: 'Tháng này đạt kế hoạch.' }).expect(200);
    expect(await ctx.prisma.notification.count({ where: { userId: director.id, title: { contains: 'Báo cáo tháng' } } })).toBe(1);
    await http().put(`/reports/monthly/08/${month}`).set('Cookie', head).send({ assessment: 'Sửa sau khi phát hành' }).expect(409);
    const out = (await http().get(`/reports/monthly/08/${month}`).set('Cookie', head).expect(200)).body;
    expect(out).toMatchObject({ status: 'PUBLISHED', assessment: 'Tháng này đạt kế hoạch.' });
    await http().post(`/reports/monthly/08/${month}/reopen`).set('Cookie', head).expect(200);
    await http().put(`/reports/monthly/08/${month}`).set('Cookie', head).send({ assessment: 'Sửa lại' }).expect(200);
  });
});
