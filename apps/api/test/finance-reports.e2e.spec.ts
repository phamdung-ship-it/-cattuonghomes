import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const from = addDays(today, -10);

describe('finance reports of the Khối app menu (FIN-16A, FIN-22, FIN-23, FIN-24)', () => {
  it('keeps actual balances and rolls each bank account through receipts and payments', async () => {
    const { user, cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);

    await http().post('/finance/cash/balances').set('Cookie', staff).send({ on: addDays(today, -20), account: 'BIDV 1', amount: '1000' }).expect(403);
    await http().post('/finance/cash/balances').set('Cookie', chief).send({ on: addDays(today, -20), account: 'BIDV 1', amount: '1000' }).expect(201);
    const typo = (await http().post('/finance/cash/balances').set('Cookie', chief).send({ on: addDays(today, -15), account: 'VCB 2', amount: '7' }).expect(201)).body;
    await http().patch(`/finance/cash/balances/${typo.id}`).set('Cookie', chief).send({ account: 'BIDV 1', on: addDays(today, -20) }).expect(409);
    await http().patch(`/finance/cash/balances/${typo.id}`).set('Cookie', chief).send({ amount: '500' }).expect(200);
    const page = (await http().get('/finance/cash/balances?q=vcb').set('Cookie', chief).expect(200)).body;
    expect(page).toMatchObject({ total: 1, canEdit: true, items: [{ account: 'VCB 2', amount: '500' }] });
    await http().get('/finance/cash/balances').set('Cookie', staff).expect(403);

    const spend = await ctx.prisma.spendRequest.create({ data: { code: 'DNC-9', kind: 'EXPENSE', payee: 'NCC A', purpose: 'Văn phòng phẩm', amount: '300', dueOn: new Date(today), status: 'PAID', createdById: user.id, search: 'dnc-9' } });
    await ctx.prisma.spendPayment.create({ data: { requestId: spend.id, paidOn: new Date(addDays(today, -12)), amount: '100', account: 'BIDV 1', voucherNo: 'UNC-1', createdById: user.id } });
    await ctx.prisma.spendPayment.create({ data: { requestId: spend.id, paidOn: new Date(addDays(today, -2)), amount: '200', account: 'BIDV 1', voucherNo: 'UNC-2', createdById: user.id } });
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-9', kind: 'OTHER', amount: '50', paidOn: new Date(addDays(today, -1)), account: 'BIDV 1', note: 'Thu khác', createdById: user.id } });

    const bank = (await http().get(`/finance/cash/bank-balances?from=${from}&to=${today}`).set('Cookie', chief).expect(200)).body;
    expect(bank.rows.find((r: { account: string }) => r.account === 'BIDV 1')).toMatchObject({ opening: '900', inflow: '50', outflow: '200', closing: '750' });
    expect(bank.totals).toMatchObject({ opening: '1400', closing: '1250' });

    const journal = (await http().get(`/finance/cash/journal?from=${from}&to=${today}`).set('Cookie', chief).expect(200)).body;
    expect(journal.rows.map((r: { kind: string; voucher: string }) => [r.kind, r.voucher])).toEqual([['OUT', 'UNC-2'], ['IN', 'PT-9']]);
    expect(journal.totals).toEqual({ inflow: '50', outflow: '200', net: '-150', count: 2 });

    await http().delete(`/finance/cash/balances/${typo.id}`).set('Cookie', staff).expect(403);
    await http().delete(`/finance/cash/balances/${typo.id}`).set('Cookie', chief).expect(200);
    await http().delete(`/finance/cash/balances/${typo.id}`).set('Cookie', chief).expect(404);
  });

  it('sums short and term loans per bank over a window', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const limit = (await http().post('/finance/loans/limits').set('Cookie', chief).send({ bank: 'BIDV', number: 'HM-9', total: '1000', initialDrawn: '100' }).expect(201)).body;
    const tx = (b: object) => http().post('/finance/loans/transactions').set('Cookie', chief).send({ limitId: limit.id, ...b }).expect(201);
    await tx({ kind: 'DRAW', on: addDays(today, -30), receiptNo: 'KU1', amount: '200', dueOn: addDays(today, 30) });
    await tx({ kind: 'DRAW', on: addDays(today, -5), receiptNo: 'KU2', amount: '300', dueOn: addDays(today, 30) });
    await tx({ kind: 'REPAY', on: addDays(today, -3), receiptNo: 'KU1', amount: '50' });
    const loan = (await http().post('/finance/loans/terms').set('Cookie', chief).send({ bank: 'VCB', number: 'TDH-9', credit: '900', principal: '600', drawnOn: addDays(today, -60), installments: [{ no: 1, dueOn: addDays(today, -4), principal: '200' }, { no: 2, dueOn: addDays(today, 40), principal: '400' }] }).expect(201)).body;
    const terms = (await http().get('/finance/loans/terms').set('Cookie', chief).expect(200)).body;
    const first = terms.items.find((t: { id: string }) => t.id === loan.id).installments[0];
    await http().post(`/finance/loans/installments/${first.id}/paid`).set('Cookie', chief).expect(201);

    const r = (await http().get(`/finance/loans/debt-summary?from=${from}&to=${today}`).set('Cookie', chief).expect(200)).body;
    expect(r.rows).toEqual([
      { bank: 'BIDV', opening: '300', borrowed: '300', repaid: '50', closing: '550' },
      { bank: 'VCB', opening: '600', borrowed: '0', repaid: '200', closing: '400' },
    ]);
    expect(r.totals).toEqual({ opening: '900', borrowed: '300', repaid: '250', closing: '950' });
  });

  it('submits, controls and approves spend requests in bulk through the same rules as one at a time (FIN-06)', async () => {
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
    await ctx.prisma.legalEntity.create({ data: { code: 'PN1', name: 'Công ty A', search: 'cong ty a' } });
    const line = await ctx.prisma.budgetLine.create({ data: { scope: 'OPERATING', fiscalYear: 2026, departmentCode: 'PMO', category: 'Pháp lý', name: 'Lệ phí', amount: '50000000', approvedAt: new Date() } });
    const mk = (kind: string, purpose: string) => http().post('/finance/spends').set('Cookie', staff).send({ kind, entityCode: 'PN1', budgetLineId: line.id, payee: 'Người nhận', purpose, amount: '1000000', dueOn: today }).expect(201).then((r) => r.body);
    const adv = await mk('ADVANCE', 'Lệ phí nộp hồ sơ');
    const exp = await mk('EXPENSE', 'Văn phòng phẩm');

    // An expense without papers is reported back, not forced through.
    const sent = (await http().post('/finance/spends/bulk').set('Cookie', staff).send({ action: 'SUBMIT', ids: [adv.id, exp.id] }).expect(200)).body;
    expect(sent.done).toEqual([adv.code]);
    expect(sent.skipped).toEqual([{ code: exp.code, reason: expect.stringContaining('chứng từ') }]);
    await http().post('/finance/spends/bulk').set('Cookie', staff).send({ action: 'SUBMIT', ids: [] }).expect(400);
    // Sent on its own after the warning, it goes through; the papers follow.
    expect((await http().post(`/finance/spends/${exp.id}/submit`).set('Cookie', staff).send({ withoutPapers: true }).expect(201)).body.status).toBe('IN_APPROVAL');
    // L23: the list narrows to one legal entity.
    expect((await http().get('/finance/spends?entity=PN1').set('Cookie', staff).expect(200)).body.items).toHaveLength(2);
    expect((await http().get('/finance/spends?entity=XX').set('Cookie', staff).expect(200)).body.items).toHaveLength(0);

    // The preparer cannot sign their own; each step goes only with the action that matches it, by its seat.
    const request = (await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: adv.id } })).approvalRequestId!;
    const steps = await ctx.prisma.approvalStep.findMany({ where: { requestId: request }, orderBy: { order: 'asc' } });
    expect(steps.length).toBeGreaterThan(0);
    for (const [i, step] of steps.entries()) {
      const right = step.check ? 'CONTROL' : 'APPROVE';
      const wrong = step.check ? 'APPROVE' : 'CONTROL';
      const { cookie } = await signInAs(`ky${i}`, [step.positionCode]);
      expect((await http().post('/finance/spends/bulk').set('Cookie', staff).send({ action: right, ids: [adv.id] }).expect(200)).body.done).toEqual([]);
      expect((await http().post('/finance/spends/bulk').set('Cookie', cookie).send({ action: wrong, ids: [adv.id] }).expect(200)).body.done).toEqual([]);
      expect((await http().post('/finance/spends/bulk').set('Cookie', cookie).send({ action: right, ids: [adv.id] }).expect(200)).body.done).toEqual([adv.code]);
    }
    expect((await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: adv.id } })).status).toBe('APPROVED');
  });

  it('links a typed balance to the registered account and reports it under its legal entity and bank (FIN-16A, FIN-24)', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    await ctx.prisma.legalEntity.create({ data: { code: 'PN1', name: 'Công ty A', search: 'cong ty a' } });
    await ctx.prisma.project.create({ data: { code: '08', name: 'Dự án 08', search: 'du an 08', investorCode: 'PN1' } });
    const acc = await ctx.prisma.projectAccount.create({ data: { projectCode: '08', owner: 'Công ty A', bank: 'BIDV', number: '1251 0000 8899' } });

    const typed = (await http().post('/finance/cash/balances').set('Cookie', chief).send({ on: addDays(today, -40), account: 'BIDV 125100008899 – CN Bắc Ninh', amount: '700' }).expect(201)).body;
    expect(typed.accountId).toBe(acc.id);
    const picked = (await http().post('/finance/cash/balances').set('Cookie', chief).send({ on: addDays(today, -5), accountId: acc.id, amount: '900' }).expect(201)).body;
    expect(picked).toMatchObject({ account: 'BIDV 1251 0000 8899', accountId: acc.id });
    await http().post('/finance/cash/balances').set('Cookie', chief).send({ on: today, amount: '1' }).expect(400);

    // Both spellings are one account in the report, under the project's investor.
    const bank = (await http().get(`/finance/cash/bank-balances?from=${from}&to=${today}`).set('Cookie', chief).expect(200)).body;
    expect(bank.rows).toEqual([expect.objectContaining({ account: '1251 0000 8899', bank: 'BIDV', entity: { code: 'PN1', name: 'Công ty A' }, opening: '700', closing: '900' })]);

    const grid = (await http().get('/finance/cash/balance-grid').set('Cookie', chief).expect(200)).body;
    expect(grid.months).toHaveLength(12);
    expect(grid.rows.map((r: { code: string }) => r.code)).toEqual(['PN1']);

    // An internal transfer moves both accounts on each move, as HTQT counts it.
    const other = await ctx.prisma.projectAccount.create({ data: { projectCode: '08', owner: 'Công ty A', bank: 'Vietinbank', number: '1116 5382 3456' } });
    const t = await ctx.prisma.intercompanyTransfer.create({ data: { code: 'GDNB-T1', fromEntityCode: 'PN1', toEntityCode: 'PN1', fromAccountId: acc.id, toAccountId: other.id, month: today.slice(0, 7), amount: 300, scope: 'ACCOUNT' } });
    await ctx.prisma.intercompanyMove.createMany({ data: [{ transferId: t.id, on: new Date(addDays(today, -2)), amount: 100 }, { transferId: t.id, on: new Date(today), amount: 200 }] });
    const after = (await http().get(`/finance/cash/bank-balances?from=${from}&to=${today}`).set('Cookie', chief).expect(200)).body.rows;
    expect(after).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: '1251 0000 8899', outflow: '300', closing: '600' }),
      expect.objectContaining({ account: '1116 5382 3456', inflow: '300', closing: '300' }),
    ]));

    // A company whose books are kept elsewhere only shows up as the other end of a transfer: no balance of its own.
    await ctx.prisma.legalEntity.create({ data: { code: 'PN2', name: 'Công ty ngoài Khối', search: 'cong ty ngoai khoi' } });
    const outside = await ctx.prisma.projectAccount.create({ data: { entityCode: 'PN2', owner: 'Công ty ngoài Khối', bank: 'BIDV', number: '9999 0000 1111' } });
    await ctx.prisma.intercompanyTransfer.update({ where: { id: t.id }, data: { toAccountId: outside.id } });
    const without = (await http().get(`/finance/cash/bank-balances?from=${from}&to=${today}`).set('Cookie', chief).expect(200)).body.rows;
    expect(without.map((r: { account: string }) => r.account)).not.toContain('9999 0000 1111');
  });
});
