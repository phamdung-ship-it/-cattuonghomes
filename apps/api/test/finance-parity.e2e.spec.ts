import { writeSheet } from '../src/finance/sheets';
import { fiscalYearOf } from '../src/finance/rules';
import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const month = today.slice(0, 7);
const fy = fiscalYearOf(today);
const twelve = (v: number) => Array(12).fill(String(v));

async function people() {
  const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
  const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
  const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
  const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
  await ctx.prisma.legalEntity.createMany({ data: [{ code: 'PN1', name: 'Công ty A', search: 'cong ty a' }, { code: 'PN2', name: 'Công ty B', search: 'cong ty b' }] });
  return { clerk, chief, boss, staff };
}

describe('annual plans and their consolidation (FIN-AN01, FIN-AN02, FIN-AN03)', () => {
  it('plans a year per legal entity, refuses an unbalanced one, approves it and rolls the Khối up', async () => {
    const { clerk, chief, boss, staff } = await people();
    const rows = (await http().get('/finance/annual-plans/rows').set('Cookie', clerk).expect(200)).body;
    expect(rows.cashIn).toMatchObject({ goods: 'Thu bán HH, DV' });

    await http().post('/finance/annual-plans').set('Cookie', staff).send({ entityCode: 'PN1', fiscalYear: fy }).expect(403);
    await http().post('/finance/annual-plans').set('Cookie', clerk).send({ entityCode: 'PN1', fiscalYear: fy, cashIn: { 'Không có': twelve(1) } }).expect(400);
    const plan = (await http().post('/finance/annual-plans').set('Cookie', clerk).send({
      entityCode: 'PN1', fiscalYear: fy, opening: '1000', cashIn: { goods: twelve(100) }, cashOut: { tax: twelve(40) }, revenue: { goods: twelve(90) }, costs: { operating: twelve(30) }, balanceSheet: { equity_owner: '1' },
    }).expect(201)).body;
    expect(plan.version).toBe(1);
    // The annual lines are not a month's plan: the monthly screen and Rolling Cash do not see them.
    expect((await http().get(`/finance/plans?direction=IN&month=${month}`).set('Cookie', clerk).expect(200)).body.total).toBe(0);

    const list = (await http().get(`/finance/annual-plans?year=${fy}`).set('Cookie', chief).expect(200)).body;
    expect(list.items[0]).toMatchObject({ entityName: 'Công ty A', status: 'DRAFT', totals: { cashIn: '1200', cashOut: '480', closing: '1720', profit: '720' } });

    // Cash at 31/03 is 1,720 against 1 of sources: the balance sheet must balance before it goes to control.
    await http().post(`/finance/annual-plans/${plan.id}/submit`).set('Cookie', clerk).expect(409);
    await http().patch(`/finance/annual-plans/${plan.id}`).set('Cookie', clerk).send({ balanceSheet: { equity_owner: '1720' } }).expect(200);
    await http().post(`/finance/annual-plans/${plan.id}/submit`).set('Cookie', clerk).expect(200);
    await http().patch(`/finance/annual-plans/${plan.id}`).set('Cookie', clerk).send({ note: 'x' }).expect(409);
    await http().delete(`/finance/annual-plans/${plan.id}`).set('Cookie', clerk).expect(409);

    let detail = (await http().get(`/finance/annual-plans/${plan.id}`).set('Cookie', chief).expect(200)).body;
    expect(detail).toMatchObject({ status: 'CONTROL', summary: { difference: '0' } });
    await http().post(`/finance/annual-plans/${plan.id}/decide`).set('Cookie', chief).send({ approve: true }).expect(200);
    await http().post(`/finance/annual-plans/${plan.id}/decide`).set('Cookie', boss).send({ approve: true }).expect(200);
    detail = (await http().get(`/finance/annual-plans/${plan.id}`).set('Cookie', chief).expect(200)).body;
    expect(detail.status).toBe('APPROVED');

    // Official consolidation stays locked while PN2 has no approved plan; the working basis shows what there is.
    let cons = (await http().get(`/finance/annual-plans/consolidation?year=${fy}`).set('Cookie', chief).expect(200)).body;
    expect(cons).toMatchObject({ ready: false, missing: [{ code: 'PN2' }], totals: { cashIn: '0' } });
    cons = (await http().get(`/finance/annual-plans/consolidation?year=${fy}&basis=LATEST`).set('Cookie', chief).expect(200)).body;
    expect(cons.totals).toMatchObject({ cashIn: '1200', cashOut: '480', net: '720', closing: '1720' });
    expect(cons.groups.OUT).toEqual([{ group: 'Chi thuế', amount: '480' }]);

    const second = (await http().post('/finance/annual-plans').set('Cookie', clerk).send({ entityCode: 'PN2', fiscalYear: fy, opening: '0', balanceSheet: {} }).expect(201)).body;
    await http().post(`/finance/annual-plans/${second.id}/submit`).set('Cookie', clerk).expect(200);
    await http().post(`/finance/annual-plans/${second.id}/decide`).set('Cookie', chief).send({ approve: true }).expect(200);
    await http().post(`/finance/annual-plans/${second.id}/decide`).set('Cookie', boss).send({ approve: true }).expect(200);
    cons = (await http().get(`/finance/annual-plans/consolidation?year=${fy}`).set('Cookie', chief).expect(200)).body;
    expect(cons).toMatchObject({ ready: true, totals: { cashIn: '1200' } });

    // A new version of an approved plan starts as a draft.
    expect((await http().post('/finance/annual-plans').set('Cookie', clerk).send({ entityCode: 'PN1', fiscalYear: fy }).expect(201)).body.version).toBe(2);
    await http().post('/finance/annual-plans').set('Cookie', clerk).send({ entityCode: 'PN1', fiscalYear: fy }).expect(409);
  });
});

