import { date, load, payRules, spendStatus, type HtqtFinance } from '../scripts/load-htqt-finance';
import { useApp } from './harness';

const { ctx, createUser } = useApp();

const groups = [
  { id: 1, code: 'VH', name: 'VH', flow: 'OUT', parentId: null, active: true },
  { id: 2, code: 'NS-01', name: 'Chi phí lương', flow: 'OUT', parentId: 1, active: true },
  { id: 3, code: 'CO-03', name: 'CHI THUẾ', flow: 'OUT', parentId: null, active: true },
  { id: 4, code: 'CKHAC03', name: 'Chi công việc', flow: 'OUT', parentId: null, active: true },
  { id: 5, code: 'THUDT', name: 'Thu nợ khách hàng', flow: 'IN', parentId: null, active: true },
  { id: 6, code: 'HH01', name: 'Chi hoa hồng, phí môi giới', flow: 'OUT', parentId: null, active: true },
];

const data: HtqtFinance = {
  entities: [{ id: 24, code: 'A06', taxCode: '0100000001' }],
  others: [{ code: 'A15', name: 'Công ty Mẫu Tập đoàn', taxCode: '0100000099' }],
  groups,
  plans: [
    { id: 10, entityId: 24, flow: 'OUT', groupId: 2, counterparty: null, content: 'Lương tháng', year: 2026, month: 11, round: 1, amount: 1000, approvedAmount: 900, expectedOn: '2026-11-05', collectionProb: null, priority: 'P1', department: null, note: null, status: 'PL-APPROVED', source: 'USER', rejectReason: null, updatedAt: '2026-11-02T00:00:00Z', createdAt: '2026-11-01T00:00:00Z', createdBy: 'nla|Người Lập A' },
    { id: 11, entityId: 24, flow: 'IN', groupId: 5, counterparty: 'Khách Mẫu B', content: 'Thu nợ', year: 2026, month: 11, round: 1, amount: 500, approvedAmount: 500, expectedOn: null, collectionProb: 0.8, priority: null, department: null, note: null, status: 'PL-APPROVED', source: 'USER', rejectReason: null, updatedAt: null, createdAt: '2026-11-01T00:00:00Z', createdBy: null },
  ],
  requests: [
    { id: 100, code: 'PR-2026-0100', entityId: 24, groupId: 2, planId: 10, counterparty: null, payee: 'Nhân viên', content: 'Lương', amount: 900, approvedAmount: 900, payDate: '2026-11-05', priority: 'P1', invoiceNo: null, offPlan: false, offPlanReason: null, budgetReason: null, status: 'PR-PAID-PART', proposedAt: '2026-11-03T00:00:00Z', ceoAt: null, ksnbAt: null, createdAt: '2026-11-03T00:00:00Z', createdBy: 'nla|Người Lập A' },
    { id: 101, code: 'PR-2026-0101', entityId: 24, groupId: 6, planId: null, counterparty: 'Sàn Mẫu C', payee: null, content: 'Hoa hồng', amount: 300, approvedAmount: null, payDate: null, priority: null, invoiceNo: 'HD1', offPlan: true, offPlanReason: 'Phát sinh', budgetReason: null, status: 'PR-SUBMITTED', proposedAt: '2026-11-04T00:00:00Z', ceoAt: null, ksnbAt: null, createdAt: '2026-11-04T00:00:00Z', createdBy: null },
  ],
  payments: [{ id: 1000, requestId: 100, paidOn: '2026-11-05', amount: 400, bankNo: '111', bank: 'BIDV', voucherNo: 'UNC1', counterparty: null }],
  receipts: [{ id: 2000, planId: 11, receivedOn: '2026-11-06', amount: 200, bankNo: null, bank: null, voucherNo: null, content: null, counterparty: null }],
  transfers: [
    { id: 300, parentId: null, from: 24, to: 33, fromCode: 'A06', toCode: 'A15', content: 'Chuyển vốn', amount: 1000, on: '2026-11-01', year: 2026, month: 11, actualOn: null, actualAmount: null, status: 'IN_PROGRESS', scope: 'GROUP', fromBankNo: '111', toBankNo: null },
    { id: 301, parentId: 300, from: 24, to: 33, fromCode: 'A06', toCode: 'A15', content: 'Đợt 1', amount: 600, on: '2026-11-02', year: 2026, month: 11, actualOn: '2026-11-02', actualAmount: 600, status: 'DONE', scope: 'GROUP', fromBankNo: '111', toBankNo: null },
  ],
  openings: [{ entityId: 24, year: 2026, month: 11, round: 1, amount: 5000, note: null }],
  savings: [{ entityId: 24, bookNo: 'STK1', bank: 'BIDV', depositOn: '2026-07-01', maturesOn: '2027-01-01', amount: 100, rate: 5.5, settled: false, settledOn: null, note: null }],
  annualPlans: [{ id: 9, entityId: 24, fiscalYear: 2026, version: 2, status: 'APPROVED', approvedAt: '2026-05-01T00:00:00Z', createdBy: null,
    model: { opening_balance: 500, cash_in: { goods: [100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7] }, cash_out: { tax: [0, 40] }, revenue: { goods: [50, 50] }, costs: {}, balance_sheet: { equity_owner: 900.4 } } }],
  balanceSheets: [{ id: 5, entityId: 24, reportDate: '2026-07-31', data: { cash: 1000.4, owner_equity: 900 }, sourceFile: 'BCTC-T7.xlsx' }],
  termLoans: [
    { id: 7, entityId: 24, bank: 'Ngân hàng Mẫu', contractNo: '625/2025/HDTD', signedOn: '2025-01-10', drawnOn: null, maturesOn: '2030-01-10', principal: 1000, credit: 1000, rate: 8.5, note: null, schedule: [] },
    { id: 8, entityId: 24, bank: 'Ngân hàng Mẫu', contractNo: '01/2025/HĐB', signedOn: '2025-02-01', drawnOn: '2025-02-05', maturesOn: '2028-02-01', principal: 600, credit: 600, rate: 9, note: null,
      schedule: [{ no: 1, dueOn: '2026-02-01', principal: 200, interest: 50, paidPrincipal: 200, paidInterest: 50, paidOn: '2026-02-01', note: null }] },
  ],
};

