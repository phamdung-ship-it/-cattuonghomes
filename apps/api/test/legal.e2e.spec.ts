import { WorkCalendar } from '../src/schedule/calendar';
import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const offices = new WorkCalendar([1, 2, 3, 4, 5]);
const today = vnDay(new Date());

interface Line { taskId: string; name: string; status: string; progress: number; procedure: { code: string } | null; ready: string[]; filings: { id: string; round: number; dueOn: string | null; status: string }[] }

describe('legal roadmap (PM-02, QT-DA-02)', () => {
  it('follows a procedure from filing through a request for papers to its result, which finishes the plan line', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    await http().post('/schedule/08/skeleton').set('Cookie', head).expect(200);
    await http().post('/schedule/08/lay-out').set('Cookie', head).send({ startsOn: '2026-09-01' }).expect(200);

    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const read = async () => (await http().get('/legal/08').set('Cookie', site).expect(200)).body as { lines: Line[]; summary: Record<string, number | null> };
    let road = await read();
    expect(road.lines.map((l) => l.procedure?.code)).toEqual(['CTDT', 'QH500', 'GPMB', 'GIAODAT', 'DINHGIA', 'GPXD', 'DKBAN', 'SODO']);
    const step = road.lines[0]!;
    expect(step).toMatchObject({ name: 'Chấp thuận chủ trương đầu tư', status: 'notFiled' });

    await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', site).send({ filedOn: '2026-09-07' }).expect(403);
    await http().patch(`/legal/steps/${step.taskId}`).set('Cookie', legal).send({ ready: ['Đề xuất dự án đầu tư'], checked: true }).expect(200);
    const first = (await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', legal).send({ filedOn: '2026-09-07', receiptNo: 'BN-01' }).expect(201)).body;
    expect(first.dueOn.slice(0, 10)).toBe(offices.add('2026-09-07', 35));
    await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', legal).send({ filedOn: '2026-09-08' }).expect(409);

    road = await read();
    expect(road.lines[0]).toMatchObject({ status: 'overdue', ready: ['Đề xuất dự án đầu tư'] });
    expect(road.summary).toMatchObject({ waiting: 1, overdue: 1, done: 0 });

    await http().patch(`/legal/filings/${first.id}`).set('Cookie', legal).send({ status: 'RETURNED', answeredOn: '2026-10-20' }).expect(400);
    await http().patch(`/legal/filings/${first.id}`).set('Cookie', legal).send({ status: 'RETURNED', answeredOn: '2026-10-20', answer: 'Bổ sung báo cáo tài chính 2025' }).expect(200);
    expect((await read()).lines[0]!.status).toBe('resubmit');
    await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', legal).send({ filedOn: '2026-10-19' }).expect(400);
    const second = (await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', legal).send({ filedOn: today }).expect(201)).body;
    expect(second.round).toBe(2);

    await http().patch(`/legal/filings/${second.id}`).set('Cookie', legal).send({ status: 'DONE', answeredOn: today, answer: 'Quyết định 123/QĐ-UBND' }).expect(200);
    await http().delete(`/legal/filings/${second.id}`).set('Cookie', legal).expect(409);
    road = await read();
    expect(road.lines[0]).toMatchObject({ status: 'done', progress: 100 });
    expect(road.summary).toMatchObject({ done: 1, returned: 1, overdue: 0, waiting: 0 });
    const line = await ctx.prisma.scheduleTask.findUniqueOrThrow({ where: { id: step.taskId } });
    expect(line.actualStart?.toISOString().slice(0, 10)).toBe('2026-09-07');
    expect(line.actualFinish?.toISOString().slice(0, 10)).toBe(today);
    await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', legal).send({ filedOn: today }).expect(409);
  });

  it('heads «Pháp lý, văn bản» with the contract term, bond, plan area and land allocation read from the papers', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat', t1On: new Date('2026-01-01'), months: 24, costBreakdown: [{ item: 'Xây dựng', before: '100', after: '120' }] } });
    await ctx.prisma.landUse.createMany({ data: [{ projectCode: '08', name: 'NOXH-01', symbol: 'A', landArea: 1000 }, { projectCode: '08', name: 'CX', symbol: 'B', landArea: 500.5 }] });
    await ctx.prisma.legalDocument.createMany({ data: [
      { projectCode: '08', title: 'Phê duyệt quy hoạch chi tiết 1/500', number: '158/QĐ-UBND', issuedOn: new Date('2022-04-01'), status: 'Đã có' },
      { projectCode: '08', title: 'Bảo lãnh thực hiện hợp đồng 16,5 tỷ đồng', status: 'Còn hiệu lực' },
      { projectCode: '08', title: 'Quyết định giao đất', dateText: 'Đang chờ', status: 'Đang chờ' },
    ] });
    const { cookie } = await signInAs('giamsat', ['HOME-PMO-05']);
    const s = (await http().get('/projects/08/legal-documents/summary').set('Cookie', cookie).expect(200)).body;
    // Without its own end date the contract term is the plan's last month.
    expect(s).toMatchObject({ contractEnd: '2027-12-31', months: 24, bond: { status: 'Còn hiệu lực' }, plan: { area: 1500.5, doc: { number: '158/QĐ-UBND' } }, land: { status: 'Đang chờ' }, costBreakdown: [{ item: 'Xây dựng' }] });
  });

  it('gives one project its own time limit once PMO-01 approves it, keeps the library history, and previews a change', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    await http().post('/schedule/08/skeleton').set('Cookie', head).expect(200);
    await http().post('/schedule/08/lay-out').set('Cookie', head).send({ startsOn: '2026-09-01' }).expect(200);
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const step = ((await http().get('/legal/08').set('Cookie', legal).expect(200)).body as { lines: Line[] }).lines[0]!;
    await http().patch(`/legal/steps/${step.taskId}`).set('Cookie', legal).send({ checked: true }).expect(200);

    await ctx.prisma.legalProcedure.update({ where: { code: 'CTDT' }, data: { statutoryDays: 35 } });
    const asked = (await http().post('/legal-procedures/CTDT/overrides').set('Cookie', legal).send({ projectCode: '08', statutoryDays: 20, reason: 'UBND tỉnh cam kết rút ngắn' }).expect(201)).body;
    await http().post('/legal-procedures/CTDT/overrides').set('Cookie', legal).send({ projectCode: '08', statutoryDays: 15, reason: 'Lần nữa cho chắc' }).expect(409);
    expect((await http().get('/legal-procedures/CTDT/impact').set('Cookie', legal).expect(200)).body).toEqual([{ project: '08', notFiled: 1, filed: 0, own: false }]);
    await http().post(`/approvals/${asked.requestId}/approve`).set('Cookie', head).send({}).expect(200);
    expect((await http().get('/legal-procedures/CTDT/overrides').set('Cookie', legal).expect(200)).body[0]).toMatchObject({ status: 'APPROVED', statutoryDays: 20 });

    const filed = (await http().post(`/legal/steps/${step.taskId}/filings`).set('Cookie', legal).send({ filedOn: '2026-09-07' }).expect(201)).body;
    expect(filed.dueOn.slice(0, 10)).toBe(offices.add('2026-09-07', 20));
    expect(((await http().get('/legal/08').set('Cookie', legal).expect(200)).body.lines[0] as { procedure: object }).procedure).toMatchObject({ statutoryDays: 20, own: true });

    // The library is seeded once, not wiped between tests: change it and put it back.
    await http().patch('/legal-procedures/CTDT').set('Cookie', legal).send({ statutoryDays: 40 }).expect(200);
    const versions = (await http().get('/legal-procedures/CTDT/versions').set('Cookie', legal).expect(200)).body;
    expect(versions[0]).toMatchObject({ before: { statutoryDays: 35 }, after: { statutoryDays: 40 } });
    await http().patch('/legal-procedures/CTDT').set('Cookie', legal).send({ statutoryDays: 35 }).expect(200);
    await http().delete(`/legal-overrides/${asked.id}`).set('Cookie', legal).expect(200);
    expect((await http().get('/legal-procedures/CTDT/overrides').set('Cookie', legal).expect(200)).body).toEqual([]);
  });

  it('keeps the procedure library editable by the legal seats, and a procedure in use cannot be deleted', async () => {
    await ctx.prisma.legalProcedure.deleteMany({ where: { code: 'PCCC' } });
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const made = { code: 'PCCC', name: 'Thẩm duyệt thiết kế phòng cháy chữa cháy', authority: 'Cảnh sát PCCC tỉnh', statutoryDays: 15, documents: ['Văn bản đề nghị thẩm duyệt'] };
    await http().post('/legal-procedures').set('Cookie', site).send(made).expect(403);
    await http().post('/legal-procedures').set('Cookie', legal).send(made).expect(201);
    await http().post('/legal-procedures').set('Cookie', legal).send(made).expect(409);
    await http().patch('/legal-procedures/PCCC').set('Cookie', legal).send({ statutoryDays: 10, active: false }).expect(200);
    const found = (await http().get('/legal-procedures?q=phong chay').set('Cookie', site).expect(200)).body.items;
    expect(found).toEqual([expect.objectContaining({ code: 'PCCC', statutoryDays: 10, active: false })]);
    await http().delete('/legal-procedures/PCCC').set('Cookie', legal).expect(200);

    await ctx.prisma.project.create({ data: { code: '09', name: 'Yên Trung', search: 'yen trung' } });
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    await http().post('/schedule/09/skeleton').set('Cookie', head).expect(200);
    const line = (await http().get('/legal/09').set('Cookie', head).expect(200)).body.lines[5];
    await http().patch(`/legal/steps/${line.taskId}`).set('Cookie', head).send({ procedureCode: 'GPXD' }).expect(200);
    await http().delete('/legal-procedures/GPXD').set('Cookie', legal).expect(409);
  });
});
