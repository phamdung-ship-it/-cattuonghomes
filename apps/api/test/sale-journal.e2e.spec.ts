import { partOf, withBalance } from '../src/sale/journal';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const bells = (userId: string, text: string) => ctx.prisma.notification.count({ where: { userId, title: { contains: text } } });

describe('sales: debt journal, unit statement, notes between sales and accounting, reminder calls, unit history', () => {
  beforeEach(async () => {
    await ctx.prisma.legalEntity.createMany({ data: [{ code: 'CTS', name: 'Công ty Cổ phần Cát Tường' }, { code: 'TNS', name: 'Công ty Thống Nhất' }] });
    await ctx.prisma.project.createMany({ data: [{ code: '07', name: 'Cát Tường Smart City', search: 'cts', investorCode: 'CTS' }, { code: '04', name: 'Thống Nhất', search: 'tn', investorCode: 'TNS' }] });
  });

  it('builds the journal from loaded lines and hand lines, splits house and furniture, keeps a running balance per unit', async () => {
    const { cookie: sales, user: seller } = await signInAs('gd', ['HOME-SAL-02']);
    const { cookie: clerk, user: accountant } = await signInAs('kt', ['HOME-FIN-02']);
    const imp = await ctx.prisma.saleLedgerImport.create({ data: { projectCode: '07', fileName: 'cong-no-cts.xlsx', stated: {}, importedById: accountant.id } });
    const imp4 = await ctx.prisma.saleLedgerImport.create({ data: { projectCode: '04', fileName: 'cong-no-tn.xlsx', stated: {}, importedById: accountant.id } });
    await ctx.prisma.saleLedgerLine.createMany({ data: [
      { importId: imp.id, projectCode: '07', section: 'SPA', house: 'K', unitCode: 'CTS-K-0201', customerName: 'Phan Anh Dũng', contractNo: 'HĐ-01', total: 1_000_000_000, dueToDate: 800_000_000, paid: 600_000_000, overdue: 200_000_000, remaining: 400_000_000 },
      { importId: imp.id, projectCode: '07', section: 'LEASE', house: 'K', unitCode: 'CTS-K-0299', customerName: 'Thuê', total: 1, dueToDate: 1, paid: 0, overdue: 1, remaining: 1 },
      { importId: imp4.id, projectCode: '04', section: 'SPA', house: 'N1', unitCode: 'TN_N1_0201', customerName: 'Hoàng E', total: 500_000_000, dueToDate: 500_000_000, paid: 500_000_000, overdue: 0, remaining: 0 },
    ] });

    const all = (await http().get('/sale/journal').set('Cookie', sales).expect(200)).body;
    // Lease rent stays on «Cho thuê».
    expect(all.total).toBe(2);
    expect(all.can.write).toBe(false);
    expect(all.entities.map((e: { code: string }) => e.code)).toEqual(['CTS', 'TNS']);
    const cts = (await http().get('/sale/journal?entity=CTS').set('Cookie', sales).expect(200)).body;
    expect(cts.items).toHaveLength(1);
    expect(cts.items[0]).toMatchObject({ unitCode: 'CTS-K-0201', entityName: 'Công ty Cổ phần Cát Tường', due: 800_000_000, paid: 600_000_000, balance: 200_000_000, source: 'FILE' });

    const line = { projectCode: '07', unitCode: 'CTS-K-0201', on: '2026-11-20', text: 'Phải thu tiền nội thất gói cơ bản', debitAccount: '131', creditAccount: '5111', amount: 120_000_000, part: 'FURNITURE' };
    await http().post('/sale/journal').set('Cookie', sales).send(line).expect(403);
    expect((await http().post('/sale/journal').set('Cookie', clerk).send({ ...line, debitAccount: '', creditAccount: '' }).expect(400)).body.message).toContain('ít nhất một tài khoản');
    expect((await http().post('/sale/journal').set('Cookie', clerk).send({ ...line, unitCode: 'CTS-X-9' }).expect(400)).body.message).toContain('Không có căn');
    const due = (await http().post('/sale/journal').set('Cookie', clerk).send(line).expect(201)).body;
    const paid = (await http().post('/sale/journal').set('Cookie', clerk).send({ ...line, on: '2026-11-22', text: 'Thu tiền nội thất', debitAccount: '112', creditAccount: '131', amount: 50_000_000 }).expect(201)).body;
    await http().patch(`/sale/journal/${paid.id}`).set('Cookie', clerk).send({ amount: 70_000_000 }).expect(200);

    const unit = (await http().get('/sale/journal/unit?project=07&unit=CTS-K-0201').set('Cookie', sales).expect(200)).body;
    expect(unit.rows.map((r: { balance: number }) => r.balance)).toEqual([200_000_000, 320_000_000, 250_000_000]);
    expect(unit.totals).toMatchObject({ houseDue: 800_000_000, housePaid: 600_000_000, furnitureDue: 120_000_000, furniturePaid: 70_000_000, balance: 250_000_000 });
    expect(unit.project.investor.code).toBe('CTS');
    expect(unit.customer).toBe('Phan Anh Dũng');

    // The window cuts the rows shown, never the balance carried in.
    const late = (await http().get('/sale/journal?from=2026-11-21&to=2026-11-23').set('Cookie', sales).expect(200)).body;
    expect(late.items).toHaveLength(1);
    expect(late.items[0]).toMatchObject({ paid: 70_000_000, balance: 250_000_000, source: 'MANUAL', entryId: paid.id });

    await http().delete(`/sale/journal/${due.id}`).set('Cookie', sales).expect(403);
    await http().delete(`/sale/journal/${due.id}`).set('Cookie', clerk).expect(204);
    expect(await ctx.prisma.saleJournalEntry.count()).toBe(1);
    void seller;
  });

  it('a contract taken over from the workbook keeps its opening line in the journal and books only money received in the app', async () => {
    const { cookie: sales, user: seller } = await signInAs('gd', ['HOME-SAL-02']);
    const imp = await ctx.prisma.saleLedgerImport.create({ data: { projectCode: '07', fileName: 'cong-no-cts.xlsx', stated: {}, importedById: seller.id } });
    await ctx.prisma.saleLedgerLine.create({ data: { importId: imp.id, projectCode: '07', section: 'AGREEMENT', house: 'K', unitCode: 'CTS-K-0201', customerName: 'Phan Anh Dũng', contractNo: 'VBTT-01', total: 1_000_000_000, dueToDate: 800_000_000, paid: 600_000_000, overdue: 200_000_000, remaining: 400_000_000, titleStatus: 'Đã ra sổ' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '07', code: 'CTS-K-0201', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-2026-0001', name: 'Phan Anh Dũng' } });
    const k = await ctx.prisma.saleContract.create({ data: {
      code: 'HDMB-2026-0001', kind: 'AGREEMENT', contractNo: 'VBTT-01', projectCode: '07', unitId: unit.id, customerId: customer.id, salesUserId: seller.id, createdById: seller.id,
      price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date('2024-05-02'), legacy: true,
      installments: { create: [
        { no: 1, title: 'Đã đến hạn đến ngày chốt sổ công nợ', amount: 800_000_000, paidAmount: 600_000_000, dueOn: new Date('2026-11-23') },
        { no: 2, title: 'Chưa đến hạn (ngày theo hợp đồng giấy)', amount: 200_000_000, dueOn: new Date('2099-12-31') },
      ] },
    }, include: { installments: true } });
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-2026-0001', contractId: k.id, installmentId: k.installments[0]!.id, amount: 50_000_000, paidOn: new Date('2026-11-25'), createdById: seller.id } });

    const rows = (await http().get('/sale/journal/unit?project=07&unit=CTS-K-0201').set('Cookie', sales).expect(200)).body.rows as { source: string; debitAccount: string }[];
    // No 131/5111 revenue line: MISA already holds it.
    expect(rows.map((r) => [r.source, r.debitAccount])).toEqual([['FILE', ''], ['RECEIPT', '112']]);

    const debt = (await http().get('/sale/receivables?project=07').set('Cookie', sales).expect(200)).body.rows as Record<string, unknown>[];
    expect(debt).toHaveLength(1);
    expect(debt[0]).toMatchObject({ source: 'APP', section: 'AGREEMENT', signedOn: '2024-05-02', titleStatus: 'Đã ra sổ', total: 1_000_000_000, dueToDate: 800_000_000, paid: 600_000_000 });
  });

  it('carries a question from sales to accounting and back, with bells and a status only the receiver moves on', async () => {
    const { cookie: sales, user: seller } = await signInAs('gd', ['HOME-SAL-02']);
    const { cookie: clerk, user: accountant } = await signInAs('kt', ['HOME-FIN-02']);
    await ctx.prisma.saleUnit.create({ data: { projectCode: '07', code: 'CTS-K-0202', kind: 'Căn hộ' } });

    const q = (await http().post('/sale/debt-notes').set('Cookie', sales).send({ projectCode: '07', unitCode: 'CTS-K-0202', body: 'Khách báo đã chuyển 200 triệu ngày 20/11, kế toán kiểm tra giúp' }).expect(201)).body;
    expect(q).toMatchObject({ side: 'SALES', status: 'NEW' });
    expect(await bells(accountant.id, 'Kinh doanh hỏi về công nợ căn CTS-K-0202')).toBe(1);
    await http().patch(`/sale/debt-notes/${q.id}`).set('Cookie', sales).send({ status: 'IN_PROGRESS' }).expect(403);
    await http().patch(`/sale/debt-notes/${q.id}`).set('Cookie', clerk).send({ status: 'IN_PROGRESS' }).expect(200);
    expect((await http().get('/sale/debt-notes').set('Cookie', clerk).expect(200)).body.total).toBe(1);

    await http().post('/sale/debt-notes').set('Cookie', clerk).send({ projectCode: '07', unitCode: 'CTS-K-0202', body: 'Đã thấy tiền về, ghi sổ hôm nay', parentId: q.id }).expect(201);
    expect(await bells(seller.id, 'Kế toán trả lời về công nợ căn CTS-K-0202')).toBe(1);
    expect((await ctx.prisma.saleDebtNote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe('ANSWERED');
    expect((await http().post('/sale/debt-notes').set('Cookie', clerk).send({ projectCode: '07', unitCode: 'CTS-K-0299', body: 'x', parentId: q.id }).expect(400)).body.message).toContain('cùng căn');

    await http().patch(`/sale/debt-notes/${q.id}`).set('Cookie', sales).send({ status: 'CLOSED' }).expect(200);
    expect((await http().post('/sale/debt-notes').set('Cookie', clerk).send({ projectCode: '07', unitCode: 'CTS-K-0202', body: 'x', parentId: q.id }).expect(409)).body.message).toContain('đã đóng');
    const unit = (await http().get('/sale/journal/unit?project=07&unit=CTS-K-0202').set('Cookie', sales).expect(200)).body;
    expect(unit.notes).toHaveLength(1);
    expect(unit.notes[0].replies).toHaveLength(1);
  });

  it('logs reminder calls and lists a unit\'s sales history', async () => {
    const { cookie: sales, user: seller } = await signInAs('gd', ['HOME-SAL-02']);
    const { cookie: other } = await signInAs('gd2', ['HOME-SAL-02']);
    const { cookie: reader } = await signInAs('ks', ['HOME-IC-01']);
    const u = await ctx.prisma.saleUnit.create({ data: { projectCode: '07', code: 'CTS-K-0203', kind: 'Căn hộ' } });

    const at = new Date(Date.now() - 3_600_000).toISOString();
    await http().post('/sale/debt-calls').set('Cookie', reader).send({ projectCode: '07', unitCode: 'CTS-K-0203', calledAt: at, outcome: 'Hẹn trả' }).expect(403);
    await http().post('/sale/debt-calls').set('Cookie', sales).send({ projectCode: '07', unitCode: 'CTS-K-0203', calledAt: new Date(Date.now() + 86_400_000).toISOString(), outcome: 'x' }).expect(400);
    const call = (await http().post('/sale/debt-calls').set('Cookie', sales).send({ projectCode: '07', unitCode: 'CTS-K-0203', calledAt: at, outcome: 'Khách hẹn chuyển khoản cuối tuần', promisedOn: '2099-01-01' }).expect(201)).body;
    await http().delete(`/sale/debt-calls/${call.id}`).set('Cookie', other).expect(403);
    expect((await http().get('/sale/journal/unit?project=07&unit=CTS-K-0203').set('Cookie', reader).expect(200)).body.calls[0]).toMatchObject({ outcome: 'Khách hẹn chuyển khoản cuối tuần', promisedOn: '2099-01-01' });

    const base = { projectCode: '07', unitCode: 'CTS-K-0203', calledAt: at, outcome: 'Hẹn trả' };
    await http().post('/sale/debt-calls').set('Cookie', sales).send({ ...base, channel: 'FAX' }).expect(400);
    expect((await http().post('/sale/debt-calls').set('Cookie', sales).send({ ...base, promiseStatus: 'KEPT' }).expect(400)).body.message).toContain('cam kết');
    const promise = (await http().post('/sale/debt-calls').set('Cookie', sales).send({ ...base, channel: 'ZALO', answeredBy: 'Vợ chủ hộ', response: 'Chờ lương tháng 12', promisedAmount: 50_000_000, promisedOn: '2099-02-01' }).expect(201)).body;
    expect(promise.promiseStatus).toBe('PENDING');
    await http().patch(`/sale/debt-calls/${promise.id}`).set('Cookie', sales).send({ promiseStatus: 'PARTIAL' }).expect(200);
    await http().patch(`/sale/debt-calls/${call.id}`).set('Cookie', reader).send({ promiseStatus: 'KEPT' }).expect(403);
    const logged = (await http().get('/sale/journal/unit?project=07&unit=CTS-K-0203').set('Cookie', reader).expect(200)).body.calls.find((c: { id: string }) => c.id === promise.id);
    expect(logged).toMatchObject({ channelLabel: 'Zalo', answeredBy: 'Vợ chủ hộ', response: 'Chờ lương tháng 12', promisedAmount: 50_000_000, promiseStatus: 'PARTIAL', promiseStatusLabel: 'Trả một phần' });

    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '07', code: 'BG-07-01', name: 'Đợt 1', version: 1, status: 'ACTIVE', effectiveFrom: new Date('2026-03-01'), createdById: seller.id } });
    await ctx.prisma.salePriceItem.create({ data: { priceListId: list.id, unitId: u.id, price: 2_000_000_000 } });
    await ctx.prisma.saleChangeLog.create({ data: { tableName: 'sale_unit', rowId: u.id, unitId: u.id, field: 'status', before: 'NOT_LAUNCHED', after: 'AVAILABLE', at: new Date('2026-03-02') } });
    const h = (await http().get(`/sale/units/${u.id}/history`).set('Cookie', reader).expect(200)).body;
    expect(h.events.map((e: { kind: string }) => e.kind)).toEqual(['CHANGE', 'PRICE']);
    expect(h.events[1]).toMatchObject({ title: 'Bảng giá Đợt 1 (lần 1)', amount: 2_000_000_000 });
  });

  it('tells furniture from house money and orders a day\'s lines debt first', () => {
    expect(partOf('Đợt 3 · Tiền nội thất')).toBe('FURNITURE');
    expect(partOf('Đợt 2 · Tiền nhà')).toBe('HOUSE');
    const base = { project: '07', unitCode: 'A', customer: '', contractNo: '', entity: '', entityName: '', text: '', debitAccount: '', creditAccount: '', amount: 0, part: 'HOUSE' as const, interest: 0, entryId: null };
    const rows = withBalance([
      { ...base, id: 'r', on: '2026-01-01', due: 0, paid: 10, source: 'RECEIPT' },
      { ...base, id: 'i', on: '2026-01-01', due: 10, paid: 0, source: 'INSTALLMENT' },
    ]);
    expect(rows.map((r) => [r.id, r.balance])).toEqual([['i', 10], ['r', 0]]);
  });
});
