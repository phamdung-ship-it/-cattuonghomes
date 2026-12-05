import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const month = today.slice(0, 7);

async function setup() {
  const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
  const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
  const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
  const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
  await ctx.prisma.legalEntity.create({ data: { code: 'PN1', name: 'Công ty A', search: 'cong ty a' } });
  await ctx.prisma.projectAccount.create({ data: { entityCode: 'PN1', owner: 'PN1 – Công ty A', bank: 'BIDV', number: '111' } });
  return { clerk, chief, boss, ic };
}

async function approvedLine(p: { clerk: string; chief: string; boss: string }, category: string, amount: string) {
  const line = (await http().post('/finance/plans').set('Cookie', p.clerk).send({ direction: 'OUT', month, entityCode: 'PN1', category, counterparty: 'Đối tác A', note: category, amount }).expect(201)).body;
  await http().post('/finance/plans/submit').set('Cookie', p.clerk).send({ direction: 'OUT', month }).expect(201);
  await http().post('/finance/plans/decide').set('Cookie', p.chief).send({ direction: 'OUT', month, action: 'CONTROL' }).expect(200);
  await http().post('/finance/plans/decide').set('Cookie', p.boss).send({ direction: 'OUT', month, action: 'APPROVE' }).expect(200);
  return line as { id: string };
}

const draft = (cookie: string, b: object) => http().post('/finance/spends').set('Cookie', cookie).send({ kind: 'ADVANCE', payee: 'Nhà cung cấp A', purpose: 'Văn phòng phẩm', dueOn: today, ...b });
const spend = (id: string) => ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id } });

