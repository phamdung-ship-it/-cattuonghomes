import ExcelJS from 'exceljs';
import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const month = vnDay(new Date()).slice(0, 7);

async function people() {
  const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
  const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
  const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
  await ctx.prisma.legalEntity.create({ data: { code: 'PN1', name: 'Công ty A', search: 'cong ty a' } });
  return { clerk, chief, boss };
}

async function xlsx(head: string[], rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.addRow(head);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('month plan lines decided one by one, as the bulk workflow of the old finance app', () => {
  it('submits, controls, approves, rejects and returns ticked lines, and bulk-deletes by who holds them', async () => {
    const { clerk, chief, boss } = await people();
    const add = async (b: object) => (await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'OUT', month, entityCode: 'PN1', category: 'Thuế', ...b }).expect(201)).body.id as string;
    const [a, b, c, d] = [await add({ amount: '100', department: 'Kế toán', priority: 'Cao' }), await add({ amount: '200' }), await add({ amount: '300' }), await add({ amount: '400' })];
    const flow = (cookie: string, body: object) => http().post('/finance/plans/workflow').set('Cookie', cookie).send(body);
    const status = async () => Object.fromEntries((await http().get(`/finance/plans?direction=OUT&month=${month}`).set('Cookie', chief).expect(200)).body.items.map((l: { id: string; status: string }) => [l.id, l]));

    // Three of four lines go; the fourth stays a draft.
    expect((await flow(clerk, { ids: [a, b, c], action: 'SUBMIT' }).expect(200)).body).toEqual({ done: 3, failed: [] });
    expect((await flow(clerk, { ids: [a], action: 'SUBMIT' }).expect(200)).body.failed).toHaveLength(1);
    let s = await status();
    expect([s[a].status, s[d].status, s[a].department, s[a].priority]).toEqual(['CONTROL', 'DRAFT', 'Kế toán', 'Cao']);

    // The planner cannot touch a line at control; the controller may correct it and set the approved amount.
    await http().patch(`/finance/plans/${a}`).set('Cookie', clerk).send({ note: 'x' }).expect(409);
    await http().patch(`/finance/plans/${a}`).set('Cookie', chief).send({ note: 'Sửa ở kiểm soát', amount: '150' }).expect(200);
    await flow(chief, { ids: [a], action: 'REJECT' }).expect(400);

    // Control passes a alone, with its approved amount; c is returned to draft with the reason.
    expect((await flow(chief, { ids: [a], action: 'CONTROL', approvedAmounts: { [a]: '120' } }).expect(200)).body).toEqual({ done: 1, failed: [] });
    expect((await flow(chief, { ids: [c], action: 'RETURN', note: 'Thiếu hợp đồng' }).expect(200)).body.done).toBe(1);
    s = await status();
    expect([s[a].status, s[b].status, s[c].status, s[c].rejectReason, s[a].approvedAmount]).toEqual(['APPROVAL', 'CONTROL', 'DRAFT', 'Thiếu hợp đồng', '120']);
    expect(s[a].approvalRequestId).not.toBe(s[b].approvalRequestId);
    // Approving at the control step does nothing; the approver sets another amount and approves.
    expect((await flow(boss, { ids: [b], action: 'APPROVE' }).expect(200)).body.done).toBe(0);
    await http().patch(`/finance/plans/${a}`).set('Cookie', boss).send({ note: 'y' }).expect(409);
    await http().patch(`/finance/plans/${a}`).set('Cookie', boss).send({ approvedAmount: '110' }).expect(200);
    expect((await flow(boss, { ids: [a], action: 'APPROVE' }).expect(200)).body.done).toBe(1);
    await flow(chief, { ids: [b], action: 'CONTROL' }).expect(200);
    expect((await flow(boss, { ids: [b], action: 'REJECT', note: 'Chưa cần' }).expect(200)).body.done).toBe(1);
    s = await status();
    expect([s[a].status, s[a].approvedAmount, s[b].status, s[b].rejectReason]).toEqual(['APPROVED', '110', 'REJECTED', 'Chưa cần']);

    // Bulk delete: drafts and rejected by the planners, a line at control only by the controller, approved never.
    await flow(clerk, { ids: [c], action: 'SUBMIT' }).expect(200);
    const del = (await http().post('/finance/plans/bulk-delete').set('Cookie', clerk).send({ ids: [a, b, c, d] }).expect(200)).body;
    expect([del.deleted, del.failed.map((f: { id: string }) => f.id).sort()]).toEqual([2, [a, c].sort()]);
    const pending = (await status())[c].approvalRequestId;
    expect((await http().post('/finance/plans/bulk-delete').set('Cookie', chief).send({ ids: [c] }).expect(200)).body.deleted).toBe(1);
    expect((await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: pending } })).status).toBe('CANCELLED');
    await http().post('/finance/plans/bulk-delete').set('Cookie', clerk).send({ ids: Array.from({ length: 301 }, () => a) }).expect(400);
  });

  it('keeps the whole-month submit working', async () => {
    const { clerk } = await people();
    await http().post('/finance/plans').set('Cookie', clerk).send({ direction: 'IN', month, category: 'Thu bán hàng', amount: '100', collectionProb: 80 }).expect(201);
    expect((await http().post('/finance/plans/submit').set('Cookie', clerk).send({ direction: 'IN', month }).expect(201)).body.lines).toBe(1);
  });

  it('imports the old plan file: entity and group by code or name, month from the file, the added columns kept', async () => {
    const { clerk } = await people();
    const group = await ctx.prisma.cashFlowGroup.findFirstOrThrow({ where: { direction: 'IN', name: 'Thu bán hàng' } });
    const next = `${Number(month.slice(0, 4)) + 1}`;
    const file = await xlsx(['Pháp nhân', 'Phòng ban', 'Nhóm dòng tiền', 'Khách hàng/Đối tượng', 'Năm', 'Tháng', 'Ngày dự kiến', 'Nội dung', 'Giá trị', 'Khả năng thu/Ưu tiên', 'Ghi chú'], [
      ['Công ty A', 'Kinh doanh', group.code, 'Khách X', next, 2, '05/02/2027', 'Thu đợt 1', '1.000.000', 0.9, 'Theo HĐ 12'],
      ['PN1', '', 'Không có nhóm', '', '', '', '', '', '5', '', ''],
    ]);
    const params = { direction: 'IN', month, round: '1' };
    const preview = (await http().post('/finance/plans/import/preview').set('Cookie', clerk).field(params).attach('file', file, 'kh.xlsx').expect(200)).body.rows;
    expect(preview.map((r: { status: string }) => r.status)).toEqual(['ok', 'error']);
    expect((await http().post('/finance/plans/import/commit').set('Cookie', clerk).field({ ...params, rows: '2,3' }).attach('file', file, 'kh.xlsx').expect(200)).body).toMatchObject({ created: 1, failed: [{ row: 3 }] });
    const line = await ctx.prisma.cashPlanLine.findFirstOrThrow({ where: { counterparty: 'Khách X' } });
    expect(line).toMatchObject({ month: `${next}-02`, entityCode: 'PN1', category: 'Thu bán hàng', department: 'Kinh doanh', collectionProb: 90, note: 'Thu đợt 1 · Theo HĐ 12', source: 'IMPORT' });
    expect(line.amount.toFixed(0)).toBe('1000000');
  });
});

