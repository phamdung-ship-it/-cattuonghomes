import { vnDay } from '../src/positions/positions';
import { addDays, monthStart, weekOf } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const t1 = monthStart(`${today.slice(0, 7)}-01`, -1);
const lotStart = monthStart(t1, 2);

describe('start gate C-01 (spec 8.2, PL-03)', () => {
  let legalIds: string[], drawingId: string, milestoneId: string;

  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat', t1On: new Date(t1) } });
    await ctx.prisma.lot.createMany({ data: [
      { projectCode: '08', code: 'G07', name: 'Hạ tầng kỹ thuật', startMonth: 2, endMonth: 46 },
      { projectCode: '08', code: 'G01', name: 'Nhà ở xã hội khu OXH-01', startMonth: 2, endMonth: 32, sortOrder: 1 },
    ] });
    const line = (data: Record<string, unknown>) => ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'CONSTRUCTION', name: 'x', startsOn: new Date(t1), endsOn: new Date(addDays(lotStart, -5)), duration: 5, ...data } });
    // Phase A as the Concept loader writes it: the gate reads blocks A04, A12, A15, A16; A09 does not block.
    const phase = await line({ track: 'LEGAL', code: 'A', name: 'Giai đoạn A' });
    legalIds = [];
    for (const b of ['A04', 'A09', 'A12', 'A15', 'A16']) {
      const block = await line({ track: 'LEGAL', code: b, name: b, parentId: phase.id });
      const step = await line({ track: 'LEGAL', code: `${b}-1`, name: `Bước của ${b}`, parentId: block.id });
      if (b !== 'A09') legalIds.push(step.id);
    }
    await line({ track: 'LEGAL', code: 'DA-19', name: 'Điều kiện mở bán', endsOn: new Date(addDays(lotStart, 400)) });
    drawingId = (await line({ code: 'G07-03', lotCode: 'G07', name: 'Rà soát, phát hành bản vẽ thi công', ownerPosition: 'HOME-PMO-03' })).id;
    milestoneId = (await line({ track: 'MANAGEMENT', code: 'M1', lotCode: 'G07', name: 'Khởi công G07', milestone: true, duration: 0, startsOn: new Date(lotStart), endsOn: new Date(lotStart) })).id;
  });

  const lot = async (cookie: string, code: string) => (await http().get('/schedule/08/start').set('Cookie', cookie).expect(200)).body.lots.find((l: { code: string }) => l.code === code);
  const failed = (l: { checks: { key: string; ok: boolean }[] }) => l.checks.filter((c) => !c.ok).map((c) => c.key);

  it('blocks the order until all six conditions hold, then marks the milestone reached', async () => {
    const { cookie: head } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const { cookie: qs, user } = await signInAs('qs', ['HOME-PMO-04']);

    expect(failed(await lot(head, 'G07'))).toEqual(['legal', 'site', 'contract', 'bonds', 'drawings', 'supervisor']);
    expect((await lot(head, 'G07')).checks[0].detail).toBe('Còn mở: A04 (1/1 bước), A12 (1/1 bước), A15 (1/1 bước), A16 (1/1 bước)');

    await http().patch('/schedule/08/start/G07').set('Cookie', qs).send({ supervisor: 'X' }).expect(403);
    await http().patch('/schedule/08/start/G07').set('Cookie', site).send({ siteHandedOn: today, siteHandoverRef: 'BB-01', supervisor: 'Nguyễn Văn A', supervisorCert: 'HAN-00123' }).expect(200);
    const order = { on: today, ref: 'LKC-G07' };
    await http().post('/schedule/08/start/G07/order').set('Cookie', site).send(order).expect(403);
    await http().post('/schedule/08/start/G07/order').set('Cookie', head).send(order).expect(409);
    await http().post('/schedule/08/start/G07/order').set('Cookie', head).send({ ...order, override: 'gấp' }).expect(400);

    await ctx.prisma.scheduleTask.updateMany({ where: { id: { in: [...legalIds, drawingId] } }, data: { actualStart: new Date(t1), actualFinish: new Date(t1), progress: 100 } });
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '08', lotCode: 'G07', number: 'HĐ-G07', name: 'Thi công', contractor: 'Hạ tầng A', value: '1000', status: 'ACTIVE', signedOn: new Date(today), createdById: user.id, bonds: { create: [{ kind: 'PERFORMANCE', expiresOn: new Date(addDays(today, 300)) }] } } });
    expect((await lot(head, 'G07')).checks.find((c: { key: string }) => c.key === 'bonds').detail).toBe('Thiếu bảo hiểm công trình');
    await ctx.prisma.contractBond.create({ data: { contractId: contract.id, kind: 'INSURANCE', expiresOn: new Date(addDays(today, 300)) } });

    expect(await lot(head, 'G07')).toMatchObject({ ready: true, order: null });
    await http().post('/schedule/08/start/G07/order').set('Cookie', head).send({ ...order, override: 'Không cần nhưng vẫn ghi' }).expect(409);
    // C-07: the milestone cannot be ticked by hand, only reached by its record.
    const week = weekOf(today);
    await http().put(`/progress/tasks/${milestoneId}`).set('Cookie', head).send({ week, percent: 100 }).expect(409);
    expect((await http().get(`/progress/08?week=${week}`).set('Cookie', head).expect(200)).body.lines.map((l: { id: string }) => l.id)).not.toContain(milestoneId);
    const done = (await http().post('/schedule/08/start/G07/order').set('Cookie', head).send(order).expect(200)).body;
    expect(done.order).toMatchObject({ on: today, ref: 'LKC-G07', override: null });
    expect((await ctx.prisma.scheduleTask.findUnique({ where: { id: milestoneId } }))!.actualFinish).not.toBeNull();
    const ms = (await http().get('/schedule/08/milestones').set('Cookie', site).expect(200)).body.milestones;
    expect(ms).toEqual([expect.objectContaining({ code: 'M1', doneOn: today, record: 'Lệnh khởi công LKC-G07', href: '/khoi-cong' })]);

    await http().post('/schedule/08/start/G07/order').set('Cookie', head).send(order).expect(409);
    await http().patch('/schedule/08/start/G07').set('Cookie', site).send({ supervisor: 'Người khác' }).expect(409);
  });

  it('names the blocks still to load when phase A is missing', async () => {
    const { cookie } = await signInAs('xem', []);
    await ctx.prisma.scheduleTask.deleteMany({ where: { projectCode: '08', code: 'A' } });
    expect((await lot(cookie, 'G07')).checks[0]).toMatchObject({ ok: false, detail: 'Chưa nạp bước của khối A04, A12, A15, A16 (bản đồ pháp lý giai đoạn A)' });
  });

  it('lets the director pass the gate only with a written reason', async () => {
    const { cookie: bod } = await signInAs('gdk', ['HOME-BOD-01']);
    const reason = 'Khởi công phần hàng rào trước theo chỉ đạo';
    const done = (await http().post('/schedule/08/start/G01/order').set('Cookie', bod).send({ on: today, ref: 'LKC-G01', override: reason }).expect(200)).body;
    expect(done).toMatchObject({ ready: false, order: { override: reason } });
  });

  it('sends the head of PMO\'s exception to the director and issues the order once approved', async () => {
    const { cookie: head } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const { cookie: bod } = await signInAs('gdk', ['HOME-BOD-01']);
    const ask = { on: today, ref: 'LKC-G07', override: 'Khởi công hàng rào trước khi có giấy phép' };
    const asked = (await http().post('/schedule/08/start/G07/order').set('Cookie', head).send(ask).expect(200)).body;
    expect(asked).toMatchObject({ order: null, pending: { on: today, ref: 'LKC-G07' } });
    await http().post('/schedule/08/start/G07/order').set('Cookie', head).send(ask).expect(409);
    expect((await ctx.prisma.scheduleTask.findUnique({ where: { id: milestoneId } }))!.actualFinish).toBeNull();

    await http().post(`/approvals/${asked.pending.id}/approve`).set('Cookie', head).send({}).expect(403);
    await http().post(`/approvals/${asked.pending.id}/approve`).set('Cookie', bod).send({}).expect(200);
    const after = (await http().get('/schedule/08/start').set('Cookie', head).expect(200)).body.lots.find((l: { code: string }) => l.code === 'G07');
    expect(after).toMatchObject({ pending: null, order: { ref: 'LKC-G07', override: ask.override, by: expect.any(String) } });
    expect((await ctx.prisma.scheduleTask.findUnique({ where: { id: milestoneId } }))!.actualFinish).not.toBeNull();
  });
});
