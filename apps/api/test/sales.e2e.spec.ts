import ExcelJS from 'exceljs';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { expireHolds } from '../src/sale/bookings.controller';
import { salesFigures } from '../src/sale/metrics';
import { receiptReminders } from '../src/sale/receipts.controller';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

describe('sales: SL-01 price rounds, SL-02 launch gate, SL-04 hold → deposit → contract, SL-05 receipts', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  });

  const approve = async (id: string, people: [string, string?][]) => {
    for (const [cookie, note] of people) await http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send(note ? { note } : {}).expect(200);
  };

  async function setUp() {
    const { cookie: head, user: headUser } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { cookie: sales, user: salesUser } = await signInAs('nvkd', ['HOME-SAL-02']);
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const unit = (code: string, listPrice: number) => http().post('/sale/units').set('Cookie', head).send({ projectCode: '08', block: 'LK01', code, kind: 'Nhà liền kề', landArea: 90, floorArea: 315, direction: 'Đông Nam', listPrice }).expect(201).then((r) => r.body as { id: string });
    const a = await unit('LK01-01', 6_000_000_000);
    const b = await unit('LK01-02', 5_000_000_000);
    // Their sales staff create units too; marketing does not.
    const { cookie: marketing } = await signInAs('mkt', ['HOME-SAL-03']);
    await http().post('/sale/units').set('Cookie', marketing).send({ projectCode: '08', code: 'X', kind: 'Nhà liền kề' }).expect(403);

    // SL-01: the first round starts from the list prices; its policies and plan are approved with it.
    const list = (await http().post('/sale/price-lists').set('Cookie', head).send({ projectCode: '08', name: 'Đợt 1' }).expect(201)).body;
    expect(list.code).toBe('BG-08-01');
    await http().post('/sale/price-lists').set('Cookie', head).send({ projectCode: '08', name: 'Đợt 2' }).expect(409);
    const detail = (await http().get(`/sale/price-lists/${list.id}`).set('Cookie', head).expect(200)).body;
    expect(detail.rows.map((r: { price: number }) => r.price)).toEqual([6_000_000_000, 5_000_000_000]);
    await http().post(`/sale/price-lists/${list.id}/adjust`).set('Cookie', head).send({ percent: 10, block: 'LK01' }).expect(201);
    await http().put(`/sale/price-lists/${list.id}/items`).set('Cookie', head).send({ items: [{ unitId: a.id, price: 6_600_000_000, vatRate: 10, deposit: 200_000_000 }] }).expect(200);
    const discount = (await http().post(`/sale/price-lists/${list.id}/policies`).set('Cookie', head).send({ kind: 'DISCOUNT', name: 'Thanh toán sớm', percent: 2 }).expect(201)).body;
    // The same discount twice could be ticked together and stack; it is edited, not added again.
    await http().post(`/sale/price-lists/${list.id}/policies`).set('Cookie', head).send({ kind: 'DISCOUNT', name: ' thanh toán  SỚM', percent: 2 }).expect(409);
    // BR-KD-21: a plan short of 100 % saves with a warning; it only blocks the submission.
    const short = (await http().post(`/sale/price-lists/${list.id}/policies`).set('Cookie', head).send({ kind: 'PAYMENT_PLAN', name: 'Lệch', plan: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 60, days: 90 }] }).expect(201)).body;
    expect(short.warning).toContain('đang 90%');
    await http().delete(`/sale/policies/${short.id}`).set('Cookie', head).expect(200);
    const plan = (await http().post(`/sale/price-lists/${list.id}/policies`).set('Cookie', head).send({ kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 40, days: 90 }, { title: 'Bàn giao', percent: 30, days: 365 }] }).expect(201)).body;
    const gift = (await http().post(`/sale/price-lists/${list.id}/policies`).set('Cookie', head).send({ kind: 'GIFT', name: 'Quà', gift: 'Gói nội thất 100 triệu' }).expect(201)).body;
    // AC-KD-06: the policy needs a sale notice in force for the project.
    expect((await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', head).expect(409)).body.message).toContain('thông báo mở bán đang áp dụng');
    await ctx.prisma.saleNotice.create({ data: { code: 'TB-MOBAN-2026-0001', projectCode: '08', title: 'Mở bán LK01', unitIds: [a.id, b.id], status: 'ISSUED', decidedAt: new Date(), createdById: headUser.id } });
    const submitted = (await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', head).expect(201)).body;
    await approve(submitted.approvalRequestId, [[chief], [legal], [boss], [boss, 'Nghị quyết HĐQT 15/2026']]);
    const lists = (await http().get('/sale/price-lists?project=08').set('Cookie', sales).expect(200)).body;
    expect(lists.items[0]).toMatchObject({ status: 'ACTIVE', count: 2 });
    // A later round starts from the round in force (prices and policies) unless the dialog asks for list prices (the approved
    // round wrote its prices back to the units) and no policies.
    const fresh = (await http().post('/sale/price-lists').set('Cookie', head).send({ projectCode: '08', name: 'Đợt 2', prices: 'LIST', copyPolicies: false }).expect(201)).body;
    const freshDetail = (await http().get(`/sale/price-lists/${fresh.id}`).set('Cookie', head).expect(200)).body;
    expect([freshDetail.rows.map((r: { price: number }) => r.price), freshDetail.policies.length]).toEqual([[6_600_000_000, 5_500_000_000], 0]);
    await http().delete(`/sale/price-lists/${fresh.id}`).set('Cookie', head).expect(200);
    const copied = (await http().post('/sale/price-lists').set('Cookie', head).send({ projectCode: '08', name: 'Đợt 2' }).expect(201)).body;
    const copiedDetail = (await http().get(`/sale/price-lists/${copied.id}`).set('Cookie', head).expect(200)).body;
    expect([copiedDetail.rows[0].price, copiedDetail.policies.length]).toEqual([6_600_000_000, 3]);
    await http().delete(`/sale/price-lists/${copied.id}`).set('Cookie', head).expect(200);
    expect(Number((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: b.id } })).listPrice)).toBe(5_500_000_000);

    await http().post('/sale/units/launch').set('Cookie', head).send({ unitIds: [a.id, b.id] }).expect(201);
    return { head, headUser, sales, salesUser, marketing, legal, chief, clerk, boss, a, b, plan, discount, gift };
  }

  it('holds a unit once, asks for the extra discount, deposits, draws the contract, sends edits to Pháp chế and signs only when the project may sell', async () => {
    const { sales, salesUser, legal, boss, head, a, b, plan, discount, gift } = await setUp();
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567', idNo: '001090012345', address: 'Hà Nội' } });
    const other = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0002', name: 'Trần Thị Bình', phone: '0912345678' } });

    const quote = (await http().post('/sale/bookings/quote').set('Cookie', sales).send({ unitId: a.id, customerId: customer.id, policyIds: [discount.id, gift.id], planId: plan.id, extraDiscount: 66_000_000 }).expect(201)).body;
    expect(quote).toMatchObject({ basePrice: '6600000000', policyDiscount: '132000000', netPrice: '6402000000', extraPercent: 1, needsApproval: true });
    await http().post('/sale/bookings').set('Cookie', sales).send({ unitId: a.id, customerId: customer.id, planId: plan.id, extraDiscount: 66_000_000 }).expect(400);
    const held = (await http().post('/sale/bookings').set('Cookie', sales).send({ unitId: a.id, customerId: customer.id, policyIds: [discount.id, gift.id], planId: plan.id, extraDiscount: 66_000_000, extraReason: 'Khách mua 2 căn' }).expect(201)).body;
    expect(held).toMatchObject({ status: 'PENDING_APPROVAL', code: `GC-${today.slice(0, 4)}-0001` });
    await http().post('/sale/bookings').set('Cookie', sales).send({ unitId: a.id, customerId: other.id, planId: plan.id }).expect(409);
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('RESERVED');

    // ≤ 3 %: SAL-01 checks, BOD-01 approves.
    const ask = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'SALE_DISCOUNT' }, include: { steps: true } });
    expect(ask.steps.map((s) => s.positionCode)).toEqual(['HOME-SAL-01', 'HOME-BOD-01']);
    await http().post(`/sale/bookings/${held.id}/deposit`).set('Cookie', sales).send({ amount: 200_000_000, on: today, method: 'BANK' }).expect(409);
    await approve(ask.id, [[head], [boss]]);
    await http().post(`/sale/bookings/${held.id}/deposit`).set('Cookie', sales).send({ amount: 100_000_000, on: today, method: 'BANK' }).expect(400);
    await http().post(`/sale/bookings/${held.id}/deposit`).set('Cookie', sales).send({ amount: 200_000_000, on: today, method: 'BANK', bankRef: 'FT001' }).expect(201);
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('DEPOSITED');
    const agreement = (await http().get(`/sale/bookings/${held.id}/agreement`).set('Cookie', sales).expect(200)).body;
    expect(agreement.body).toContain('Nguyễn Văn An');
    expect(agreement.body).toContain('Gói nội thất 100 triệu');

    // A hold past its time turns «Quá hạn» and keeps the unit until the head of sales releases it; the staff cannot.
    const lapsed = (await http().post('/sale/bookings').set('Cookie', sales).send({ unitId: b.id, customerId: other.id, planId: plan.id }).expect(201)).body;
    await ctx.prisma.saleBooking.update({ where: { id: lapsed.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireHolds(ctx.prisma)).toBe(1);
    expect((await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: lapsed.id } })).status).toBe('EXPIRED');
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('RESERVED');
    await http().post(`/sale/bookings/${lapsed.id}/cancel`).set('Cookie', sales).send({ reason: 'Khách không đến' }).expect(403);
    await http().post(`/sale/bookings/${lapsed.id}/cancel`).set('Cookie', boss).send({ reason: 'Khách không đến' }).expect(201);
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('AVAILABLE');

    // Net 6 402 000 000 + VAT 10 % = 7 042 200 000.
    const created = (await http().post('/sale/contracts').set('Cookie', sales).send({ bookingId: held.id }).expect(201)).body;
    let c = (await http().get(`/sale/contracts/${created.id}`).set('Cookie', sales).expect(200)).body;
    expect(c).toMatchObject({ total: '7042200000', status: 'DRAFT', edited: false, eligible: true }); // Khối projects sign without the legal launch checklist, as the Khối's own app does.
    expect(c.body).toContain('Đợt 2: Đợt 2, 40 %');
    await http().put(`/sale/contracts/${created.id}/body`).set('Cookie', sales).send({ body: `${c.body}\nĐiều 6. Bên bán hỗ trợ phí chuyển nhượng.` }).expect(200);
    await http().post(`/sale/contracts/${created.id}/ready`).set('Cookie', sales).expect(201);
    await http().post(`/sale/contracts/${created.id}/review`).set('Cookie', sales).send({ ok: true }).expect(403);
    await http().post(`/sale/contracts/${created.id}/review`).set('Cookie', legal).send({ ok: true, note: 'Đồng ý điều 6' }).expect(201);

    // SL-02: no signing before Pháp chế confirms every condition.
    await http().post(`/sale/contracts/${created.id}/sign`).set('Cookie', sales).send({ contractNo: '01/2026/HĐMB-DHP', signedOn: today, method: 'PAPER' }).expect(409);
    const checks = (await http().get('/sale/launch/08').set('Cookie', legal).expect(200)).body;
    expect(checks.checks).toHaveLength(6);
    await http().post(`/sale/launch-checks/${checks.checks[0].id}/confirm`).set('Cookie', head).send({ documentRef: 'QĐ 12/QĐ-UBND' }).expect(403);
    // A condition the law sets stays; one a user added can go.
    await http().delete(`/sale/launch-checks/${checks.checks[0].id}`).set('Cookie', legal).expect(409);
    const extra = (await http().post('/sale/launch/' + checks.checks[0].projectCode).set('Cookie', legal).send({ title: 'Biên bản bàn giao mốc giới' }).expect(201)).body;
    await http().delete(`/sale/launch-checks/${extra.id}`).set('Cookie', legal).expect(200);
    for (const k of checks.checks) await http().post(`/sale/launch-checks/${k.id}/confirm`).set('Cookie', legal).send({ documentRef: 'Văn bản số 1' }).expect(201);
    // BR-KD-55: the Khối's contract is signed by the head of sales' «Duyệt & chuyển Đã ký», never by the staff who drafted it.
    await http().post(`/sale/contracts/${created.id}/sign`).set('Cookie', sales).send({ contractNo: '01/2026/HĐMB-DHP', signedOn: today, method: 'PAPER' }).expect(409);
    await http().post(`/sale/contracts/${created.id}/approve-sign`).set('Cookie', sales).send({}).expect(403);
    await http().post(`/sale/contracts/${created.id}/approve-sign`).set('Cookie', head).send({ contractNo: '01/2026/HĐMB-DHP' }).expect(201);
    c = (await http().get(`/sale/contracts/${created.id}`).set('Cookie', sales).expect(200)).body;
    expect(c.installments.map((i: { amount: string; paidAmount: string; dueOn: string }) => [i.amount, i.paidAmount, i.dueOn])).toEqual([
      ['2112660000', '200000000', today], ['2816880000', '0', addDays(today, 90)], ['2112660000', '0', addDays(today, 365)],
    ]);
    expect(c.body).toContain('01/2026/HĐMB-DHP');
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('CONTRACTED');

    // Transfer to a new buyer goes through Pháp chế and BOD-01.
    const t = (await http().post(`/sale/contracts/${created.id}/transfer`).set('Cookie', sales).send({ toCustomerId: other.id, fee: 0 }).expect(201)).body;
    await approve(t.approvalRequestId, [[legal], [boss]]);
    expect((await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id: created.id } })).customerId).toBe(other.id);
  });

  it('books receipts against installments, matches the bank statement, fines late payers and reminds on the marks', async () => {
    const { sales, salesUser, marketing, clerk, legal, head, a, plan } = await setUp();
    for (const k of (await http().get('/sale/launch/08').set('Cookie', legal).expect(200)).body.checks) await http().post(`/sale/launch-checks/${k.id}/confirm`).set('Cookie', legal).send({ documentRef: 'VB' }).expect(201);
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Lê Văn Cường', phone: '0987654321' } });
    const held = (await http().post('/sale/bookings').set('Cookie', sales).send({ unitId: a.id, customerId: customer.id, planId: plan.id }).expect(201)).body;
    await http().post(`/sale/bookings/${held.id}/deposit`).set('Cookie', sales).send({ amount: 200_000_000, on: addDays(today, -41), method: 'BANK' }).expect(201);
    const { id } = (await http().post('/sale/contracts').set('Cookie', sales).send({ bookingId: held.id }).expect(201)).body;
    await http().post(`/sale/contracts/${id}/ready`).set('Cookie', sales).expect(201);
    // Their record fields: free before signing; once signed only the appointment moves, the rest goes by appendix.
    await http().put(`/sale/contracts/${id}/terms`).set('Cookie', sales).send({ coSpouse: true, coName: 'Trần Thị Mai', sellerRep: 'Giám đốc dự án', cornerPct: 2, signStatus: 'BOGUS' }).expect(400);
    expect((await http().put(`/sale/contracts/${id}/terms`).set('Cookie', sales).send({ coSpouse: true, coName: 'Trần Thị Mai', sellerRep: 'Giám đốc dự án', cornerPct: 2, signStatus: 'BOOKED' }).expect(200)).body.terms).toEqual({ coSpouse: true, coName: 'Trần Thị Mai', sellerRep: 'Giám đốc dự án', cornerPct: 2, signStatus: 'BOOKED' });
    // Their «Lập lịch thanh toán»: the record starts from the policy's plan; steps must add up to 100 %; a step can be pinned to a date.
    expect((await http().get(`/sale/contracts/${id}`).set('Cookie', sales).expect(200)).body.plan.map((s: { percent: number }) => s.percent)).toEqual([30, 40, 30]);
    await http().put(`/sale/contracts/${id}/schedule`).set('Cookie', sales).send({ rows: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 60, days: 90 }] }).expect(400);
    await http().put(`/sale/contracts/${id}/schedule`).set('Cookie', sales).send({ rows: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 40, days: 90 }, { title: 'Bàn giao', percent: 30, dueOn: addDays(today, 365) }] }).expect(200);
    await http().post(`/sale/contracts/${id}/approve-sign`).set('Cookie', head).send({ contractNo: 'HĐ-07', method: 'DIGITAL' }).expect(201);
    // Signed today by the approval; moved back 40 days so the late-payment figures below have something to count.
    await ctx.prisma.saleContract.update({ where: { id }, data: { signedOn: new Date(addDays(today, -40)) } });
    for (const no of [1, 2]) {
      const i = await ctx.prisma.saleInstallment.findFirstOrThrow({ where: { contractId: id, no } });
      await ctx.prisma.saleInstallment.update({ where: { id: i.id }, data: { dueOn: new Date(addDays(i.dueOn.toISOString().slice(0, 10), -40)) } });
    }
    expect((await ctx.prisma.saleInstallment.findFirstOrThrow({ where: { contractId: id, no: 3 } })).dueOn.toISOString().slice(0, 10)).toBe(addDays(today, 365));
    await http().put(`/sale/contracts/${id}/schedule`).set('Cookie', sales).send({ rows: [{ title: 'x', percent: 100, days: 0 }] }).expect(409);
    // Their «HĐ hoàn thiện căn hộ»: one finishing contract beside a signed sale contract, signed on its own.
    await http().post('/sale/finish-contracts').set('Cookie', sales).send({ contractId: id, value: 300_000_000, discount: 400_000_000 }).expect(400);
    const finish = (await http().post('/sale/finish-contracts').set('Cookie', sales).send({ contractId: id, value: 300_000_000, discount: 20_000_000 }).expect(201)).body;
    await http().post('/sale/finish-contracts').set('Cookie', sales).send({ contractId: id, value: 1 }).expect(409);
    await http().post(`/sale/finish-contracts/${finish.id}/sign`).set('Cookie', sales).send({ contractNo: 'HĐHT-07', signedOn: today }).expect(201);
    expect((await http().get('/sale/finish-contracts').set('Cookie', sales).expect(200)).body[0]).toMatchObject({ contractNo: 'HĐHT-07', status: 'SIGNED', net: 280_000_000, sale: { no: 'HĐ-07' } });
    await http().put(`/sale/contracts/${id}/terms`).set('Cookie', sales).send({ coName: 'Người khác' }).expect(409);
    expect((await http().put(`/sale/contracts/${id}/terms`).set('Cookie', sales).send({ coName: 'Trần Thị Mai', signStatus: 'SIGNED', signPlace: 'Văn phòng dự án' }).expect(200)).body.terms).toMatchObject({ coName: 'Trần Thị Mai', signStatus: 'SIGNED', signPlace: 'Văn phòng dự án' });
    // Total 6 600 000 000 × 1.1 = 7 260 000 000; first installment 2 178 000 000 due 40 days ago, 200 m deposit on it.
    await http().post('/sale/receipts').set('Cookie', marketing).send({ contractId: id, amount: 1, paidOn: today, method: 'BANK', kind: 'INSTALLMENT' }).expect(403);
    await http().post('/sale/receipts').set('Cookie', clerk).send({ contractId: id, amount: 978_000_000, paidOn: addDays(today, -20), method: 'BANK', kind: 'INSTALLMENT', bankRef: 'FT002' }).expect(201);
    // Their «Phiếu chi»: listed beside receipts, cancelled with a reason and then left out of the totals.
    await http().post('/sale/payments').set('Cookie', marketing).send({ contractId: id, group: 'REFUND', amount: 5_000_000, paidOn: today, method: 'BANK' }).expect(403);
    await http().post('/sale/payments').set('Cookie', clerk).send({ group: 'OTHER', amount: 5_000_000, paidOn: today, method: 'BANK' }).expect(400);
    const pay = (await http().post('/sale/payments').set('Cookie', clerk).send({ contractId: id, group: 'REFUND', amount: 5_000_000, paidOn: today, method: 'OFFSET', payee: 'Nguyễn Văn An' }).expect(201)).body;
    const out = async () => (await http().get(`/sale/vouchers?from=${today}&to=${today}`).set('Cookie', sales).expect(200)).body;
    expect((await out()).rows.find((r: { id: string }) => r.id === pay.id)).toMatchObject({ type: 'OUT', code: pay.code, contract: 'HĐ-07', kind: 'REFUND', cancelled: false });
    expect((await out()).totals.out).toBe(5_000_000);
    await http().post(`/sale/payments/${pay.id}/cancel`).set('Cookie', clerk).send({ reason: 'Lập nhầm' }).expect(201);
    await http().post(`/sale/payments/${pay.id}/cancel`).set('Cookie', clerk).send({ reason: 'Lập nhầm' }).expect(409);
    expect((await out()).totals).toMatchObject({ out: 0, outCount: 0 });
    // «Hủy phiếu thu»: the installment goes back down and the cancelled receipt stays listed, out of the totals.
    const paidBefore = (await ctx.prisma.saleInstallment.findFirstOrThrow({ where: { contractId: id, no: 1 } })).paidAmount.toString();
    await http().post('/sale/receipts').set('Cookie', clerk).send({ contractId: id, amount: 7_000_000, paidOn: today, method: 'BANK', kind: 'INSTALLMENT' }).expect(201);
    const fresh = await ctx.prisma.saleReceipt.findFirstOrThrow({ where: { contractId: id, amount: 7_000_000 } });
    await http().post(`/sale/receipts/${fresh.id}/cancel`).set('Cookie', marketing).send({ reason: 'Ghi nhầm' }).expect(403);
    await http().post(`/sale/receipts/${fresh.id}/cancel`).set('Cookie', clerk).send({ reason: 'Ghi nhầm' }).expect(201);
    expect((await ctx.prisma.saleInstallment.findFirstOrThrow({ where: { contractId: id, no: 1 } })).paidAmount.toString()).toBe(paidBefore);
    const voided = (await out()).rows.find((r: { id: string }) => r.id === fresh.id);
    expect([voided.cancelled, voided.cancelReason, (await out()).totals.in]).toEqual([true, 'Ghi nhầm', 0]);
    await http().post(`/sale/receipts/${fresh.id}/cancel`).set('Cookie', clerk).send({ reason: 'Ghi nhầm' }).expect(404);

    const schedule = (await http().get('/sale/schedule?project=08&state=overdue').set('Cookie', sales).expect(200)).body;
    expect(schedule.items).toHaveLength(1);
    // dac-ta BR-KD-79: a Khối HĐMB earns interest only at its own %/year; none typed reads «Chưa đủ thông tin tính lãi», not 0.
    expect(schedule.items[0]).toMatchObject({ owed: '1000000000', late: 40, band: '31-90', fine: '0', interestNote: 'Chưa đủ thông tin tính lãi' });

    // The statement line carries the contract number: the match proposes it and books the money.
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sao kê');
    ws.addRow(['Ngày', 'Số tiền ghi có', 'Nội dung', 'Mã giao dịch']);
    ws.addRow([today, 1_000_000_000, 'LE VAN CUONG TT HĐ-07 DOT 1', 'FT003']);
    ws.addRow([today, 5_000_000, 'Phí', '']);
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    expect((await http().post('/sale/bank-lines?account=BIDV 123').set('Cookie', clerk).attach('file', file, 'saoke.xlsx').expect(200)).body).toMatchObject({ added: 2 });
    expect((await http().post('/sale/bank-lines?account=BIDV 123').set('Cookie', clerk).attach('file', file, 'saoke.xlsx').expect(200)).body).toMatchObject({ added: 0, skipped: 2 });
    const lines = (await http().get('/sale/bank-lines').set('Cookie', clerk).expect(200)).body;
    const line = lines.items.find((l: { amount: string }) => l.amount === '1000000000');
    expect(line.suggest).toBe(id);
    await http().post(`/sale/bank-lines/${line.id}/match`).set('Cookie', clerk).send({ contractId: id }).expect(201);
    const daily = (await http().get('/sale/receipts/daily').set('Cookie', sales).expect(200)).body;
    expect(daily.total).toBe('1000000000');
    // The sales staff have no dashboard (đặc tả KD §2.4); the head of sales does.
    await http().get('/sale/dashboard?project=08').set('Cookie', sales).expect(403);
    const board = (await http().get('/sale/dashboard?project=08').set('Cookie', head).expect(200)).body;
    expect(board.trend.map((t: { month: string }) => t.month).at(-1)).toBe(today.slice(0, 7));
    expect(board.trend).toHaveLength(6);
    // Every receipt of this test (deposits and instalments) falls inside the six months.
    expect(board.trend.reduce((s: number, t: { received: string }) => s + Number(t.received), 0)).toBe(2_178_000_000);

    // Paid in full: on the MISA invoice list; the interest can be waived up to 20 million by BOD-01. At 12 %/year and
    // 200 days late it is past the 90 free days.
    await ctx.prisma.saleContract.update({ where: { id }, data: { terms: { lateInterestPct: 12 } } });
    await ctx.prisma.saleInstallment.updateMany({ where: { contractId: id, no: 1 }, data: { dueOn: new Date(addDays(today, -200)) } });
    const inv = (await http().get('/sale/invoices').set('Cookie', clerk).expect(200)).body;
    expect(inv.items).toHaveLength(1);
    const waiver = (await http().post(`/sale/installments/${inv.items[0].id}/waive`).set('Cookie', clerk).send({ amount: 10_000_000, reason: 'Khách khó khăn tạm thời' }).expect(201)).body;
    expect(waiver.steps.map((s: { positionCode: string }) => s.positionCode)).toEqual(['HOME-ADM-02', 'HOME-FIN-01', 'HOME-BOD-01']);

    const notifications = ctx.app.get(NotificationsService);
    const prisma = ctx.app.get(PrismaService);
    await ctx.prisma.saleInstallment.updateMany({ where: { contractId: id, no: 2 }, data: { dueOn: new Date(addDays(today, 7)) } });
    const seen = new Set<string>();
    const once = async (k: string) => (seen.has(k) ? false : (seen.add(k), true));
    expect(await receiptReminders(prisma, notifications, once)).toBe(1);
    expect(await receiptReminders(prisma, notifications, once)).toBe(0);
    expect(await ctx.prisma.notification.count({ where: { userId: salesUser.id, title: { contains: 'đến hạn sau 7 ngày' } } })).toBe(1);

    const f = await salesFigures(ctx.prisma, today, today, today, '08');
    expect(f.receipts.actual).toBe('1000000000');
  });

  it('files the sign-up fields of the Khối form: notice round, seller source, finishing value and papers', async () => {
    const { sales, salesUser, a, b, plan } = await setUp();
    const buyer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0101', name: 'Lê Văn Cường', phone: '0901111222' } });
    const friend = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0102', name: 'Phạm Thị Dung', phone: '0903333444' } });
    const draft = await ctx.prisma.saleNotice.create({ data: { code: 'TB-1', projectCode: '08', title: 'Đợt 1', unitIds: [a.id], createdById: salesUser.id } });
    const issued = await ctx.prisma.saleNotice.create({ data: { code: 'TB-2', projectCode: '08', title: 'Đợt 2', unitIds: [b.id], status: 'ISSUED', decidedAt: new Date(Date.now() + 1000), createdById: salesUser.id } });
    const book = { unitId: b.id, customerId: buyer.id, planId: plan.id };
    await http().post('/sale/bookings').set('Cookie', sales).send({ ...book, noticeId: draft.id }).expect(400);
    await http().post('/sale/bookings').set('Cookie', sales).send({ ...book, sellerSource: 'REFERRAL', referrerId: '00000000-0000-4000-8000-000000000001' }).expect(400);
    const held = (await http().post('/sale/bookings').set('Cookie', sales).send({ ...book, noticeId: issued.id, sellerSource: 'REFERRAL', referrerId: friend.id, referrerStaff: 'ignored', finishValue: 150_000_000, docsDueOn: '2027-02-01' }).expect(201)).body;
    expect(held).toMatchObject({ sellerSource: 'REFERRAL', sellerSourceLabel: 'Khách hàng cũ giới thiệu', referrerStaff: '', finishValue: '150000000', docsDueOn: '2027-02-01', papersReturnedOn: null });
    const row = (await http().get('/sale/bookings').set('Cookie', sales).expect(200)).body.items.find((x: { id: string }) => x.id === held.id);
    expect(row).toMatchObject({ notice: { code: 'TB-2' }, referrer: 'Phạm Thị Dung' });
    // Sending only the papers' return date keeps the referrer; switching to a staff referral clears it.
    expect((await http().patch(`/sale/bookings/${held.id}`).set('Cookie', sales).send({ papersReturnedOn: '2027-02-10' }).expect(200)).body).toMatchObject({ referrerId: friend.id, papersReturnedOn: '2027-02-10' });
    expect((await http().patch(`/sale/bookings/${held.id}`).set('Cookie', sales).send({ sellerSource: 'STAFF', referrerStaff: 'Nguyễn Hữu Tài' }).expect(200)).body).toMatchObject({ referrerId: null, referrerStaff: 'Nguyễn Hữu Tài', sellerSourceLabel: 'Cán bộ nhân viên' });
    const { cookie: marketing } = await signInAs('mkt2', ['HOME-SAL-03']);
    await http().patch(`/sale/bookings/${held.id}`).set('Cookie', marketing).send({ note: 'x' }).expect(403);
  });

  it('keeps the Khối customer card: stage, project asked about, needs, budget, NOXH group and the staff in charge', async () => {
    const { cookie: sales, user } = await signInAs('nvkd2', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '09', name: 'Dự án thử', location: 'Hà Nội', search: 'du an thu' } });
    const card = { kind: 'PERSON', name: 'Hoàng Văn Em', phone: '0905555666', consent: false, stage: 'HOT', interestProject: '09', needs: 'Căn 2 phòng ngủ', budget: 1_500_000_000, noxhGroup: 'WORKER', ownerId: user.id };
    await http().post('/sale/customers').set('Cookie', sales).send({ ...card, stage: 'BOGUS' }).expect(400);
    const c = (await http().post('/sale/customers').set('Cookie', sales).send(card).expect(201)).body;
    const list = (await http().get('/sale/customers?stage=HOT').set('Cookie', sales).expect(200)).body;
    expect(list.items.map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect(list.items[0]).toMatchObject({ stage: 'HOT', interestProject: '09', needs: 'Căn 2 phòng ngủ', budget: 1_500_000_000, noxhGroup: 'WORKER', owner: user.fullName });
    expect((await http().get('/sale/customers?stage=NEW').set('Cookie', sales).expect(200)).body.items).toEqual([]);
    // Buyers loaded from the debt workbooks without any contact sit in their own group, and a search still finds them.
    await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0900', name: 'Người Trên Sổ', note: 'Nạp từ sổ công nợ, mã khách trên sổ X1', search: 'kh-0900 nguoi tren so' } });
    const { cookie: head } = await signInAs('tpkd2', ['HOME-SAL-01']);
    const browse = (await http().get('/sale/customers').set('Cookie', head).expect(200)).body;
    expect([browse.items.map((x: { code: string }) => x.code), browse.ledgerOnly]).toEqual([[c.code], 1]);
    expect((await http().get('/sale/customers?ledger=1').set('Cookie', head).expect(200)).body.items.map((x: { code: string }) => x.code)).toEqual(['KH-0900']);
    expect((await http().get('/sale/customers?q=KH-0900').set('Cookie', head).expect(200)).body.items).toHaveLength(1);
    // The sales staff see only their own customers (đặc tả KD §2.5), the ledger-only buyer included.
    expect((await http().get('/sale/customers?q=KH-0900').set('Cookie', sales).expect(200)).body.items).toHaveLength(0);
  });
});