describe('internal transfer moves, each its own row', () => {
  it('adds and deletes actual moves and rolls done, left and status up from them', async () => {
    const { clerk, chief } = await people();
    await ctx.prisma.legalEntity.create({ data: { code: 'PN2', name: 'Công ty B', search: 'cong ty b' } });
    await ctx.prisma.project.createMany({ data: [{ code: 'P1', name: 'Dự án A', investorCode: 'PN1', search: 'p1' }, { code: 'P2', name: 'Dự án B', investorCode: 'PN2', search: 'p2' }] });
    const a1 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P1', owner: 'Công ty A', bank: 'BIDV', number: '111' } });
    const a2 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P2', owner: 'Công ty B', bank: 'BIDV', number: '222' } });
    const today = vnDay(new Date());
    const tr = (await http().post('/finance/intercompany').set('Cookie', clerk).send({ fromEntityCode: 'PN1', toEntityCode: 'PN2', fromAccountId: a1.id, toAccountId: a2.id, month, amount: '1000' }).expect(201)).body;
    expect(tr).toMatchObject({ status: 'PLANNED', remaining: '1000', moves: [] });

    const move = (b: object) => http().post(`/finance/intercompany/${tr.id}/moves`).set('Cookie', clerk).send({ on: today, ...b });
    await move({ amount: '0' }).expect(400);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
    await http().post(`/finance/intercompany/${tr.id}/moves`).set('Cookie', staff).send({ on: today, amount: '1' }).expect(403);
    const first = (await move({ amount: '400', note: 'Đợt 1' }).expect(201)).body;
    expect(first).toMatchObject({ status: 'IN_PROGRESS', actualAmount: '400', remaining: '600', actualOn: today });
    const second = (await move({ amount: '600' }).expect(201)).body;
    expect(second).toMatchObject({ status: 'DONE', actualAmount: '1000', remaining: '0' });
    expect(second.moves.map((m: { amount: string; note: string }) => [m.amount, m.note])).toEqual([['400', 'Đợt 1'], ['600', '']]);

    const left = (await http().delete(`/finance/intercompany/${tr.id}/moves/${second.moves[1].id}`).set('Cookie', clerk).expect(200)).body;
    expect(left).toMatchObject({ status: 'IN_PROGRESS', actualAmount: '400', remaining: '600' });
    // Closed short by hand stays done as moves change; a later edit of the content keeps it closed.
    expect((await http().patch(`/finance/intercompany/${tr.id}`).set('Cookie', clerk).send({ status: 'DONE' }).expect(200)).body.status).toBe('DONE');
    expect((await http().patch(`/finance/intercompany/${tr.id}`).set('Cookie', clerk).send({ content: 'Điều chuyển' }).expect(200)).body.status).toBe('DONE');
    await http().delete(`/finance/intercompany/${tr.id}/moves/${first.moves[0].id}`).set('Cookie', clerk).expect(200);
    expect((await http().get(`/finance/intercompany?month=${month}`).set('Cookie', chief).expect(200)).body.items[0]).toMatchObject({ status: 'PLANNED', actualAmount: null, moves: [] });
  });
});