describe('spend requests as the HTQT finance team handled them', () => {
  it('approves for less, returns for a fix, and pays no more than what was approved', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'Chi phí hoạt động', '1000');
    const s = (await draft(p.clerk, { planLineId: line.id, amount: '600' }).expect(201)).body;
    expect(s.category).toBe('Chi phí hoạt động');
    await http().post(`/finance/spends/${s.id}/submit`).set('Cookie', p.clerk).send({}).expect(201);

    // Internal control acts first, as in HTQT.
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.ic).send({ action: 'RETURN' }).expect(400);
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.ic).send({ action: 'RETURN', note: 'Thiếu hóa đơn' }).expect(200);
    expect(await spend(s.id)).toMatchObject({ status: 'DRAFT', returnReason: 'Thiếu hóa đơn', approvalRequestId: null });

    await http().patch(`/finance/spends/${s.id}`).set('Cookie', p.clerk).send({ invoiceNo: 'HD-01' }).expect(200);
    await http().post(`/finance/spends/${s.id}/submit`).set('Cookie', p.clerk).send({}).expect(201);
    expect((await spend(s.id)).returnReason).toBeNull();
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.ic).send({ action: 'APPROVE' }).expect(200);
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.chief).send({ action: 'APPROVE', approvedAmount: '700' }).expect(400);
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.chief).send({ action: 'APPROVE', approvedAmount: '500' }).expect(200);
    const left = await spend(s.id);
    if (left.status === 'IN_APPROVAL') await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.boss).send({ action: 'APPROVE', approvedAmount: '400' }).expect(200);
    const approved = await spend(s.id);
    expect(approved.status).toBe('APPROVED');
    const allowed = approved.approvedAmount!.toFixed(0);

    await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '600', account: 'BIDV 111' }).expect(400);
    const paid = (await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: allowed, account: 'BIDV 111', counterparty: 'Người nhận khác' }).expect(201)).body;
    expect(paid.status).toBe('PAID');

    // A payment written wrongly is corrected; the request goes back to partly paid.
    const pay = await ctx.prisma.spendPayment.findFirstOrThrow({ where: { requestId: s.id } });
    expect(pay.counterparty).toBe('Người nhận khác');
    await http().patch(`/finance/spends/payments/${pay.id}`).set('Cookie', p.clerk).send({ amount: '100', voucherNo: 'UNC-9' }).expect(200);
    expect(await spend(s.id)).toMatchObject({ status: 'PAID_PART' });
    expect((await spend(s.id)).paidAmount.toFixed(0)).toBe('100');
  });

  it('pays an approved operating plan line straight away, up to the line, past the request amount', async () => {
    const p = await setup();
    await ctx.prisma.cashFlowGroup.updateMany({ where: { name: 'Chi phí hoạt động' }, data: { payRule: 'OPERATING' } });
    const line = await approvedLine(p, 'Chi phí hoạt động', '1000');
    const board = (await http().get(`/finance/payouts?month=${month}`).set('Cookie', p.clerk).expect(200)).body;
    expect(board.planLines).toEqual([expect.objectContaining({ id: line.id, left: '1000' })]);

    const s = (await http().post(`/finance/spends/from-plan/${line.id}`).set('Cookie', p.clerk).send({ amount: '300' }).expect(200)).body;
    expect(s).toMatchObject({ status: 'APPROVED', autoApproved: true, entityCode: 'PN1', category: 'Chi phí hoạt động' });
    expect((await http().post(`/finance/spends/from-plan/${line.id}`).set('Cookie', p.clerk).send({}).expect(200)).body.id).toBe(s.id);

    await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '1200', account: 'BIDV 111' }).expect(400);
    expect((await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '500', account: 'BIDV 111' }).expect(201)).body.status).toBe('PAID');
    expect((await http().get(`/finance/payouts?month=${month}`).set('Cookie', p.clerk).expect(200)).body.planLines[0].left).toBe('500');
  });

  it('refuses straight payment for a group that must go through approval', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'Chi phí hoạt động', '1000');
    await http().post(`/finance/spends/from-plan/${line.id}`).set('Cookie', p.clerk).send({}).expect(400);
  });

  it('pays a «Công việc» request while it still waits on approval', async () => {
    const p = await setup();
    await ctx.prisma.cashFlowGroup.updateMany({ where: { name: 'Chi phí hoạt động' }, data: { payRule: 'WORK' } });
    const line = await approvedLine(p, 'Chi phí hoạt động', '1000');
    const s = (await draft(p.clerk, { planLineId: line.id, amount: '600' }).expect(201)).body;
    await http().post(`/finance/spends/${s.id}/submit`).set('Cookie', p.clerk).send({}).expect(201);
    await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '600', account: 'BIDV 111' }).expect(201);
    expect(await spend(s.id)).toMatchObject({ status: 'IN_APPROVAL' });
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.ic).send({ action: 'APPROVE' }).expect(200);
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.chief).send({ action: 'APPROVE' }).expect(200);
    if ((await spend(s.id)).status === 'IN_APPROVAL') await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.boss).send({ action: 'APPROVE' }).expect(200);
    expect(await spend(s.id)).toMatchObject({ status: 'PAID' });
  });

  it('deletes the picked requests it may and reports the rest', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'Chi phí hoạt động', '1000');
    const a = (await draft(p.clerk, { planLineId: line.id, amount: '100' }).expect(201)).body;
    const b = (await draft(p.clerk, { planLineId: line.id, amount: '100' }).expect(201)).body;
    const c = (await draft(p.clerk, { planLineId: line.id, amount: '100' }).expect(201)).body;
    await http().post(`/finance/spends/${c.id}/submit`).set('Cookie', p.clerk).send({}).expect(201);
    const r = (await http().post('/finance/spends/bulk-delete').set('Cookie', p.clerk).send({ ids: [a.id, b.id, c.id] }).expect(200)).body;
    expect(r.done).toHaveLength(2);
    expect(r.skipped).toEqual([expect.objectContaining({ code: c.code })]);
    // The controller clears it at their own step.
    expect((await http().post('/finance/spends/bulk-delete').set('Cookie', p.ic).send({ ids: [c.id] }).expect(200)).body.done).toHaveLength(1);
  });

  it('lists a request for the head it waits on, who has no finance right', async () => {
    const p = await setup();
    const { cookie: head } = await signInAs('tpth', ['HOME-ADM-01']);
    const line = await approvedLine(p, 'Chi phí hoạt động', '50000000');
    const s = (await draft(p.clerk, { kind: 'EXPENSE', planLineId: line.id, amount: '20000000' }).expect(201)).body;
    await http().post('/files').set('Cookie', p.clerk).field('ownerType', 'spend').field('ownerId', s.id).attach('file', Buffer.from('%PDF-1.4 hoa don'), 'hoa-don.pdf').expect(201);
    await http().post(`/finance/spends/${s.id}/submit`).set('Cookie', p.clerk).send({}).expect(201);
    expect((await http().get('/finance/spends').set('Cookie', head).expect(200)).body.items).toEqual([]);
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', p.ic).send({ action: 'APPROVE' }).expect(200);
    const waiting = (await http().get('/finance/spends').set('Cookie', head).expect(200)).body;
    expect(waiting.items.map((x: { id: string }) => x.id)).toEqual([s.id]);
    expect(waiting.chips.approval.count).toBe(1);
    await http().get(`/finance/spends/${s.id}`).set('Cookie', head).expect(200);
    await http().post(`/finance/spends/${s.id}/decide`).set('Cookie', head).send({ action: 'APPROVE' }).expect(200);
    const after = (await http().get('/finance/spends').set('Cookie', head).expect(200)).body;
    expect(after.items.map((x: { id: string }) => x.id)).toEqual([s.id]);
    expect(after.chips.approval.count).toBe(0);
  });

  it('refuses the same invoice twice for one payee', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'Chi phí hoạt động', '1000');
    await draft(p.clerk, { planLineId: line.id, amount: '100', invoiceNo: 'HD-7' }).expect(201);
    await draft(p.clerk, { planLineId: line.id, amount: '100', invoiceNo: 'HD-7' }).expect(409);
  });
});