describe('plan adjustments, Excel upload and the cash-flow group catalogue (FIN-11, FIN-14)', () => {
  it('adjusts many approved lines from the filled template as one request', async () => {
    const { clerk, chief, boss } = await people();
    const a = (await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, entityCode: 'PN1', category: 'Thuế', amount: '500' }).expect(201)).body;
    const b = (await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, entityCode: 'PN2', category: 'Thuế', amount: '300' }).expect(201)).body;
    await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'OUT', month }).expect(201);
    await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'CONTROL' }).expect(200);
    await http().post('/finance/plans/decide').set('Cookie', boss).send({ direction: 'OUT', month, action: 'APPROVE' }).expect(200);

    const tpl = await http().get('/finance/plans/adjustments/import/template').set('Cookie', clerk).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    const { readRows } = await import('../src/finance/sheets');
    const rows = await readRows(tpl.body as Buffer);
    expect(rows.map((r) => r['mã dòng']).sort()).toEqual([a.id, b.id].sort());
    const cols = ['Mã dòng', 'Giá trị mới', 'Lý do'];
    const filled = await writeSheet('ĐC', cols.map((h) => ({ header: h, key: h })), [
      { 'Mã dòng': a.id, 'Giá trị mới': 900, 'Lý do': 'Tăng thuế' },
      { 'Mã dòng': b.id, 'Giá trị mới': 100, 'Lý do': '' },
      { 'Mã dòng': b.id, 'Giá trị mới': '', 'Lý do': 'không đổi' },
    ]);
    const preview = (await http().post('/finance/plans/adjustments/import/preview').set('Cookie', clerk).attach('file', filled, 'dc.xlsx').expect(200)).body.rows;
    expect(preview.map((r: { row: number; status: string }) => [r.row, r.status])).toEqual([[2, 'ok'], [3, 'error']]);
    const done = (await http().post('/finance/plans/adjustments/import/commit').set('Cookie', clerk).field('rows', '2,3').attach('file', filled, 'dc.xlsx').expect(200)).body;
    expect(done).toMatchObject({ created: 1, failed: [{ row: 3 }] });
    const board = (await http().get('/finance/plans/adjustments').set('Cookie', chief).expect(200)).body;
    expect(board.items.find((l: { id: string }) => l.id === a.id).adjustment).toMatchObject({ amount: '900', status: 'CONTROL' });
    // a line already waiting cannot be adjusted again from Excel
    expect((await http().post('/finance/plans/adjustments/import/preview').set('Cookie', clerk).attach('file', filled, 'dc.xlsx').expect(200)).body.rows[0].status).toBe('error');
  });

  it('adjusts an approved line through approval, loads lines from Excel and keeps groups in use', async () => {
    const { clerk, chief, boss, staff } = await people();
    const line = (await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, entityCode: 'PN1', category: 'Thuế', amount: '500' }).expect(201)).body;
    await http().post(`/finance/plans/${line.id}/adjust`).set('Cookie', clerk).send({ amount: '700', reason: 'Tăng thuế' }).expect(409);
    await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'OUT', month }).expect(201);
    await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'CONTROL' }).expect(200);
    await http().post('/finance/plans/decide').set('Cookie', boss).send({ direction: 'OUT', month, action: 'APPROVE' }).expect(200);

    await http().post(`/finance/plans/${line.id}/adjust`).set('Cookie', staff).send({ amount: '700', reason: 'Tăng thuế' }).expect(403);
    await http().post(`/finance/plans/${line.id}/adjust`).set('Cookie', clerk).send({ amount: '700' }).expect(400);
    const adj = (await http().post(`/finance/plans/${line.id}/adjust`).set('Cookie', clerk).send({ amount: '700', reason: 'Tăng thuế' }).expect(201)).body;
    expect(adj.version).toBe(2);
    await http().post(`/finance/plans/${line.id}/adjust`).set('Cookie', clerk).send({ amount: '800', reason: 'Lần nữa' }).expect(409);
    let board = (await http().get('/finance/plans/adjustments').set('Cookie', chief).expect(200)).body;
    expect(board.items).toEqual([expect.objectContaining({ id: line.id, version: 1, adjustment: expect.objectContaining({ amount: '700', status: 'CONTROL' }) })]);
    // Until the adjustment is approved the old amount counts.
    expect((await http().get(`/finance/plans/summary?month=${month}`).set('Cookie', chief).expect(200)).body.totalOut).toBe('500');
    await http().post('/finance/plans/decide').set('Cookie', chief).send({ direction: 'OUT', month, action: 'CONTROL' }).expect(200);
    await http().post('/finance/plans/decide').set('Cookie', boss).send({ direction: 'OUT', month, action: 'APPROVE' }).expect(200);
    expect((await http().get(`/finance/plans/summary?month=${month}`).set('Cookie', chief).expect(200)).body.totalOut).toBe('700');
    board = (await http().get('/finance/plans/adjustments').set('Cookie', chief).expect(200)).body;
    expect(board.items).toEqual([expect.objectContaining({ id: adj.id, version: 2, adjustment: null })]);

    // «Tải Excel lên»: good rows become drafts of the month on screen, bad ones are listed back.
    const file = await writeSheet('KH', ['Pháp nhân', 'Nhóm', 'Đối tượng', 'Nội dung', 'Ngày dự kiến', 'Số tiền'].map((h) => ({ header: h, key: h })), [
      { 'Pháp nhân': 'PN1', 'Nhóm': 'Chi khác', 'Đối tượng': 'NCC A', 'Nội dung': 'Văn phòng phẩm', 'Ngày dự kiến': '', 'Số tiền': 1200 },
      { 'Pháp nhân': 'XX', 'Nhóm': 'Không có', 'Đối tượng': '', 'Nội dung': '', 'Ngày dự kiến': '', 'Số tiền': 0 },
    ]);
    const send = (path: string, extra: Record<string, string> = {}) => {
      const r = http().post(`/finance/plans/import/${path}`).set('Cookie', clerk).field('direction', 'OUT').field('month', month).field('round', '2');
      for (const [k, v] of Object.entries(extra)) r.field(k, v);
      return r.attach('file', file, 'kh.xlsx');
    };
    const preview = (await send('preview').expect(200)).body.rows;
    expect(preview.map((r: { status: string }) => r.status)).toEqual(['ok', 'error']);
    expect((await send('commit', { rows: '2,3' }).expect(200)).body).toMatchObject({ created: 1, failed: [{ row: 3 }] });
    expect((await http().get(`/finance/plans?direction=OUT&month=${month}&round=2`).set('Cookie', clerk).expect(200)).body.items).toEqual([expect.objectContaining({ category: 'Chi khác', amount: '1200', status: 'DRAFT', entityCode: 'PN1' })]);

    // Catalogue: a new group can be planned in; one in use or one actual flows count in cannot be renamed or deleted.
    await http().post('/finance/cash-groups').set('Cookie', staff).send({ code: 'CO-99', name: 'Chi nội bộ', direction: 'OUT' }).expect(403);
    const group = (await http().post('/finance/cash-groups').set('Cookie', chief).send({ code: 'CO-99', name: 'Chi nội bộ', direction: 'OUT' }).expect(201)).body;
    await http().post('/finance/cash-groups').set('Cookie', chief).send({ code: 'CO-98', name: 'Chi nội bộ', direction: 'OUT' }).expect(409);
    await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, category: 'Chi nội bộ', amount: '10' }).expect(201);
    await http().patch(`/finance/cash-groups/${group.id}`).set('Cookie', chief).send({ name: 'Chi NB' }).expect(409);
    await http().delete(`/finance/cash-groups/${group.id}`).set('Cookie', chief).expect(409);
    await http().patch(`/finance/cash-groups/${group.id}`).set('Cookie', chief).send({ active: false }).expect(200);
    await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, category: 'Chi nội bộ', amount: '10' }).expect(400);
    const groups = (await http().get('/finance/cash-groups?direction=OUT').set('Cookie', clerk).expect(200)).body;
    expect(groups.items.find((g: { name: string }) => g.name === 'Trả nợ vay').used).toBe(true);
    // L27: the shared catalogue lets every module read the groups and the bank accounts; writing stays with finance.
    const { cookie: ksnb } = await signInAs('ksnb.doc', ['HOME-IC-01']);
    expect((await http().get('/finance/cash-groups?direction=IN').set('Cookie', ksnb).expect(200)).body.canEdit).toBe(false);
    await http().get('/finance/cash/accounts').set('Cookie', ksnb).expect(200);
    await http().post('/finance/cash-groups').set('Cookie', ksnb).send({ code: 'CO-97', name: 'Thử', direction: 'OUT' }).expect(403);
    const spare = (await http().post('/finance/cash-groups').set('Cookie', chief).send({ code: 'CI-99', name: 'Thu hộ', direction: 'IN' }).expect(201)).body;
    await http().delete(`/finance/cash-groups/${spare.id}`).set('Cookie', chief).expect(200);
  });
});