describe('receipts edited and imported from Excel', () => {
  it('edits a receipt within its plan line and the period lock, and imports rows against open plan lines', async () => {
    const { clerk } = await people();
    const { user } = await signInAs('kt2', ['HOME-FIN-02']);
    await ctx.prisma.legalEntity.create({ data: { code: 'PN2', name: 'Công ty B', search: 'cong ty b' } });
    await ctx.prisma.project.createMany({ data: [{ code: 'P1', name: 'Dự án A', investorCode: 'PN1', search: 'p1' }, { code: 'P2', name: 'Dự án B', investorCode: 'PN2', search: 'p2' }] });
    const a1 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P1', owner: 'Công ty A', bank: 'BIDV', number: '111' } });
    const a2 = await ctx.prisma.projectAccount.create({ data: { projectCode: 'P2', owner: 'Công ty B', bank: 'BIDV', number: '222' } });
    const line = await ctx.prisma.cashPlanLine.create({ data: { planned: true, direction: 'IN', month, entityCode: 'PN1', category: 'Thu bán hàng', amount: '1000', approvedAt: new Date(), createdById: user.id } });
    const today = vnDay(new Date());

    const r = (await http().post('/finance/receipts').set('Cookie', clerk).send({ receivedOn: today, amount: '300', accountId: a1.id, planLineId: line.id }).expect(201)).body;
    const edit = (b: object) => http().patch(`/finance/receipts/${r.id}`).set('Cookie', clerk).send(b);
    expect((await edit({ amount: '1000', voucherNo: 'GBC-1', content: 'Thu đợt 1', counterparty: 'Khách X' }).expect(200)).body).toMatchObject({ amount: '1000', voucherNo: 'GBC-1', content: 'Thu đợt 1', counterparty: 'Khách X' });
    await edit({ amount: '1001' }).expect(400);
    await edit({ accountId: a2.id }).expect(400);
    await edit({ amount: '400' }).expect(200);

    // Import: the template lists the open line; one good row, one over the remaining amount, one with another entity's account.
    const template = await http().get('/finance/receipts/import/template').set('Cookie', clerk).expect(200).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(template.body as ArrayBuffer);
    expect(wb.worksheets[0]!.getRow(2).getCell(1).value).toBe(line.id);
    const head = ['Mã khoản thu kế hoạch', 'Ngày thu', 'Số tiền', 'Tài khoản', 'Số chứng từ', 'Nội dung'];
    const file = await xlsx(head, [[line.id, today, '500', '111', 'GBC-2', 'Thu đợt 2'], [line.id, today, '700', '111', '', ''], [line.id, today, '1', '222', '', ''], [line.id, '', '', '', '', '']]);
    const preview = (await http().post('/finance/receipts/import/preview').set('Cookie', clerk).attach('file', file, 'thu.xlsx').expect(200)).body.rows;
    expect(preview.map((x: { row: number; status: string }) => [x.row, x.status])).toEqual([[2, 'ok'], [3, 'error'], [4, 'error']]);
    expect((await http().post('/finance/receipts/import/commit').set('Cookie', clerk).field('rows', '2,3').attach('file', file, 'thu.xlsx').expect(200)).body).toMatchObject({ created: 1, failed: [{ row: 3 }] });
    expect(await ctx.prisma.cashReceipt.findFirst({ where: { voucherNo: 'GBC-2' } })).toMatchObject({ planLineId: line.id, accountId: a1.id, content: 'Thu đợt 2' });

    // A closed month locks its receipts.
    await ctx.prisma.financeReport.create({ data: { kind: 'MONTH', period: month, figures: {}, approvedAt: new Date() } });
    await edit({ voucherNo: 'GBC-9' }).expect(409);
  });
});
