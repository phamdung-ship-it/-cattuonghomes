import { ApprovalsService } from '../src/approvals/approvals.service';
import { cookies, PASSWORD, useApp } from './harness';

const { ctx, http, createUser, signInAs } = useApp();
const service = () => ctx.app.get(ApprovalsService);

/** A person in these seats, and a cookie for them. */
async function seat(username: string, positions: string[]) {
  return signInAs(username, positions);
}

describe('approval engine', () => {
  it('walks a payment through its steps and refuses the wrong people at each one', async () => {
    const fin2 = await seat('ketoan', ['HOME-FIN-02']);
    const qs = await seat('qs', ['HOME-PMO-04']);
    const ktt = await seat('ktt', ['HOME-FIN-01']);
    const gd = await seat('giamdoc', ['HOME-BOD-01']);
    const ic = await seat('ksnb', ['HOME-IC-01']);

    const req = await service().submit({ ruleCode: 'PAYMENT', docRef: 'TT-001', title: 'Thanh toán đợt 1 gói 07.02.EC.004', amount: 1_200_000_000, createdById: fin2.user.id });
    expect(req.steps.map((s) => [s.positionCode, s.check])).toEqual([['HOME-PMO-04', true], ['HOME-FIN-01', true], ['HOME-BOD-01', false]]);

    const waiting = await http().get('/approvals').set('Cookie', qs.cookie).expect(200);
    expect(waiting.body.items.map((r: { id: string }) => r.id)).toEqual([req.id]);
    expect(waiting.body.items[0]).toMatchObject({ due: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), note: null });
    expect((await http().get('/approvals?project=99').set('Cookie', qs.cookie).expect(200)).body.items).toEqual([]);
    const unread = await http().get('/notifications/unread-count').set('Cookie', qs.cookie).expect(200);
    expect(unread.body.count).toBe(1);

    await http().post(`/approvals/${req.id}/approve`).set('Cookie', ktt.cookie).send({}).expect(403);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', qs.cookie).send({}).expect(200);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', qs.cookie).send({}).expect(403);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', ktt.cookie).send({ note: 'Đủ hồ sơ' }).expect(200);
    await http().get(`/approvals/${req.id}`).set('Cookie', ic.cookie).expect(200);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', ic.cookie).send({}).expect(403);
    const done = await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd.cookie).send({}).expect(200);
    expect(done.body.status).toBe('APPROVED');
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd.cookie).send({}).expect(409);

    const told = await http().get('/notifications').set('Cookie', fin2.cookie).expect(200);
    expect(told.body.items[0].title).toMatch(/^Đã duyệt/);
    // the maker hears each step on the way, not only the end
    expect(told.body.items.filter((n: { title: string; body: string | null }) => n.title.includes(' đã duyệt: ') && n.body?.startsWith('Chờ '))).toHaveLength(2);
    await http().get(`/approvals/${req.id}`).set('Cookie', (await seat('nguoingoai', [])).cookie).expect(404);
  });

  it('never lets the preparer approve, and sends their own seat up a level', async () => {
    const pmo = await seat('truongqlda', ['HOME-PMO-01']);
    const req = await service().submit({ ruleCode: 'CONTRACT_IN_BUDGET', docRef: 'HD-1', title: 'Hợp đồng nhỏ', amount: 40_000_000, createdById: pmo.user.id });
    expect(req.steps.map((s) => s.positionCode)).toEqual(['HOME-BOD-01']);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', pmo.cookie).send({}).expect(403);
  });

  it('adds up split purchases to the same partner and package within 30 days', async () => {
    const qs = await seat('qs', ['HOME-PMO-04']);
    const base = { ruleCode: 'CONTRACT_IN_BUDGET', partnerKey: '0101234567', packageCode: '07.02.EC.004', createdById: qs.user.id };
    await service().submit({ ...base, docRef: 'HD-A', title: 'Phần 1', amount: 30_000_000 });
    const second = await service().submit({ ...base, docRef: 'HD-B', title: 'Phần 2', amount: 30_000_000 });
    expect(Number(second.ruledAmount)).toBe(60_000_000);
    expect(second.steps.map((s) => s.positionCode)).toEqual(['HOME-PMO-01', 'HOME-BOD-01']);
  });

  it('needs a reference for the group step and a reason to reject', async () => {
    const pmo4 = await seat('qs', ['HOME-PMO-04']);
    const pmo1 = await seat('truongqlda', ['HOME-PMO-01']);
    const gd = await seat('giamdoc', ['HOME-BOD-01']);
    const req = await service().submit({ ruleCode: 'CONTRACT_IN_BUDGET', docRef: 'HD-2', title: 'Hợp đồng lớn', amount: 10_000_000_000, createdById: pmo4.user.id });
    await http().post(`/approvals/${req.id}/reject`).set('Cookie', pmo1.cookie).send({}).expect(400);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', pmo1.cookie).send({}).expect(200);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd.cookie).send({}).expect(200);
    // Điều 5.1: the same person signs again as group CEO, but only with the appraisal on record.
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd.cookie).send({}).expect(400);
    const done = await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd.cookie).send({ note: 'Thẩm định KTT Tập đoàn số 12/TĐ' }).expect(200);
    expect(done.body.status).toBe('APPROVED');
  });

  it('holds a delegate to the delegation’s limit', async () => {
    const admin = await signInAs('quantri', [], { systemAdmin: true });
    const pmo4 = await seat('qs', ['HOME-PMO-04']);
    await seat('truongqlda', ['HOME-PMO-01']);
    const deputy = await createUser('phogiamdoc');
    await http().post('/delegations').set('Cookie', admin.cookie).send({
      positionCode: 'HOME-BOD-01', toUserId: deputy.id, reason: 'Điều 5.2', maxAmount: 500_000_000,
      startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString(),
    }).expect(201);
    const login = await http().post('/auth/login').send({ username: 'phogiamdoc', password: PASSWORD }).expect(200);
    const deputyCookie = `home_at=${cookies(login).home_at}`;
    const pmo1 = await http().post('/auth/login').send({ username: 'truongqlda', password: PASSWORD }).expect(200);

    const big = await service().submit({ ruleCode: 'CONTRACT_IN_BUDGET', docRef: 'HD-3', title: '900 triệu', amount: 900_000_000, createdById: pmo4.user.id });
    await http().post(`/approvals/${big.id}/approve`).set('Cookie', `home_at=${cookies(pmo1).home_at}`).send({}).expect(200);
    await http().post(`/approvals/${big.id}/approve`).set('Cookie', deputyCookie).send({}).expect(403);
  });

  it('lets the matrix be tried and edited by its owner only', async () => {
    const it = await seat('it', ['HOME-ADM-04']);
    const sim = await http().post('/approval-rules/simulate').set('Cookie', it.cookie).send({ ruleCode: 'OVER_BUDGET', amount: 250_000_000, percent: 7, preparerPosition: 'HOME-PMO-01' }).expect(200);
    expect(sim.body.steps.map((s: { label: string }) => s.label)).toEqual(['Giám đốc Khối Home', 'Tổng Giám đốc (thẩm quyền Tập đoàn)']);

    await http().patch('/approval-rules/ADVANCE').set('Cookie', it.cookie).send({ tiers: [{ maxAmount: 1, steps: ['NOBODY'] }] }).expect(400);
    await http().patch('/approval-rules/ADVANCE').set('Cookie', it.cookie).send({ tiers: [{ steps: ['HOME-BOD-01'] }, { maxAmount: 5, steps: ['HOME-BOD-01'] }] }).expect(400);
    await http().patch('/approval-rules/ADVANCE').set('Cookie', it.cookie)
      .send({ tiers: [{ maxAmount: 3_000_000_000, steps: ['HOME-BOD-01'] }, { maxAmount: 50_000_000, steps: ['HOME-BOD-01'] }, { steps: ['GROUP_CEO'] }] }).expect(400);
    await http().patch('/approval-rules/ADVANCE').set('Cookie', it.cookie).send({ tiers: [{ maxAmount: 50_000_000, steps: ['CHECK:HOME-FIN-02', 'MANAGER'] }, { steps: ['HOME-BOD-01'] }] }).expect(200);
    const ktt = await seat('ktt', ['HOME-FIN-01']);
    await http().patch('/approval-rules/ADVANCE').set('Cookie', ktt.cookie).send({ active: false }).expect(403);
  });

  it('lets a stand-in named in the matrix decide next to the seat, and both see the request', async () => {
    const it = await seat('it', ['HOME-ADM-04']);
    const sal = await seat('truongkd', ['HOME-SAL-01']);
    const gd = await seat('giamdoc', ['HOME-BOD-01']);
    const tpth = await seat('tpth', ['HOME-ADM-01']);
    const other = await seat('chuyenvien', ['HOME-ADM-03']);
    let n = 0;
    const leave = async () => {
      const day = new Date(Date.now() + ++n * 86_400_000).toISOString().slice(0, 10);
      const made = await http().post('/attendance/requests').set('Cookie', sal.cookie).send({ kind: 'ANNUAL_LEAVE', fromDay: day, toDay: day, reason: 'Việc nhà' }).expect(201);
      return { id: (await ctx.prisma.attendanceRequest.findUniqueOrThrow({ where: { id: made.body.id } })).requestId! };
    };

    const before = await leave();
    expect((await http().get('/approvals').set('Cookie', tpth.cookie).expect(200)).body.items).toEqual([]);
    await http().post(`/approvals/${before.id}/approve`).set('Cookie', tpth.cookie).send({}).expect(403);

    await http().patch('/approval-rules/ATTENDANCE').set('Cookie', other.cookie).send({ standIns: [{ seat: 'HOME-BOD-01', standIn: 'HOME-ADM-01' }] }).expect(403);
    await http().patch('/approval-rules/ATTENDANCE').set('Cookie', it.cookie).send({ standIns: [{ seat: 'HOME-BOD-01', standIn: 'HOME-BOD-01' }] }).expect(400);
    const saved = await http().patch('/approval-rules/ATTENDANCE').set('Cookie', it.cookie).send({ standIns: [{ seat: 'HOME-BOD-01', standIn: 'HOME-ADM-01' }] }).expect(200);
    expect(saved.body.standIns).toEqual([{ positionCode: 'HOME-BOD-01', standInCode: 'HOME-ADM-01' }]);

    const first = await leave();
    const ids = (r: { body: { items: { id: string }[] } }) => r.body.items.map((i) => i.id);
    expect(ids(await http().get('/approvals').set('Cookie', tpth.cookie).expect(200))).toContain(first.id);
    expect(ids(await http().get('/approvals').set('Cookie', gd.cookie).expect(200))).toContain(first.id);
    expect((await http().get(`/approvals/${first.id}`).set('Cookie', tpth.cookie).expect(200)).body.canDecide).toBe(true);
    expect((await http().get('/notifications').set('Cookie', tpth.cookie).expect(200)).body.items.some((n: { title: string }) => n.title.includes('Nghỉ phép'))).toBe(true);
    await http().post(`/approvals/${first.id}/approve`).set('Cookie', other.cookie).send({}).expect(403);
    expect((await http().post(`/approvals/${first.id}/approve`).set('Cookie', tpth.cookie).send({}).expect(200)).body.status).toBe('APPROVED');

    const second = await leave();
    expect((await http().post(`/approvals/${second.id}/approve`).set('Cookie', gd.cookie).send({}).expect(200)).body.status).toBe('APPROVED');
    // the stand-in covers only the rule it was named for
    const pay = await service().submit({ ruleCode: 'CONTRACT_IN_BUDGET', docRef: 'HD-9', title: 'Hợp đồng', amount: 40_000_000, createdById: sal.user.id });
    await http().post(`/approvals/${pay.id}/approve`).set('Cookie', tpth.cookie).send({}).expect(403);
  });
});