describe('internal transfers, balance sheets and the management reports (FIN-10, FIN-16B, FIN-26, BC4, BC5, BC7, BC8, BC10)', () => {
  it('records a transfer between two entities and reads it back in the budget balance and the reconciliation', async () => {
    const { clerk, chief, staff } = await people();
    await ctx.prisma.project.createMany({ data: [{ code: 'P1', name: 'Dự án A', investorCode: 'PN1', search: 'p1' }, { code: 'P2', name: 'Dự án B', investorCode: 'PN2', search: 'p2' }] });
    const a1 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P1', owner: 'Công ty A', bank: 'BIDV', number: '111' } });
    const a2 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P2', owner: 'Công ty B', bank: 'BIDV', number: '222' } });
    const t = (b: object) => http().post('/finance/intercompany').set('Cookie', clerk).send({ fromEntityCode: 'PN1', toEntityCode: 'PN2', fromAccountId: a1.id, toAccountId: a2.id, month, amount: '1000', content: 'Điều chuyển vốn', ...b });
    await http().post('/finance/intercompany').set('Cookie', staff).send({ fromEntityCode: 'PN1', toEntityCode: 'PN2', month, amount: '1' }).expect(403);
    await t({ toEntityCode: 'PN1' }).expect(400);
    await t({ status: 'DONE' }).expect(400);
    const tr = (await t({}).expect(201)).body;
    expect(tr.code).toMatch(/^GDNB-\d{4}-0001$/);
    await http().patch(`/finance/intercompany/${tr.id}`).set('Cookie', clerk).send({ status: 'IN_PROGRESS', actualOn: today, actualAmount: '1000' }).expect(200);
    const list = (await http().get(`/finance/intercompany?month=${month}`).set('Cookie', chief).expect(200)).body;
    expect(list.items).toEqual([expect.objectContaining({ fromName: 'Công ty A', toName: 'Công ty B', status: 'DONE', actualAmount: '1000' })]);
    expect(list.counts).toMatchObject({ DONE: 1, PLANNED: 0 });

    const bal = (await http().get(`/finance/management/budget-balance?from=${month}-01&to=${today}`).set('Cookie', chief).expect(200)).body;
    expect(bal.rows).toEqual([expect.objectContaining({ code: 'PN1', transferOut: '1000', closing: '-1000' }), expect.objectContaining({ code: 'PN2', transferIn: '1000', closing: '1000' })]);
    expect(bal.totals.closing).toBe('0');
    expect(bal.daily).toEqual([expect.objectContaining({ on: today, transferIn: '1000', transferOut: '1000', net: '0' })]);

    await ctx.prisma.creditLimit.create({ data: { entityCode: 'PN1', bank: 'BIDV', number: 'HM-1', total: '5000', initialDrawn: '2000' } });
    const suite = (await http().get(`/finance/management/suite?from=${month}-01&to=${today}`).set('Cookie', chief).expect(200)).body;
    expect(suite.transfers).toEqual([expect.objectContaining({ fromName: 'Công ty A', amount: '1000', actualAmount: '1000', diff: '0' })]);
    expect(suite.banks).toEqual([expect.objectContaining({ bank: 'BIDV', limit: '5000', drawn: '2000' })]);
    expect(suite.workingCapital).toMatchObject({ receivable: '0', payable: '0', net: '0' });
    await http().get('/finance/management/suite').set('Cookie', staff).expect(403);
    await http().delete(`/finance/intercompany/${tr.id}`).set('Cookie', clerk).expect(200);
  });

  it('keeps one balance sheet per entity and day, typed in or from Excel, and consolidates without internal debts', async () => {
    const { clerk, chief, staff } = await people();
    await http().post('/finance/balance-sheets').set('Cookie', staff).send({ entityCode: 'PN1', reportDate: '2026-12-31', data: {} }).expect(403);
    await http().post('/finance/balance-sheets').set('Cookie', clerk).send({ entityCode: 'PN1', reportDate: '2026-12-31', data: { nope: '1' } }).expect(400);
    const a = (await http().post('/finance/balance-sheets').set('Cookie', clerk).send({ entityCode: 'PN1', reportDate: '2026-12-31', data: { cash: '100', receivables_total: '50', receivables_internal: '20', owner_equity: '150' } }).expect(201)).body;
    const file = await writeSheet('CĐKT', ['Pháp nhân', 'Ngày báo cáo', 'I. Tiền và tương đương tiền', '+ Công nợ nội bộ', '- Phải trả người bán ngắn hạn', 'I. Vốn đầu tư của chủ sở hữu'].map((h) => ({ header: h, key: h })), [
      { 'Pháp nhân': 'PN2', 'Ngày báo cáo': '31/12/2026', 'I. Tiền và tương đương tiền': 300, '+ Công nợ nội bộ': 20, '- Phải trả người bán ngắn hạn': 20, 'I. Vốn đầu tư của chủ sở hữu': 280 },
      { 'Pháp nhân': '', 'Ngày báo cáo': 'x' },
    ]);
    const preview = (await http().post('/finance/balance-sheets/import/preview').set('Cookie', clerk).attach('file', file, 'bs.xlsx').expect(200)).body.rows;
    expect(preview.map((r: { status: string }) => r.status)).toEqual(['ok', 'error']);
    expect((await http().post('/finance/balance-sheets/import/commit').set('Cookie', clerk).field('rows', '2').attach('file', file, 'bs.xlsx').expect(200)).body.created).toBe(1);
    const list = (await http().get('/finance/balance-sheets?year=2026').set('Cookie', chief).expect(200)).body;
    expect(list.total).toBe(2);
    expect(list.consolidated).toEqual({ assets: '430', liabilities: '0', equity: '430', difference: '0' });
    await http().patch(`/finance/balance-sheets/${a.id}`).set('Cookie', clerk).send({ data: { cash: '150', owner_equity: '150' } }).expect(200);
    expect((await http().get(`/finance/balance-sheets/${a.id}`).set('Cookie', chief).expect(200)).body.summary).toMatchObject({ totalAssets: '150', difference: '0' });
    await http().delete(`/finance/balance-sheets/${a.id}`).set('Cookie', clerk).expect(200);
  });
});
