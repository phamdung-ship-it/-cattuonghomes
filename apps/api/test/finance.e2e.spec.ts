import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const pdf = Buffer.from('%PDF-1.4 hoa don');

describe('project finance (Phụ lục H §7, Quy chế tài chính)', () => {
  beforeEach(async () => {
    await ctx.prisma.legalEntity.create({ data: { code: 'DHP', name: 'Đại Hưng Phát', search: 'dhp' } });
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat', investorCode: 'DHP' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G07', name: 'Hạ tầng', startMonth: 2, endMonth: 46 } });
  });

  async function approveAll(approval: string, people: string[]) {
    for (const cookie of people) await http().post(`/approvals/${approval}/approve`).set('Cookie', cookie).send({}).expect(200);
  }

  it('approves budget changes in one batch, checks spending against them and pays a contract claim', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: clerk } = await signInAs('ktt2', ['HOME-FIN-02']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);

    // FI-01: a new line waits as pending; nothing can be spent against it until BOD-01 approves.
    const line = (await http().post('/finance/budgets').set('Cookie', qs).send({ scope: 'PROJECT', projectCode: '08', lotCode: 'G07', name: 'Hạ tầng G07', amount: '1000000000' }).expect(201)).body;
    const op = (await http().post('/finance/budgets').set('Cookie', chief).send({ scope: 'OPERATING', fiscalYear: 2026, departmentCode: 'PMO', category: 'Hành chính – văn phòng', name: 'Văn phòng phẩm', amount: '10000000', quarters: [40, 20, 20, 20] }).expect(201)).body;
    const legalLine = (await http().post('/finance/budgets').set('Cookie', chief).send({ scope: 'OPERATING', fiscalYear: 2026, departmentCode: 'PMO', category: 'Pháp lý', name: 'Lệ phí', amount: '5000000' }).expect(201)).body;
    await http().post('/finance/budgets/submit').set('Cookie', qs).send({ scope: 'PROJECT', project: '08', reason: 'Lập ngân sách G07' }).expect(201).then((r) => approveAll(r.body.approvalId, [chief, boss]));
    await http().post('/finance/budgets/submit').set('Cookie', qs).send({ scope: 'OPERATING', year: 2026, reason: 'Ngân sách năm' }).expect(201).then((r) => approveAll(r.body.approvalId, [chief, boss]));
    const budget = (await http().get('/finance/budgets?scope=PROJECT&project=08').set('Cookie', qs).expect(200)).body;
    expect(budget.rows[0]).toMatchObject({ amount: '1000000000', pendingAmount: null, committed: '0', state: 'ok' });
    await http().patch(`/finance/budgets/${line.id}`).set('Cookie', qs).send({ amount: '900000000' }).expect(400);

    // A signed contract commits the line of its lot (80% → warn).
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '08', lotCode: 'G07', number: 'HĐ-G07', name: 'Thi công hạ tầng', contractor: 'Nhà thầu A', value: '850000000', status: 'ACTIVE', signedOn: new Date(today) } });
    expect((await http().get('/finance/budgets?scope=PROJECT&project=08').set('Cookie', qs).expect(200)).body.rows[0]).toMatchObject({ committed: '850000000', state: 'warn' });

    // FI-02: an expense without papers asks first (L24 02/12: some invoices come after payment), and past the line it needs a reason and the over-budget rule.
    const exp = (await http().post('/finance/spends').set('Cookie', staff).send({ entityCode: 'DHP', kind: 'EXPENSE', budgetLineId: op.id, payee: 'Cửa hàng VPP', purpose: 'Mua giấy in', amount: '12000000', dueOn: today }).expect(201)).body;
    expect((await http().post(`/finance/spends/${exp.id}/submit`).set('Cookie', staff).send({}).expect(409)).body.noPapers).toBe(true);
    await http().post('/files').set('Cookie', staff).field('ownerType', 'spend').field('ownerId', exp.id).attach('file', pdf, 'hoa-don.pdf').expect(201);
    const over = await http().post(`/finance/spends/${exp.id}/submit`).set('Cookie', staff).send({}).expect(409);
    expect(over.body.message).toContain('Vượt ngân sách');
    const sent = (await http().post(`/finance/spends/${exp.id}/submit`).set('Cookie', staff).send({ overReason: 'Giá giấy tăng' }).expect(201)).body;
    expect(sent).toMatchObject({ status: 'IN_APPROVAL', overBudget: true });
    expect((await ctx.prisma.approvalRequest.findUnique({ where: { id: sent.approvalRequestId } }))!.ruleCode).toBe('OVER_BUDGET');
    await http().get(`/finance/spends/${exp.id}`).set('Cookie', qs).expect(200);
    await http().get(`/finance/spends/${exp.id}`).set('Cookie', (await signInAs('kd', ['HOME-SAL-02'])).cookie).expect(403);

    // Điều 18: a second advance waits until the first is settled.
    const adv = (await http().post('/finance/spends').set('Cookie', staff).send({ entityCode: 'DHP', kind: 'ADVANCE', budgetLineId: legalLine.id, payee: 'Trần Thu Hà', purpose: 'Lệ phí nộp hồ sơ', amount: '1000000', dueOn: today }).expect(201)).body;
    expect(adv.settleBy.slice(0, 10)).toBe(addDays(today, 30));
    const advSent = (await http().post(`/finance/spends/${adv.id}/submit`).set('Cookie', staff).send({}).expect(201)).body;
    const advSteps = await ctx.prisma.approvalStep.findMany({ where: { requestId: advSent.approvalRequestId }, orderBy: { order: 'asc' } });
    expect(advSteps.map((s) => s.positionCode)).toEqual(['HOME-FIN-02', 'HOME-IC-01', 'HOME-PMO-01']);
    await ctx.prisma.spendRequest.update({ where: { id: adv.id }, data: { status: 'APPROVED' } });
    const adv2 = (await http().post('/finance/spends').set('Cookie', staff).send({ entityCode: 'DHP', kind: 'ADVANCE', budgetLineId: legalLine.id, payee: 'Trần Thu Hà', purpose: 'Đi công tác', amount: '500000', dueOn: today }).expect(201)).body;
    expect((await http().post(`/finance/spends/${adv2.id}/submit`).set('Cookie', staff).send({}).expect(409)).body.message).toContain(adv.code);

    // Contract payment from the contract book: FIN-02 drafts it, paying moves the contract and the debt.
    await http().post('/finance/spends').set('Cookie', staff).send({ kind: 'CONTRACT_PAYMENT', contractId: contract.id, payee: 'x', purpose: 'x', amount: '1', dueOn: today }).expect(403);
    const pay = (await http().post('/finance/spends').set('Cookie', clerk).send({ kind: 'CONTRACT_PAYMENT', contractId: contract.id, payee: 'bỏ qua', purpose: 'Tạm ứng đợt 1', amount: '100000000', dueOn: today }).expect(201)).body;
    expect(pay).toMatchObject({ payee: 'Nhà thầu A', projectCode: '08' });
    const paySent = (await http().post(`/finance/spends/${pay.id}/submit`).set('Cookie', clerk).send({}).expect(201)).body;
    // UAT-01: what is already asked for counts, so a second request cannot take the contract past its value.
    const past = await http().post('/finance/spends').set('Cookie', clerk).send({ kind: 'CONTRACT_PAYMENT', contractId: contract.id, payee: 'x', purpose: 'Đợt 2', amount: '750000001', dueOn: today }).expect(400);
    expect(past.body.message).toContain('Vượt giá trị hợp đồng HĐ-G07');
    const rest = (await http().post('/finance/spends').set('Cookie', clerk).send({ kind: 'CONTRACT_PAYMENT', contractId: contract.id, payee: 'x', purpose: 'Đợt 2', amount: '750000000', dueOn: today }).expect(201)).body;
    await http().delete(`/finance/spends/${rest.id}`).set('Cookie', clerk).expect(200);
    const steps = await ctx.prisma.approvalStep.findMany({ where: { requestId: paySent.approvalRequestId }, orderBy: { order: 'asc' } });
    expect(steps.map((s) => s.positionCode)).toEqual(['HOME-PMO-04', 'HOME-FIN-01', 'HOME-BOD-01']);
    await approveAll(paySent.approvalRequestId, [qs, chief, boss]);
    expect((await http().get(`/finance/spends/${pay.id}`).set('Cookie', clerk).expect(200)).body).toMatchObject({ status: 'APPROVED', canPay: true });
    await http().post(`/finance/spends/${pay.id}/pay`).set('Cookie', clerk).send({ paidOn: today, amount: '200000000', account: 'BIDV 111' }).expect(400);
    await http().post(`/finance/spends/${pay.id}/pay`).set('Cookie', clerk).send({ paidOn: today, amount: '60000000', account: 'BIDV 111', voucherNo: 'UNC-01' }).expect(201);
    expect((await http().post(`/finance/spends/${pay.id}/pay`).set('Cookie', clerk).send({ paidOn: today, amount: '40000000', account: 'BIDV 111' }).expect(201)).body.status).toBe('PAID');
    expect((await ctx.prisma.contract.findUnique({ where: { id: contract.id } }))!.paid.toFixed(0)).toBe('100000000');

    // FI-07 / FI-04: the voucher goes out once; MISA's payable comes back and is set against the book.
    const vouchers = (await http().get('/finance/misa/vouchers').set('Cookie', clerk).expect(200)).body;
    expect(vouchers.map((v: { id: string }) => v.id)).toContain(pay.id);
    await http().get(`/finance/misa/vouchers.xlsx?ids=${pay.id}`).set('Cookie', clerk).expect(200);
    await http().post('/finance/misa/vouchers/mark').set('Cookie', clerk).send({ ids: [pay.id] }).expect(200);
    expect((await http().get('/finance/misa/vouchers').set('Cookie', clerk).expect(200)).body.some((v: { id: string }) => v.id === pay.id)).toBe(false);

    // Điều 4: 4% past its line with the amount under 300 million stays with BOD-01; past 5% it goes on to the group.
    const small = (await http().post('/finance/spends').set('Cookie', staff).send({ entityCode: 'DHP', kind: 'EXPENSE', budgetLineId: legalLine.id, payee: 'Văn phòng công chứng', purpose: 'Phí công chứng', amount: '4200000', dueOn: today }).expect(201)).body;
    await http().post('/files').set('Cookie', staff).field('ownerType', 'spend').field('ownerId', small.id).attach('file', pdf, 'hoa-don.pdf').expect(201);
    const smallSent = (await http().post(`/finance/spends/${small.id}/submit`).set('Cookie', staff).send({ overReason: 'Phí tăng' }).expect(201)).body;
    expect((await ctx.prisma.approvalStep.findMany({ where: { requestId: smallSent.approvalRequestId } })).map((x) => x.positionCode)).toEqual(['HOME-BOD-01']);
    expect((await ctx.prisma.approvalStep.findMany({ where: { requestId: sent.approvalRequestId } })).length).toBe(2);

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('x');
    ws.addRow(['Ngày', 'Số hợp đồng', 'Đối tượng', 'Số tiền']);
    ws.addRow([today.split('-').reverse().join('/'), 'HĐ-G07', 'Nhà thầu A', '750.000.000']);
    ws.addRow(['sai', '', '', 'abc']);
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    const imported = (await http().post('/finance/misa/import/debts').set('Cookie', clerk).attach('file', file, 'cong-no.xlsx').expect(200)).body;
    expect(imported).toMatchObject({ imported: 1, errors: [expect.objectContaining({ row: 3 })] });
    const debts = (await http().get('/finance/debts?project=08').set('Cookie', clerk).expect(200)).body;
    expect(debts.rows[0]).toMatchObject({ number: 'HĐ-G07', erp: '750000000', state: 'match' });
  });

  it('lets the approvers read the request and its papers, and nobody else', async () => {
    const { cookie: staff } = await signInAs('hcns', ['HOME-ADM-03']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: other } = await signInAs('kd', ['HOME-SAL-02']);
    const line = await ctx.prisma.budgetLine.create({ data: { scope: 'OPERATING', fiscalYear: 2026, departmentCode: 'ADM', category: 'Hành chính – văn phòng', name: 'Văn phòng phẩm', amount: '50000000', approvedAt: new Date() } });
    const s = (await http().post('/finance/spends').set('Cookie', staff).send({ entityCode: 'DHP', kind: 'EXPENSE', budgetLineId: line.id, payee: 'Cửa hàng VPP', purpose: 'Mua giấy', amount: '2000000', dueOn: today }).expect(201)).body;
    await http().post('/files').set('Cookie', staff).field('ownerType', 'spend').field('ownerId', s.id).attach('file', pdf, 'hoa-don.pdf').expect(201);
    await http().get(`/finance/spends/${s.id}`).set('Cookie', head).expect(403);
    await http().post(`/finance/spends/${s.id}/submit`).set('Cookie', staff).send({}).expect(201);
    await http().get(`/finance/spends/${s.id}`).set('Cookie', head).expect(200);
    expect((await http().get(`/files?ownerType=spend&ownerId=${s.id}`).set('Cookie', head).expect(200)).body.total).toBe(1);
    await http().get(`/finance/spends/${s.id}/invoices`).set('Cookie', head).expect(200);
    await http().get(`/finance/spends/${s.id}`).set('Cookie', other).expect(403);
    await http().get(`/files?ownerType=spend&ownerId=${s.id}`).set('Cookie', other).expect(403);
  });

  it('numbers a new request after the highest code, also once an earlier draft is deleted', async () => {
    const { cookie } = await signInAs('nv', ['HOME-PMO-02']);
    const draft = () => http().post('/finance/spends').set('Cookie', cookie).send({ entityCode: 'DHP', kind: 'EXPENSE', payee: 'Cửa hàng VPP', purpose: 'Mua bút', amount: '100000', dueOn: today }).expect(201).then((r) => r.body);
    const first = await draft();
    const second = await draft();
    await http().delete(`/finance/spends/${first.id}`).set('Cookie', cookie).expect(200);
    expect((await draft()).code).not.toBe(second.code);
  });

  it('rolls twelve months of cash and flags a shortfall inside 60 days', async () => {
    const { cookie: clerk } = await signInAs('ktt2', ['HOME-FIN-02']);
    const month = today.slice(0, 7);
    await http().post('/finance/cash/balances').set('Cookie', clerk).send({ on: today, account: 'BIDV 123', amount: '100000000' }).expect(201);
    await http().post('/finance/cash/lines').set('Cookie', clerk).send({ month, direction: 'OUT', category: 'Thuế', amount: '30000000' }).expect(201);
    await http().post('/finance/cash/lines').set('Cookie', clerk).send({ month, direction: 'IN', category: 'Thuế', amount: '1' }).expect(400);
    await ctx.prisma.contract.create({ data: { projectCode: '08', lotCode: 'G07', number: 'HĐ-1', name: 'x', contractor: 'A', value: '240000000', status: 'ACTIVE', signedOn: new Date(today), endsOn: new Date(addDays(today, 330)) } });
    const plan = (await http().get('/finance/cash').set('Cookie', clerk).expect(200)).body;
    expect(plan.rows).toHaveLength(12);
    expect(plan.rows[0]).toMatchObject({ opening: '100000000', other: '30000000' });
    expect(plan.rows.reduce((s: bigint, r: { contracts: string }) => s + BigInt(r.contracts), 0n)).toBe(240000000n);
    expect(plan.shortfall).toMatchObject({ urgent: false });
    expect((await http().get('/finance/overview').set('Cookie', clerk).expect(200)).body.cash.opening).toBe('100000000');
  });

  it('approves a marketing expense although sales campaigns share its approval rule', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: clerk } = await signInAs('ktt2', ['HOME-FIN-02']);
    const { cookie: head } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: mkt } = await signInAs('mkt', ['HOME-SAL-03']);
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const year = Number(today.slice(0, 4));
    const line = (await http().post('/finance/budgets').set('Cookie', chief).send({ scope: 'OPERATING', fiscalYear: year, departmentCode: 'SAL', category: 'Marketing và bán hàng', name: 'Quảng cáo', amount: '100000000' }).expect(201)).body;
    const batch = (await http().post('/finance/budgets/submit').set('Cookie', qs).send({ scope: 'OPERATING', year, reason: 'Ngân sách năm' }).expect(201)).body;
    for (const c of [chief, boss]) await http().post(`/approvals/${batch.approvalId}/approve`).set('Cookie', c).send({}).expect(200);
    const s = (await http().post('/finance/spends').set('Cookie', mkt).send({ entityCode: 'DHP', kind: 'EXPENSE', budgetLineId: line.id, payee: 'Công ty Quảng cáo A', purpose: 'Quảng cáo mở bán', amount: '10000000', dueOn: today }).expect(201)).body;
    await http().post('/files').set('Cookie', mkt).field('ownerType', 'spend').field('ownerId', s.id).attach('file', pdf, 'hoa-don.pdf').expect(201);
    const sent = (await http().post(`/finance/spends/${s.id}/submit`).set('Cookie', mkt).send({}).expect(201)).body;
    expect((await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: sent.approvalRequestId } })).ruleCode).toBe('MARKETING');
    const bySeat: Record<string, string> = { 'HOME-FIN-02': clerk, 'HOME-SAL-01': head, 'HOME-IC-01': ic, 'HOME-BOD-01': boss };
    const steps = await ctx.prisma.approvalStep.findMany({ where: { requestId: sent.approvalRequestId }, orderBy: { order: 'asc' } });
    for (const step of steps) await http().post(`/approvals/${sent.approvalRequestId}/approve`).set('Cookie', bySeat[step.positionCode]!).send({}).expect(200);
    expect((await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('APPROVED');
  });
});
