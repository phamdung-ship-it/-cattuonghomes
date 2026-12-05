import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const month = today.slice(0, 7);

async function setup() {
  const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
  const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
  const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
  const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
  await ctx.prisma.legalEntity.createMany({ data: [{ code: 'PN1', name: 'Công ty A', search: 'cong ty a' }, { code: 'PN2', name: 'Công ty B', search: 'cong ty b' }] });
  await ctx.prisma.project.createMany({ data: [{ code: 'P1', name: 'Dự án A', investorCode: 'PN1', search: 'p1' }, { code: 'P2', name: 'Dự án B', investorCode: 'PN2', search: 'p2' }] });
  const a1 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P1', owner: 'Công ty A', bank: 'BIDV', number: '111' } });
  const a1b = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P1', owner: 'Công ty A', bank: 'VCB', number: '112' } });
  const a2 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P2', owner: 'Công ty B', bank: 'BIDV', number: '222' } });
  return { clerk, chief, boss, staff, a1, a1b, a2 };
}

/** One approved line of the month's plan, through submit, control and approval as a user does it. */
async function approvedLine(p: { clerk: string; chief: string; boss: string }, direction: 'IN' | 'OUT', category: string, amount: string) {
  const line = (await http().post('/finance/plans').set('Cookie', p.clerk).send({ direction, month, entityCode: 'PN1', category, counterparty: 'Đối tác A', note: category, amount }).expect(201)).body;
  await http().post('/finance/plans/submit').set('Cookie', p.clerk).send({ direction, month }).expect(201);
  await http().post('/finance/plans/decide').set('Cookie', p.chief).send({ direction, month, action: 'CONTROL' }).expect(200);
  await http().post('/finance/plans/decide').set('Cookie', p.boss).send({ direction, month, action: 'APPROVE' }).expect(200);
  return line as { id: string };
}

describe('a bank account of a legal entity with no project of its own', () => {
  it('is offered for that entity, so a Khối company that is no investor can receive money', async () => {
    const p = await setup();
    await ctx.prisma.legalEntity.create({ data: { code: 'PN3', name: 'Công ty C', search: 'cong ty c' } });
    const own = await ctx.prisma.projectAccount.create({ data: { entityCode: 'PN3', owner: 'PN3 – Công ty C', bank: 'ACB', number: '333' } });
    const opts = (await http().get('/finance/receipts/options').set('Cookie', p.clerk).expect(200)).body;
    expect(opts.accounts).toEqual(expect.arrayContaining([{ id: own.id, label: 'ACB 333', entityCode: 'PN3' }, expect.objectContaining({ id: p.a1.id, entityCode: 'PN1' })]));
  });
});

