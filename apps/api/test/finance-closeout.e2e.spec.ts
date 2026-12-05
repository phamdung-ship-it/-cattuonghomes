import ExcelJS from 'exceljs';
import { financeReminders } from '../src/finance/reminders';
import { addMonths } from '../src/finance/rules';
import { DocumentReader } from '../src/intake/reader';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

describe('finance close-out (QT-TC-01…05, FI-02/03/07, BC-M-03)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  });

  const approveAll = async (approval: string, people: string[]) => {
    for (const cookie of people) await http().post(`/approvals/${approval}/approve`).set('Cookie', cookie).send({}).expect(200);
  };
  const spend = (code: string, data: Record<string, unknown> = {}) => ctx.prisma.spendRequest.create({
    data: { code, kind: 'EXPENSE', payee: 'Công ty In A', purpose: 'In hồ sơ', amount: '10000000', dueOn: new Date(today), status: 'APPROVED', submittedAt: new Date(), createdById: (data.createdById as string) ?? '00000000-0000-0000-0000-000000000000', ...data },
  });

  it('gathers approved requests into a bank order signed in two layers, then pays them on sending', async () => {
    const { cookie: clerk, user } = await signInAs('ktt2', ['HOME-FIN-02']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    await ctx.prisma.partner.create({ data: { taxCode: '0101010101', name: 'Công ty In A', role: 'Nhà cung cấp', bank: 'Vietcombank', accountNo: '0011 0044 5566' } });
    const a = await spend('DNC-T-0001', { createdById: user.id });
    const b = await spend('DNC-T-0002', { payee: 'Nguyễn Văn B', bankAccount: '1903 5566 7788 Techcombank', amount: '3000000', createdById: user.id });
    const c = await spend('DNC-T-0003', { payee: 'Không rõ', createdById: user.id });

    const list = (await http().get('/finance/transfers').set('Cookie', clerk).expect(200)).body;
    expect(list.candidates.find((x: { id: string }) => x.id === a.id)).toMatchObject({ bank: 'Vietcombank', accountNo: '001100445566' });
    expect(list.candidates.find((x: { id: string }) => x.id === b.id)).toMatchObject({ bank: 'Techcombank', accountNo: '190355667788' });
    expect((await http().post('/finance/transfers').set('Cookie', clerk).send({ account: 'BIDV 123', items: [{ requestId: c.id }] }).expect(400)).body.message).toContain('thiếu ngân hàng');
    await http().post('/finance/transfers').set('Cookie', chief).send({ account: 'BIDV 123', items: [{ requestId: a.id }] }).expect(403);

    const order = (await http().post('/finance/transfers').set('Cookie', clerk).send({ account: 'BIDV 123', items: [{ requestId: a.id }, { requestId: b.id, amount: '1000000' }] }).expect(201)).body;
    expect(order.code).toMatch(/^LCT-\d{4}-0001$/);
    // What is in a live order is not offered again; a part left over still is.
    const after = (await http().get('/finance/transfers').set('Cookie', clerk).expect(200)).body.candidates;
    expect(after.map((x: { id: string }) => x.id)).not.toContain(a.id);
    expect(after.find((x: { id: string }) => x.id === b.id).left).toBe('2000000');
    await http().get(`/finance/transfers/${order.id}/file.xlsx`).set('Cookie', clerk).expect(409);

    const sent = (await http().post(`/finance/transfers/${order.id}/submit`).set('Cookie', clerk).expect(201)).body;
    const steps = await ctx.prisma.approvalStep.findMany({ where: { requestId: sent.approvalRequestId }, orderBy: { order: 'asc' } });
    expect(steps.map((s) => s.positionCode)).toEqual(['HOME-FIN-01', 'HOME-BOD-01']);
    await approveAll(sent.approvalRequestId, [chief, boss]);
    const file = await http().get(`/finance/transfers/${order.id}/file.xlsx`).set('Cookie', clerk).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (d: Buffer) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as never);
    expect(wb.worksheets[0]!.getRow(2).getCell(3).value).toBe('001100445566');

    await http().post(`/finance/transfers/${order.id}/sent`).set('Cookie', clerk).send({ sentOn: today }).expect(201);
    expect((await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('PAID');
    expect((await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('PAID_PART');
    expect(await ctx.prisma.spendPayment.count({ where: { voucherNo: order.code } })).toBe(2);
    await http().post(`/finance/transfers/${order.id}/sent`).set('Cookie', clerk).send({ sentOn: today }).expect(409);
  });

  it('closes a month when the chief accountant approves its report, and opens it again on request', async () => {
    const { cookie: clerk, user } = await signInAs('ktt2', ['HOME-FIN-02']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    await signInAs('gd', ['HOME-BOD-01']);
    const last = addMonths(today.slice(0, 7), -1);
    const s = await spend('DNC-T-0010', { createdById: user.id });

    await http().post('/finance/reports').set('Cookie', clerk).send({ kind: 'MONTH', period: today.slice(0, 7) }).expect(409);
    const report = (await http().post('/finance/reports').set('Cookie', clerk).send({ kind: 'MONTH', period: last }).expect(201)).body;
    expect(report.figures).toMatchObject({ kind: 'MONTH', period: last, from: `${last}-01` });
    expect((await http().get('/finance/reports?kind=MONTH').set('Cookie', clerk).expect(200)).body).toMatchObject({ last, lastMissing: false, canApprove: false });
    await http().patch(`/finance/reports/${report.id}`).set('Cookie', clerk).send({ note: 'Không có kiến nghị' }).expect(200);
    await http().post(`/finance/reports/${report.id}/approve`).set('Cookie', clerk).expect(403);
    // No MISA costs for the month yet: closing would freeze zeros.
    expect((await http().post(`/finance/reports/${report.id}/approve`).set('Cookie', chief).expect(409)).body.message).toContain('Chưa có số phát sinh');
    await ctx.prisma.ledgerActual.create({ data: { month: last, amount: 5_000_000 } });
    await http().post(`/finance/reports/${report.id}/approve`).set('Cookie', chief).expect(201);
    await http().patch(`/finance/reports/${report.id}`).set('Cookie', clerk).send({ note: 'sửa' }).expect(409);

    const closedDay = `${last}-15`;
    expect((await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', clerk).send({ paidOn: closedDay, amount: '1000000', account: 'BIDV 111' }).expect(409)).body.message).toContain('đã khoá sổ');
    await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', clerk).send({ paidOn: today, amount: '1000000', account: 'BIDV 111' }).expect(201);
    await http().post(`/finance/reports/${report.id}/reopen`).set('Cookie', chief).expect(201);
    await http().post(`/finance/spends/${s.id}/pay`).set('Cookie', clerk).send({ paidOn: closedDay, amount: '1000000', account: 'BIDV 111' }).expect(201);
  });

  it('moves budget between lines: up to 10% to BOD-01, more to the group; only uncommitted money moves', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const make = (name: string, amount: string) => ctx.prisma.budgetLine.create({ data: { scope: 'PROJECT', projectCode: '08', name, amount, approvedAt: new Date() } });
    const from = await make('Tư vấn', '1000000000');
    const to = await make('Bảo hiểm', '100000000');
    const other = await ctx.prisma.budgetLine.create({ data: { scope: 'OPERATING', fiscalYear: 2026, name: 'Văn phòng', amount: '5000000', approvedAt: new Date() } });
    await ctx.prisma.contract.create({ data: { projectCode: '08', number: 'HĐ-TV', name: 'Tư vấn', contractor: 'TV', value: '950000000', status: 'ACTIVE', budgetLineId: from.id } });

    await http().post('/finance/budgets/transfer').set('Cookie', qs).send({ fromId: from.id, toId: other.id, amount: '1000', reason: 'x' }).expect(400);
    expect((await http().post('/finance/budgets/transfer').set('Cookie', qs).send({ fromId: from.id, toId: to.id, amount: '60000000', reason: 'x' }).expect(400)).body.message).toContain('50000000');
    const small = (await http().post('/finance/budgets/transfer').set('Cookie', qs).send({ fromId: from.id, toId: to.id, amount: '40000000', reason: 'Tăng phí bảo hiểm' }).expect(201)).body;
    expect(small.percent).toBe(4);
    const steps = await ctx.prisma.approvalStep.findMany({ where: { requestId: small.approvalId }, orderBy: { order: 'asc' } });
    expect(steps.map((s) => s.positionCode)).toEqual(['HOME-FIN-01', 'HOME-BOD-01']);
    await http().post('/finance/budgets/transfer').set('Cookie', qs).send({ fromId: from.id, toId: to.id, amount: '1000', reason: 'x' }).expect(409);
    await approveAll(small.approvalId, [chief, boss]);
    expect((await ctx.prisma.budgetLine.findUniqueOrThrow({ where: { id: from.id } })).amount.toFixed(0)).toBe('960000000');
    expect((await ctx.prisma.budgetLine.findUniqueOrThrow({ where: { id: to.id } })).amount.toFixed(0)).toBe('140000000');

    // From the smaller line, a fifth of it goes past BOD-01.
    const big = (await http().post('/finance/budgets/transfer').set('Cookie', qs).send({ fromId: to.id, toId: from.id, amount: '28000000', reason: 'Trả lại' }).expect(201)).body;
    const bigSteps = await ctx.prisma.approvalStep.findMany({ where: { requestId: big.approvalId }, orderBy: { order: 'asc' } });
    expect(bigSteps.length).toBe(3);
    // Turned down, the pair of amounts is dropped together.
    await http().post(`/approvals/${big.approvalId}/reject`).set('Cookie', chief).send({ note: 'Không' }).expect(200);
    await http().get('/finance/budgets?scope=PROJECT&project=08').set('Cookie', chief).expect(200);
    expect((await ctx.prisma.budgetLine.findUniqueOrThrow({ where: { id: to.id } }))).toMatchObject({ pendingAmount: null, approvalRequestId: null });
  });

  it('reads an invoice and flags a seller that is not the payee and an invoice already used', async () => {
    const { cookie: staff, user } = await signInAs('nv', ['HOME-PMO-02']);
    await ctx.prisma.partner.create({ data: { taxCode: '0101010101', name: 'Công ty In A', role: 'Nhà cung cấp', bank: 'VCB', accountNo: '1' } });
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    vi.spyOn(reader, 'invoice').mockResolvedValue({ isInvoice: true, number: '123', series: '1C26TAA', issuedOn: today, sellerName: 'Công ty B', sellerTaxCode: '0202020202', buyerTaxCode: '', beforeTax: 9000000, vat: 900000, total: 9900000 });
    const one = await spend('DNC-T-0020', { status: 'DRAFT', submittedAt: null, createdById: user.id });
    const two = await spend('DNC-T-0021', { status: 'DRAFT', submittedAt: null, createdById: user.id });
    const upload = async (id: string) => (await http().post('/files').set('Cookie', staff).field('ownerType', 'spend').field('ownerId', id).attach('file', Buffer.from('HOA DON GTGT so 123'), 'hd.txt').expect(201)).body.id as string;
    const f1 = await upload(one.id);
    const read = (await http().post(`/finance/spends/${one.id}/invoices/${f1}/read`).set('Cookie', staff).expect(201)).body;
    expect(read.issues.join(' ')).toContain('0202020202');
    expect(read.issues.join(' ')).toContain('lớn hơn tổng hoá đơn');
    const f2 = await upload(two.id);
    const again = (await http().post(`/finance/spends/${two.id}/invoices/${f2}/read`).set('Cookie', staff).expect(201)).body;
    expect(again.issues.join(' ')).toContain('DNC-T-0020');
    const view = (await http().get(`/finance/spends/${one.id}/invoices`).set('Cookie', staff).expect(200)).body;
    expect(view).toMatchObject({ invoiced: '9900000', canRead: true });
    expect(view.files[0].invoice.number).toBe('123');
    await http().get(`/finance/spends/${one.id}/invoices`).set('Cookie', (await signInAs('kd', ['HOME-SAL-02'])).cookie).expect(403);
  });

  it('flags requests past their time limit, plays cash scenarios and exports the catalogues for MISA', async () => {
    const { cookie: clerk, user } = await signInAs('ktt2', ['HOME-FIN-02']);
    await spend('DNC-T-0030', { submittedAt: new Date(Date.now() - 5 * 86_400_000), createdById: user.id });
    await spend('DNC-T-0031', { kind: 'CONTRACT_PAYMENT', submittedAt: new Date(Date.now() - 5 * 86_400_000), createdById: user.id });
    const list = (await http().get('/finance/spends').set('Cookie', clerk).expect(200)).body;
    expect(list.slaLate).toBe(1);
    expect(list.items.find((s: { code: string }) => s.code === 'DNC-T-0030').slaLate).toBe(true);

    const month = addMonths(today.slice(0, 7), 1);
    await ctx.prisma.cashPlanLine.create({ data: { month, direction: 'IN', category: 'Thu bán hàng', amount: '1000000000' } });
    const base = (await http().get('/finance/cash').set('Cookie', clerk).expect(200)).body;
    const worse = (await http().get('/finance/cash?inDelay=1&inCut=50').set('Cookie', clerk).expect(200)).body;
    expect(base.rows[1].inflow).toBe('1000000000');
    expect(worse.rows[1].inflow).toBe('0');
    expect(worse.rows[2].inflow).toBe('500000000');
    expect(base.forecast90.inflow).toBe('1000000000');
    expect((await http().get('/finance/cash/weekly').set('Cookie', clerk).expect(200)).body.weeks).toHaveLength(4);

    await ctx.prisma.work.create({ data: { code: '08.CT01', projectCode: '08', name: 'Chung cư CT01' } });
    const file = await http().get('/finance/misa/catalogs.xlsx').set('Cookie', clerk).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (d: Buffer) => chunks.push(d)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Cong trinh', 'Doi tuong', 'Khoan muc chi phi']);
    expect(wb.worksheets[0]!.getRow(3).getCell(1).value).toBe('08.CT01');
  });

  it('tells BOD-01 once of an advance sixty days past its settle-by date, and drafts last month on the 1st', async () => {
    const { user: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { user: staff } = await signInAs('nv', ['HOME-PMO-02']);
    await ctx.prisma.spendRequest.create({ data: { code: 'DNC-T-0040', kind: 'ADVANCE', payee: 'Trần Thu Hà', purpose: 'Công tác', amount: '2000000', dueOn: new Date(addDays(today, -95)), settleBy: new Date(addDays(today, -65)), status: 'PAID', createdById: staff.id } });
    const notifications = ctx.app.get(NotificationsService);
    const at = new Date(`${today}T03:00:00Z`);
    await financeReminders(ctx.app.get(PrismaService), notifications, at);
    await financeReminders(ctx.app.get(PrismaService), notifications, at);
    const bells = await ctx.prisma.notification.findMany({ where: { userId: boss.id, title: { contains: 'DNC-T-0040' } } });
    expect(bells).toHaveLength(1);
    expect(await ctx.prisma.financeReport.count({ where: { kind: 'MONTH', period: addMonths(today.slice(0, 7), -1) } })).toBe(1);
  });
});
