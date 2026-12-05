import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const month = today.slice(0, 7);

describe('loans, guarantees and the payer screens (FI-05, FIN-08, FIN-15B, BC6)', () => {
  it('keeps credit lines, receipts and term schedules, and puts what falls due in the report, the daily plan and cash', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);

    await http().post('/finance/loans/limits').set('Cookie', staff).send({ bank: 'BIDV', number: 'HM-01', total: '1000' }).expect(403);
    const limit = (await http().post('/finance/loans/limits').set('Cookie', chief).send({ bank: 'BIDV', number: 'HM-01', total: '1000', initialDrawn: '100' }).expect(201)).body;
    await http().post('/finance/loans/limits').set('Cookie', chief).send({ bank: 'VCB', number: 'HM-01', total: '5' }).expect(409);

    // A drawdown needs a due day and stays within the line; a repayment closes the receipt it names.
    const tx = (b: object) => http().post('/finance/loans/transactions').set('Cookie', chief).send({ limitId: limit.id, on: today, ...b });
    await tx({ kind: 'DRAW', receiptNo: 'KU1', amount: '300' }).expect(400);
    await tx({ kind: 'DRAW', receiptNo: 'KU1', amount: '300', dueOn: addDays(today, 5), rate: '7.5' }).expect(201);
    await tx({ kind: 'DRAW', receiptNo: 'KU2', amount: '700', dueOn: addDays(today, 60) }).expect(409);
    await tx({ kind: 'REPAY', receiptNo: 'KU1', amount: '400' }).expect(400);
    await tx({ kind: 'REPAY', receiptNo: 'KU1', amount: '100', interest: '2' }).expect(201);
    const limits = (await http().get('/finance/loans/limits').set('Cookie', chief).expect(200)).body;
    expect(limits.items[0]).toMatchObject({ drawn: '300', left: '700' });
    const txs = (await http().get('/finance/loans/transactions').set('Cookie', chief).expect(200)).body;
    expect(txs.totals).toMatchObject({ opening: '100', drawn: '300', repaid: '100', closing: '300' });

    // A term loan needs a schedule that pays something each period, principal within the credit.
    const term = { bank: 'VCB', number: 'TDH-01', credit: '1000', principal: '900', rate: '9', drawnOn: addDays(today, -40) };
    await http().post('/finance/loans/terms').set('Cookie', chief).send({ ...term, installments: [] }).expect(400);
    await http().post('/finance/loans/terms').set('Cookie', chief).send({ ...term, principal: '2000', installments: [{ no: 1, dueOn: today, principal: '1' }] }).expect(400);
    const loan = (await http().post('/finance/loans/terms').set('Cookie', chief).send({ ...term, installments: [{ no: 1, dueOn: addDays(today, -3), principal: '300', interest: '20' }, { no: 2, dueOn: addDays(today, 20), principal: '600', interest: '10' }] }).expect(201)).body;
    const terms = (await http().get('/finance/loans/terms').set('Cookie', chief).expect(200)).body;
    expect(terms.totals).toMatchObject({ scheduled: '900', left: '900' });

    const schedule = (await http().get(`/finance/loans/schedule?from=${today}&to=${addDays(today, 30)}`).set('Cookie', chief).expect(200)).body;
    expect(schedule.rows.map((r: { contract: string; state: string; principal: string }) => [r.contract, r.state, r.principal])).toEqual([['TDH-01', 'overdue', '300'], ['HM-01', 'd7', '200'], ['TDH-01', 'd30', '600']]);
    expect(schedule.totals).toMatchObject({ principal: '800', count: 2, overdue: '300' });

    const daily = (await http().get(`/finance/daily?from=${today}&to=${addDays(today, 30)}`).set('Cookie', chief).expect(200)).body;
    const loans = daily.rows.find((r: { key: string }) => r.key === 'LOAN');
    expect(loans.cells[today]).toBe('320');
    expect(daily.items.find((i: { carried: string | null }) => i.carried)).toMatchObject({ on: today, carried: addDays(today, -3) });

    const cash = (await http().get('/finance/cash').set('Cookie', chief).expect(200)).body;
    expect(cash.rows.reduce((s: bigint, r: { loans: string }) => s + BigInt(r.loans), 0n) > 0n).toBe(true);

    // Paying a period off takes it out of what is owed; a schedule with a paid period cannot be replaced.
    const first = terms.items[0].installments[0];
    await http().post(`/finance/loans/installments/${first.id}/paid`).set('Cookie', chief).expect(201);
    await http().patch(`/finance/loans/terms/${loan.id}`).set('Cookie', chief).send({ installments: [{ no: 1, dueOn: today, principal: '900' }] }).expect(409);
    expect((await http().get('/finance/loans/terms').set('Cookie', chief).expect(200)).body.totals.left).toBe('600');

    // FI-05: the finance chief is told a week ahead of a repayment.
    await ctx.app.get(DeadlineReminders).run();
    const told = await ctx.prisma.notification.findMany({ where: { title: { contains: 'Trả nợ vay' } } });
    expect(told.some((n) => n.title.includes('KU1'))).toBe(true);
  });

  it('tracks guarantees to expiry and pays approved requests from the payer screen', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { user: clerkUser, cookie: clerk } = await signInAs('ktt2', ['HOME-FIN-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });

    const g = { kind: 'PERFORMANCE', bank: 'BIDV', party: 'Nhà thầu A', amount: '500' };
    await http().post('/finance/guarantees').set('Cookie', chief).send({ ...g, number: 'BL-1', expiresOn: addDays(today, 10) }).expect(201);
    await http().post('/finance/guarantees').set('Cookie', chief).send({ ...g, number: 'BL-1', expiresOn: addDays(today, 10) }).expect(400);
    await http().post('/finance/guarantees').set('Cookie', chief).send({ ...g, number: 'BL-2', expiresOn: addDays(today, -1) }).expect(201);
    await http().post('/finance/guarantees').set('Cookie', chief).send({ ...g, number: 'BL-3', expiresOn: addDays(today, 200) }).expect(201);
    const gs = (await http().get('/finance/guarantees').set('Cookie', chief).expect(200)).body;
    expect(gs.items.map((x: { number: string; state: string }) => [x.number, x.state])).toEqual([['BL-2', 'expired'], ['BL-1', 'soon'], ['BL-3', 'active']]);
    expect(gs.totals).toMatchObject({ active: '1500', soonCount: 1, expiredCount: 1 });
    await ctx.app.get(DeadlineReminders).run();
    expect(await ctx.prisma.notification.count({ where: { title: { contains: 'BL-1' } } })).toBeGreaterThan(0);

    // Requests approved earlier and this month show to the payer; the status cards count them.
    const mk = (code: string, dueOn: string, status: 'APPROVED' | 'DRAFT' | 'IN_APPROVAL', amount = '1000') => ctx.prisma.spendRequest.create({ data: { code, kind: 'EXPENSE', projectCode: '08', payee: 'NCC', purpose: code, amount, dueOn: new Date(dueOn), status, createdById: clerkUser.id, search: code.toLowerCase() } });
    const old = await mk('DNC-1', addDays(today, -45), 'APPROVED');
    await mk('DNC-2', today, 'APPROVED', '400');
    await mk('DNC-3', today, 'DRAFT');
    await mk('DNC-4', today, 'IN_APPROVAL');
    const list = (await http().get('/finance/spends?chip=payable').set('Cookie', clerk).expect(200)).body;
    expect(list.total).toBe(2);
    expect(list.chips).toMatchObject({ draft: { count: 1 }, approval: { count: 1 }, payable: { count: 2, amount: '1400' } });
    expect(list.totals).toEqual({ amount: '1400', paid: '0' });
    expect((await http().get(`/finance/spends?month=${month}`).set('Cookie', clerk).expect(200)).body.total).toBe(3);

    const payouts = (await http().get(`/finance/payouts?month=${month}`).set('Cookie', clerk).expect(200)).body;
    expect(payouts.items.map((i: { code: string; carried: boolean }) => [i.code, i.carried])).toEqual([['DNC-2', false], ['DNC-1', true]]); // newest first: today's request is on top, not after months of carry-over (L40)
    await http().post(`/finance/spends/${old.id}/pay`).set('Cookie', clerk).send({ paidOn: today, amount: '600', account: 'BIDV 1234' }).expect(201);
    const after = (await http().get(`/finance/payouts?month=${month}`).set('Cookie', clerk).expect(200)).body;
    expect(after.vouchers[0]).toMatchObject({ code: 'DNC-1', amount: '600', account: 'BIDV 1234' });

    // BC6: what is still owed, aged from its due day.
    const aging = (await http().get('/finance/debts/aging').set('Cookie', clerk).expect(200)).body;
    expect(aging.buckets).toMatchObject({ d60: '400', current: '400' });
    expect(aging).toMatchObject({ total: '800', overdue: '400' });

    // A payment entered by mistake is undone and the request is payable again.
    await http().delete(`/finance/payouts/${after.vouchers[0].id}`).set('Cookie', chief).expect(403);
    await http().delete(`/finance/payouts/${after.vouchers[0].id}`).set('Cookie', clerk).expect(200);
    expect(await ctx.prisma.spendRequest.findUnique({ where: { id: old.id } })).toMatchObject({ status: 'APPROVED' });
  });

  it('shows where a budget line stands before and after a request', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const line = await ctx.prisma.budgetLine.create({ data: { scope: 'OPERATING', fiscalYear: 2026, departmentCode: null, category: 'Pháp lý', name: 'Lệ phí', amount: '1000', approvedAt: new Date() } });
    const check = (await http().get(`/finance/spends/budget-check?line=${line.id}&amount=850`).set('Cookie', chief).expect(200)).body;
    expect(check).toMatchObject({ amount: '1000', used: '0', left: '1000', after: '150', state: 'warn' });
    expect((await http().get(`/finance/spends/budget-check?line=${line.id}&amount=1200`).set('Cookie', chief).expect(200)).body.state).toBe('over');
  });
});