describe('what a finance user does day to day (FIN-05, FIN-06, FIN-08, FIN-09, FIN-10, FIN-19)', () => {
  it('returns a whole month of plans to the planner, who fixes and sends it again', async () => {
    const { clerk, chief } = await setup();
    const line = (await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, entityCode: 'PN1', projectCode: 'P1', category: 'Thuế', amount: '100' }).expect(201)).body;
    await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'OUT', month }).expect(201);
    expect((await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'RETURN', note: 'Sai số' }).expect(200)).body.done).toHaveLength(1);
    const list = (await http().get(`/finance/plans?direction=OUT&month=${month}`).set('Cookie', chief).expect(200)).body;
    expect(list.counts).toMatchObject({ REJECTED: 1, CONTROL: 0 });
    expect(list.items[0]).toMatchObject({ projectCode: 'P1' });
    await http().patch(`/finance/plans/${line.id}`).set('Cookie', clerk).send({ amount: '90' }).expect(200);
    await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'OUT', month }).expect(201);
    await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'RETURN' }).expect(200);
  });

  it('raises a spend request from a plan line, asks a reason past it, and pays it from a named account', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'OUT', 'Chi phí hoạt động', '1000');
    const options = (await http().get('/finance/spends/options').set('Cookie', p.clerk).expect(200)).body;
    expect(options.planLines).toEqual([expect.objectContaining({ id: line.id, category: 'Chi phí hoạt động', left: '1000' })]);

    const draft = (b: object) => http().post('/finance/spends').set('Cookie', p.clerk).send({ kind: 'ADVANCE', planLineId: line.id, payee: 'Nhà cung cấp A', purpose: 'Văn phòng phẩm', dueOn: today, ...b });
    const within = (await draft({ amount: '600' }).expect(201)).body;
    expect(within.planLineId).toBe(line.id);
    await http().post(`/finance/spends/${within.id}/submit`).set('Cookie', p.clerk).send({}).expect(201);
    expect((await http().get('/finance/spends/options').set('Cookie', p.clerk).expect(200)).body.planLines[0].left).toBe('400');

    // Past what the line still allows, the request is refused on save, as HTQT refused it: the plan is raised first.
    await ctx.prisma.spendRequest.update({ where: { id: within.id }, data: { kind: 'EXPENSE', status: 'APPROVED' } });
    expect((await draft({ amount: '500' }).expect(400)).body.message).toContain('Vượt khoản kế hoạch');
    // A draft holds its share too, so a second draft cannot take the same money (QA 02/12).
    const held = (await draft({ amount: '300' }).expect(201)).body;
    expect((await http().get('/finance/spends/options').set('Cookie', p.clerk).expect(200)).body.planLines[0]).toMatchObject({ used: '900', left: '100' });
    await draft({ amount: '200' }).expect(400);
    await http().patch(`/finance/spends/${held.id}`).set('Cookie', p.clerk).send({ amount: '500' }).expect(400);

    // «Tài khoản chi» is required.
    await http().post(`/finance/spends/${within.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '600' }).expect(400);
    await http().post(`/finance/spends/${within.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '600', account: 'BIDV 111' }).expect(201);
    const exec = (await http().get(`/finance/plans/execution?month=${month}`).set('Cookie', p.chief).expect(200)).body;
    expect(exec.outflow.find((r: { group: string }) => r.group === 'Chi phí hoạt động')).toMatchObject({ actual: '600' });
  });

  it('repays a loan only against its contract, and writes the repayment on the credit line', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'OUT', 'Trả nợ vay', '1000');
    const limit = await ctx.prisma.creditLimit.create({ data: { entityCode: 'PN1', bank: 'BIDV', number: 'HM-1', total: '5000', loans: { create: { kind: 'DRAW', on: new Date(today), receiptNo: 'KU-1', amount: '800', dueOn: new Date(today) } } } });
    const s = (await http().post('/finance/spends').set('Cookie', p.clerk).send({ kind: 'ADVANCE', planLineId: line.id, payee: 'BIDV', purpose: 'Trả gốc', amount: '500', dueOn: today }).expect(201)).body;
    await ctx.prisma.spendRequest.update({ where: { id: s.id }, data: { status: 'APPROVED' } });
    const pay = (b: object) => http().post(`/finance/spends/${s.id}/pay`).set('Cookie', p.clerk).send({ paidOn: today, amount: '500', account: 'BIDV 111', ...b });
    await pay({}).expect(400);
    await pay({ creditLimitId: limit.id }).expect(400);
    await pay({ creditLimitId: limit.id, drawdownNo: 'KU-9' }).expect(400);
    await pay({ creditLimitId: limit.id, drawdownNo: 'KU-1' }).expect(201);
    expect(await ctx.prisma.loanTransaction.count({ where: { limitId: limit.id, kind: 'REPAY', receiptNo: 'KU-1' } })).toBe(1);
    const voucher = await ctx.prisma.spendPayment.findFirstOrThrow({ where: { requestId: s.id } });
    await http().delete(`/finance/payouts/${voucher.id}`).set('Cookie', p.clerk).expect(200);
    expect(await ctx.prisma.loanTransaction.count({ where: { limitId: limit.id, kind: 'REPAY' } })).toBe(0);
  });

  it('records money received against the receipts plan or by hand, into an account of the entity', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'IN', 'Thu khác', '1000');
    const r = (b: object) => http().post('/finance/receipts').set('Cookie', p.clerk).send({ receivedOn: today, accountId: p.a1.id, amount: '400', content: 'Thu tiền thuê', ...b });
    await http().post('/finance/receipts').set('Cookie', p.staff).send({ receivedOn: today, accountId: p.a1.id, amount: '1', planLineId: line.id }).expect(403);
    await r({ planLineId: line.id, accountId: p.a2.id }).expect(400);
    await r({ planLineId: line.id, amount: '1001' }).expect(400);
    const first = (await r({ planLineId: line.id }).expect(201)).body;
    expect(first).toMatchObject({ entityCode: 'PN1', category: 'Thu khác', counterparty: 'Đối tác A', account: 'BIDV 111' });
    const opts = (await http().get('/finance/receipts/options').set('Cookie', p.clerk).expect(200)).body;
    expect(opts.lines).toEqual([expect.objectContaining({ id: line.id, left: '600' })]);

    // By hand: the legal entity and the receipts group are picked; no account, no receipt.
    await r({ entityCode: 'PN1', category: 'Thu khác', accountId: undefined }).expect(400);
    await r({ entityCode: 'PN1', category: 'Không có' }).expect(400);
    await r({ entityCode: 'PN1', category: 'Thu khác', amount: '100' }).expect(201);

    // A loan received needs its contract, the receipt number and the day it falls due; it goes on the credit line too.
    const limit = await ctx.prisma.creditLimit.create({ data: { entityCode: 'PN1', bank: 'BIDV', number: 'HM-1', total: '5000' } });
    const loan = (b: object) => r({ entityCode: 'PN1', category: 'Giải ngân vay', amount: '700', counterparty: 'BIDV', ...b });
    await loan({}).expect(400);
    await loan({ creditLimitId: limit.id, drawdownNo: 'KU-1' }).expect(400);
    const drawn = (await loan({ creditLimitId: limit.id, drawdownNo: 'KU-1', loanDueOn: today }).expect(201)).body;
    expect(await ctx.prisma.loanTransaction.count({ where: { limitId: limit.id, kind: 'DRAW', receiptNo: 'KU-1' } })).toBe(1);

    const list = (await http().get(`/finance/receipts?month=${month}`).set('Cookie', p.chief).expect(200)).body;
    expect(list).toMatchObject({ total: 3, sum: '1200' });
    const exec = (await http().get(`/finance/plans/execution?month=${month}`).set('Cookie', p.chief).expect(200)).body;
    expect(exec.inflow.find((x: { group: string }) => x.group === 'Thu khác')).toMatchObject({ actual: '500' });
    expect(exec.inflow.find((x: { group: string }) => x.group === 'Giải ngân vay')).toMatchObject({ actual: '700' });
    const journal = (await http().get(`/finance/cash/journal?from=${month}-01&to=${today}`).set('Cookie', p.chief).expect(200)).body;
    expect(journal.totals.inflow).toBe('1200');

    await http().delete(`/finance/receipts/${drawn.id}`).set('Cookie', p.clerk).expect(200);
    expect(await ctx.prisma.loanTransaction.count({ where: { limitId: limit.id } })).toBe(0);
  });

  it('moves money inside the Khối, with the Group, or between two accounts of one company, accounts required', async () => {
    const p = await setup();
    const t = (b: object) => http().post('/finance/intercompany').set('Cookie', p.clerk).send({ month, amount: '1000', content: 'Điều chuyển', ...b });
    await t({ fromEntityCode: 'PN1', toEntityCode: 'PN2', fromAccountId: p.a1.id }).expect(400);
    await t({ fromEntityCode: 'PN1', toEntityCode: 'PN2', fromAccountId: p.a1.id, toAccountId: p.a1b.id }).expect(400);
    expect((await t({ fromEntityCode: 'PN1', toEntityCode: 'PN2', fromAccountId: p.a1.id, toAccountId: p.a2.id }).expect(201)).body.scope).toBe('BLOCK');
    await t({ scope: 'ACCOUNT', fromEntityCode: 'PN1', toEntityCode: 'PN2', fromAccountId: p.a1.id, toAccountId: p.a2.id }).expect(400);
    await t({ scope: 'ACCOUNT', fromEntityCode: 'PN1', toEntityCode: 'PN1', fromAccountId: p.a1.id, toAccountId: p.a1.id }).expect(400);
    await t({ scope: 'ACCOUNT', fromEntityCode: 'PN1', toEntityCode: 'PN1', fromAccountId: p.a1.id, toAccountId: p.a1b.id }).expect(201);
    // A company of the Group outside the Khối has no account here; only its side may go without one.
    await ctx.prisma.legalEntity.create({ data: { code: 'TD', name: 'Tập đoàn', search: 'tap doan' } });
    await t({ scope: 'GROUP', fromEntityCode: 'PN1', toEntityCode: 'TD' }).expect(400);
    await t({ scope: 'GROUP', fromEntityCode: 'PN1', toEntityCode: 'TD', fromAccountId: p.a1.id }).expect(201);
  });

  it('names the legal entity of every spend request: from the plan line, the project, or picked', async () => {
    const p = await setup();
    const line = await approvedLine(p, 'OUT', 'Chi phí hoạt động', '1000');
    const make = (b: object) => http().post('/finance/spends').set('Cookie', p.clerk).send({ kind: 'ADVANCE', payee: 'Nhà cung cấp', purpose: 'Chi chung', amount: '100', dueOn: today, ...b });
    await make({}).expect(400);
    await make({ entityCode: 'NOPE' }).expect(400);
    expect((await make({ entityCode: 'PN2' }).expect(201)).body.entityCode).toBe('PN2');
    await ctx.prisma.spendRequest.updateMany({ data: { status: 'CANCELLED' } });
    expect((await make({ planLineId: line.id, entityCode: 'PN2' }).expect(201)).body.entityCode).toBe('PN1');
    await ctx.prisma.spendRequest.updateMany({ data: { status: 'CANCELLED' } });
    expect((await make({ projectCode: 'P2' }).expect(201)).body.entityCode).toBe('PN2');
    expect((await http().get('/finance/spends/options?project=P2').set('Cookie', p.clerk).expect(200)).body.projectEntity).toBe('PN2');
    const list = (await http().get('/finance/spends').set('Cookie', p.chief).expect(200)).body;
    expect(list.items.map((x: { entity: string }) => x.entity).sort()).toEqual(['Công ty A', 'Công ty B', 'Công ty B']);
  });

  it('keeps savings books by legal entity', async () => {
    const { clerk, chief, staff } = await setup();
    const b = { entityCode: 'PN1', bookNo: 'STK-1', bank: 'BIDV', depositOn: '2026-01-05', maturesOn: '2026-07-05', amount: '1000000', rate: '5.2' };
    await http().post('/finance/savings').set('Cookie', staff).send(b).expect(403);
    await http().post('/finance/savings').set('Cookie', clerk).send({ ...b, maturesOn: '2025-12-31' }).expect(400);
    const book = (await http().post('/finance/savings').set('Cookie', clerk).send(b).expect(201)).body;
    await http().post('/finance/savings').set('Cookie', clerk).send(b).expect(409);
    await http().patch(`/finance/savings/${book.id}`).set('Cookie', clerk).send({ settledOn: '2026-07-05' }).expect(200);
    const list = (await http().get('/finance/savings').set('Cookie', chief).expect(200)).body;
    expect(list.items).toEqual([expect.objectContaining({ bookNo: 'STK-1', entityName: 'Công ty A', rate: '5.2', settledOn: '2026-07-05' })]);
    expect(list.open).toBe('0');
    await http().delete(`/finance/savings/${book.id}`).set('Cookie', clerk).expect(200);
  });
});