describe('moving the Khối finance records out of HTQT', () => {
  it('reads the pay rule of each group down the tree as HTQT did', () => {
    const r = payRules(groups);
    expect([r.get(1), r.get(2), r.get(3), r.get(4), r.get(5), r.get(6)]).toEqual(['OPERATING', 'OPERATING', 'TAX', 'WORK', null, null]);
    expect(spendStatus('PR-PAID-PART', 400n, 900n)).toBe('PAID_PART');
    expect(spendStatus('PR-CONTROLLED', 0n, 300n)).toBe('DRAFT');
    expect(date('1900-01-24', '2026-11')?.toISOString().slice(0, 10)).toBe('2026-11-24');
    expect(date('232026-09-21')).toBeNull();
    expect(date('2026-02-30')).toBeNull();
  });

  it('writes every record once, linked as it was, and adds nothing on a second run', async () => {
    const admin = await createUser('qa.admin');
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Mẫu A', taxCode: '0100000001', search: 'ct' } });
    await ctx.prisma.projectAccount.create({ data: { entityCode: 'CT', owner: 'CT – Công ty Mẫu A', bank: 'BIDV', number: '111' } });
    const clerk = await createUser('ketoan.01');
    // The Khối opened an empty draft for that year in ERP Home this morning: HTQT's plan fills it.
    const draft = await ctx.prisma.annualPlan.create({ data: { entityCode: 'CT', fiscalYear: 2026, version: 1 } });
    // Typed in earlier from the workbook under a longer number: the same contract as HTQT's 625/2025/HDTD.
    await ctx.prisma.termLoan.create({ data: { entityCode: 'CT', bank: 'Ngân hàng Mẫu', number: '01/2025/H625/2025/HDTD-CT', credit: 1000, principal: 1000 } });
    const first = await load(ctx.prisma as never, data, admin.id, true, { nla: 'ketoan.01' });
    expect(first).toMatchObject({ 'plan line approved': 2, 'request PAID_PART': 1, 'request DRAFT': 1, payment: 1, receipt: 1, 'receipt without account': 1, transfer: 1, 'transfer move': 1, 'legal entity added (stopped)': 1, 'balance sheet': 1, 'term loan already in': 1, 'term loan': 1, 'term loan installment': 1, 'annual plan filled into an empty draft': 1, 'annual plan line': 3 });
    const plan = await ctx.prisma.annualPlan.findUniqueOrThrow({ where: { id: draft.id }, include: { lines: { orderBy: { month: 'asc' } } } });
    expect(plan.approvedAt).not.toBeNull();
    expect(plan.opening.toFixed(0)).toBe('500');
    expect(plan.balanceSheet).toEqual({ equity_owner: '900' });
    expect(plan.lines.map((l) => [l.direction, l.category, l.month, l.amount.toFixed(0)])).toEqual([['IN', 'goods', '2026-04', '100'], ['OUT', 'tax', '2026-05', '40'], ['IN', 'goods', '2027-03', '7']]);
    expect((await ctx.prisma.balanceSheetReport.findFirstOrThrow()).data).toEqual({ cash: 1000, owner_equity: 900 });
    expect(await ctx.prisma.termLoan.findUniqueOrThrow({ where: { number: '01/2025/HĐB' }, include: { installments: true } })).toMatchObject({ entityCode: 'CT', installments: [expect.objectContaining({ no: 1 })] });

    const line = await ctx.prisma.cashPlanLine.findFirstOrThrow({ where: { category: 'Chi phí lương' } });
    expect(line).toMatchObject({ entityCode: 'CT', month: '2026-11', priority: 'P1' });
    expect(line.approvedAmount?.toFixed(0)).toBe('900');
    expect((await ctx.prisma.cashPlanLine.findFirstOrThrow({ where: { direction: 'IN', annualPlanId: null } })).collectionProb).toBe(80);
    const req = await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { code: 'PR-2026-0100' } });
    expect(req).toMatchObject({ planLineId: line.id, status: 'PAID_PART', category: 'Chi phí lương' });
    expect(req.createdById).toBe(clerk.id);
    expect((await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { code: 'PR-2026-0101' } })).createdById).toBe(admin.id);
    expect(req.paidAmount.toFixed(0)).toBe('400');
    expect(await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { code: 'PR-2026-0101' } })).toMatchObject({ status: 'DRAFT', overReason: 'Phát sinh', invoiceNo: 'HD1' });
    expect(await ctx.prisma.spendPayment.findFirstOrThrow()).toMatchObject({ account: 'BIDV 111', voucherNo: 'UNC1' });
    expect(await ctx.prisma.cashFlowGroup.findUniqueOrThrow({ where: { code: 'NS-01' } })).toMatchObject({ parentCode: 'VH', payRule: 'OPERATING' });
    const t = await ctx.prisma.intercompanyTransfer.findFirstOrThrow({ include: { moves: true } });
    expect(t).toMatchObject({ fromEntityCode: 'CT', toEntityCode: 'A15', status: 'IN_PROGRESS', scope: 'GROUP' });
    expect(t.moves).toHaveLength(1);

    // A loan typed in from the workbook gets the schedule it lacks, its principal back to what was drawn; a snapshot becomes the account's opening.
    const step = { no: 1, dueOn: '2027-01-10', principal: 400, interest: 0, paidPrincipal: 100, paidInterest: 0, paidOn: '2026-10-10', note: null };
    const active = await ctx.prisma.cashFlowGroup.count({ where: { active: true } });
    const more = { ...data, groups: [], plans: null, requests: null, payments: null, receipts: null, termLoans: [{ ...data.termLoans![0]!, principal: 1200, schedule: [step] }], bankSnapshots: [{ bankNo: '111', on: '2026-08-24', amount: 900 }, { bankNo: '999', on: '2026-08-24', amount: 1 }] };
    expect(await load(ctx.prisma as never, more, admin.id, true)).toMatchObject({ 'term loan schedule added': 1, 'bank snapshot': 1, 'bank snapshot without our account': 1 });
    expect(await ctx.prisma.termLoan.findUniqueOrThrow({ where: { number: '01/2025/H625/2025/HDTD-CT' }, include: { installments: true } })).toMatchObject({ installments: [expect.objectContaining({ no: 1 })] });
    expect(Number((await ctx.prisma.termLoan.findUniqueOrThrow({ where: { number: '01/2025/H625/2025/HDTD-CT' } })).principal)).toBe(1200);
    expect(await load(ctx.prisma as never, more, admin.id, true)).toMatchObject({ 'term loan already in': 1, 'bank snapshot already in': 1 });
    expect(await ctx.prisma.cashFlowGroup.count({ where: { active: true } })).toBe(active);

    const again = await load(ctx.prisma as never, data, admin.id, true);
    expect(again).toMatchObject({ 'plan line already in': 2, 'request already in': 2, 'payment already in': 1, 'receipt already in': 1, 'transfer already in': 1, 'balance sheet already in': 1, 'term loan already in': 2, 'annual plan already in': 1 });
    expect(await ctx.prisma.annualPlan.count()).toBe(1);
    expect(await ctx.prisma.spendRequest.count()).toBe(2);

    // Paid in full in HTQT after the first move: the next run adds the payment and closes the request.
    const later = { ...data, requests: data.requests!.map((r) => (r.id === 100 ? { ...r, status: 'PR-PAID-FULL' } : r)), payments: [...data.payments!, { id: 1001, requestId: 100, paidOn: '2026-11-20', amount: 500, bankNo: '111', bank: 'BIDV', voucherNo: 'UNC2', counterparty: null }] };
    expect(await load(ctx.prisma as never, later, admin.id, true)).toMatchObject({ payment: 1, 'request brought up to date': 1 });
    const closed = await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { code: 'PR-2026-0100' } });
    expect(closed.status).toBe('PAID');
    expect(closed.paidAmount.toFixed(0)).toBe('900');
  });
});
