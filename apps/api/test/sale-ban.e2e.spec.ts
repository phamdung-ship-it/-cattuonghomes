import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { saleReminders } from '../src/sale/reminders';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

const RULES = { holdHours: 72, holdAmount: 0, graceDays: 10, lateRatePerDay: 0.05, commissionAfter: 1, staffCommission: 0.5 };

describe('sales of the Ban Dự án Kinh doanh: stock, price, deal and cancellation on a BAN project', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '05', name: 'ECO', search: 'eco' } });
  });

  const approve = (id: string, cookie: string, note?: string) => http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send(note ? { note } : {});

  async function setUp() {
    const head = await signInAs('gdban', ['HOME-BKD-01']);
    const acct = await signInAs('ktban', ['HOME-BKD-04']);
    const sales = await signInAs('tuvan', ['HOME-BKD-05']);
    const legal = await signInAs('phapche', ['HOME-ADM-02']);
    const ceo = await signInAs('tgd', ['HOME-BOD-01']);
    await http().put('/sale/settings/05').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', contactHours: 2, bands: { A: 2, B: 3, C: 2, D: 5 } }).expect(200);
    const unit = (code: string) => http().post('/sale/units').set('Cookie', head.cookie).send({ projectCode: '05', block: 'A', code, kind: 'Căn hộ', floorArea: 70 }).expect(201).then((r) => r.body as { id: string });
    const units = [await unit('A-101'), await unit('A-102'), await unit('A-103')];
    return { head, acct, sales, legal, ceo, units };
  }

  /** Price round with floors, approved by Kế toán Ban's check and the CEO; units get cost, legal, group and go on sale. */
  async function onSale() {
    const s = await setUp();
    const { head, acct, legal, ceo, units } = s;
    // The Ban's director prices only the Ban's projects; a Khối project stays with the Khối's sales head.
    await ctx.prisma.project.create({ data: { code: '08', name: 'Khối', search: 'khoi' } });
    expect((await http().post('/sale/price-lists').set('Cookie', head.cookie).send({ projectCode: '08', name: 'Đợt 1' }).expect(403)).body.message).toContain('phòng Kinh doanh Khối');
    const list = (await http().post('/sale/price-lists').set('Cookie', head.cookie).send({ projectCode: '05', name: 'Đợt 1' }).expect(201)).body;
    await http().put(`/sale/price-lists/${list.id}/items`).set('Cookie', head.cookie).send({ items: units.map((u) => ({ unitId: u.id, price: 2_000_000_000, vatRate: 10, deposit: 100_000_000 })) }).expect(200);
    const plan = (await http().post(`/sale/price-lists/${list.id}/policies`).set('Cookie', head.cookie).send({ kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 50, days: 0 }, { title: 'Bàn giao', percent: 50, days: 90 }] }).expect(201)).body;
    await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', head.cookie).expect(409);
    await http().put(`/sale/price-lists/${list.id}/items`).set('Cookie', head.cookie).send({ items: units.map((u) => ({ unitId: u.id, price: 2_000_000_000, vatRate: 10, deposit: 100_000_000, floorPrice: 2_100_000_000 })) }).expect(400);
    await http().put(`/sale/price-lists/${list.id}/items`).set('Cookie', head.cookie).send({ items: units.map((u) => ({ unitId: u.id, price: 2_000_000_000, vatRate: 10, deposit: 100_000_000, floorPrice: 1_900_000_000 })) }).expect(200);
    // Cost: only seats with sale.cost write and read it.
    await http().put(`/sale/stock/units/${units[0]!.id}/cost`).set('Cookie', s.sales.cookie).send({ cost: 1 }).expect(403);
    for (const [i, u] of units.entries()) await http().put(`/sale/stock/units/${u.id}/cost`).set('Cookie', acct.cookie).send({ cost: i === 2 ? 1_950_000_000 : 1_500_000_000 }).expect(200);
    // The Giám đốc Ban proposes; Kế toán Ban checks; the CEO approves with no board step.
    await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', acct.cookie).expect(403);
    const sent = (await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', head.cookie).expect(201)).body;
    const req = await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: sent.approvalRequestId }, include: { steps: { orderBy: { order: 'asc' } } } });
    expect([req.ruleCode, req.steps.map((x) => x.positionCode), req.title]).toEqual(['SALE_PRICE_BAN', ['HOME-BKD-04', 'HOME-BOD-01'], expect.stringContaining('1 căn giá sàn dưới giá vốn')]);
    await approve(req.id, acct.cookie).expect(200);
    await approve(req.id, ceo.cookie, 'Tờ trình 01/BKD').expect(200);

    // QT-01: no sale before Pháp chế's answer; the answer is Pháp chế's alone.
    await http().post('/sale/units/launch').set('Cookie', head.cookie).send({ unitIds: units.map((u) => u.id) }).expect(409);
    await http().post('/sale/stock/units/legal').set('Cookie', head.cookie).send({ unitIds: units.map((u) => u.id), level: 'READY' }).expect(403);
    await http().post('/sale/stock/units/legal').set('Cookie', legal.cookie).send({ unitIds: [units[2]!.id], level: 'READY_NOTED' }).expect(400);
    await http().post('/sale/stock/units/legal').set('Cookie', legal.cookie).send({ unitIds: units.map((u) => u.id), level: 'READY' }).expect(201);
    await http().post('/sale/stock/units/group').set('Cookie', s.sales.cookie).send({ unitIds: units.map((u) => u.id), group: 'C' }).expect(403);
    await http().post('/sale/stock/units/group').set('Cookie', head.cookie).send({ unitIds: units.map((u) => u.id), group: 'C' }).expect(201);
    await http().post('/sale/units/launch').set('Cookie', head.cookie).send({ unitIds: units.map((u) => u.id) }).expect(201);
    for (const k of (await http().get('/sale/launch/05').set('Cookie', legal.cookie).expect(200)).body.checks) await http().post(`/sale/launch-checks/${k.id}/confirm`).set('Cookie', legal.cookie).send({ documentRef: 'VB' }).expect(201);
    return { ...s, plan };
  }

  it('locks units without legal answer or cost, hides the cost, groups in bulk, keeps the condition sheet, handover and quarter review', async () => {
    const { head, acct, sales, legal, units } = await setUp();
    expect((await http().get('/positions?size=50').set('Cookie', head.cookie).expect(200)).body.total).toBe(28);
    const setting = (await http().get('/sale/settings/05').set('Cookie', sales.cookie).expect(200)).body;
    expect(setting).toMatchObject({ owner: 'BAN', contactHours: 2, maxHolds: 2, bands: { D: 5 } });

    await http().put(`/sale/stock/units/${units[0]!.id}/cost`).set('Cookie', acct.cookie).send({ cost: 1_500_000_000 }).expect(200);
    const seen = (await http().get('/sale/stock/units?project=05').set('Cookie', acct.cookie).expect(200)).body;
    expect(seen.items.find((u: { code: string }) => u.code === 'A-101').cost).toBe('1500000000');
    const hidden = (await http().get('/sale/stock/units?project=05').set('Cookie', sales.cookie).expect(200)).body;
    expect(hidden.items.every((u: object) => !('cost' in u))).toBe(true);
    expect(JSON.stringify((await http().get('/sale/units?project=05').set('Cookie', sales.cookie).expect(200)).body)).not.toContain('1500000000');
    // Finance reads the cost with sale.cost.view but cannot change it.
    await ctx.prisma.position.update({ where: { code: 'HOME-FIN-02' }, data: { permissions: { push: 'sale.cost.view' } } });
    const fin = await signInAs('ketoan', ['HOME-FIN-02']);
    const read = (await http().get('/sale/stock/units?project=05').set('Cookie', fin.cookie).expect(200)).body;
    expect([read.items.find((u: { code: string }) => u.code === 'A-101').cost, read.can.seeCost, read.can.cost]).toEqual(['1500000000', true, false]);
    await http().put(`/sale/stock/units/${units[0]!.id}/cost`).set('Cookie', fin.cookie).send({ cost: 1 }).expect(403);

    await http().post('/sale/stock/units/legal').set('Cookie', legal.cookie).send({ unitIds: [units[1]!.id], level: 'NOT_READY', note: 'Chờ giải chấp' }).expect(201);
    expect((await http().get('/sale/stock/units?project=05&legal=NOT_READY').set('Cookie', sales.cookie).expect(200)).body.items.map((u: { code: string }) => u.code)).toEqual(['A-102']);

    const survey = (await http().post('/sale/stock/surveys').set('Cookie', sales.cookie).send({ unitId: units[0]!.id, surveyedOn: today, occupancy: 'EMPTY', electricity: 1234.5, water: 56 }).expect(201)).body;
    await http().post('/sale/stock/surveys').set('Cookie', acct.cookie).send({ unitId: units[0]!.id, surveyedOn: today, occupancy: 'EMPTY' }).expect(403);
    await http().patch(`/sale/stock/surveys/${survey.id}`).set('Cookie', sales.cookie).send({ unitId: units[0]!.id, surveyedOn: today, occupancy: 'UNAUTHORIZED', occupant: 'Không rõ', electricity: 1234.5, water: 56 }).expect(200);
    expect((await http().get(`/sale/stock/units/${units[0]!.id}/surveys`).set('Cookie', head.cookie).expect(200)).body[0]).toMatchObject({ occupancyLabel: 'Người ở không có hợp đồng', electricity: 1234.5, photos: 0 });
    await http().delete(`/sale/stock/surveys/${survey.id}`).set('Cookie', sales.cookie).expect(200);

    const bb = (await http().post('/sale/stock/handovers').set('Cookie', head.cookie).send({ projectCode: '05', handedOn: today, decisionNo: 'QĐ 01', missing: [{ item: 'Giá vốn từng căn', dueOn: addDays(today, -1) }] }).expect(201)).body;
    expect(bb).toMatchObject({ code: `BBTK-${today.slice(0, 4)}-0001`, unitCount: 3, open: 1, late: 1 });
    await http().post('/sale/stock/handovers').set('Cookie', acct.cookie).send({ projectCode: '05', handedOn: today }).expect(403);
    const notifications = ctx.app.get(NotificationsService);
    await saleReminders(ctx.app.get(PrismaService), notifications, new Date());
    expect(await ctx.prisma.notification.count({ where: { userId: head.user.id, title: { contains: 'quá hạn bổ sung' } } })).toBe(1);
    await http().patch(`/sale/stock/handovers/${bb.id}`).set('Cookie', head.cookie).send({ projectCode: '05', handedOn: today, missing: [{ item: 'Giá vốn từng căn', dueOn: addDays(today, -1), doneOn: today }] }).expect(200);
    expect((await http().get('/sale/stock/handovers?project=05').set('Cookie', sales.cookie).expect(200)).body.items[0]).toMatchObject({ open: 0, late: 0 });
    await http().delete(`/sale/stock/handovers/${bb.id}`).set('Cookie', head.cookie).expect(200);

    // Step 7: group C with no hold for the idle days is offered for D.
    await http().post('/sale/stock/units/group').set('Cookie', head.cookie).send({ unitIds: [units[2]!.id], group: 'C' }).expect(201);
    await ctx.prisma.saleUnit.update({ where: { id: units[2]!.id }, data: { createdAt: new Date(Date.now() - 200 * 86_400_000) } });
    const review = (await http().get('/sale/stock/review?project=05').set('Cookie', head.cookie).expect(200)).body;
    expect(review.items).toEqual([expect.objectContaining({ code: 'A-103', suggest: 'D' })]);
  });

  it('routes discounts by band and floor, caps holds per customer, extends a hold once, takes the deposit from Kế toán Ban by transfer and signs only on a full checklist', async () => {
    const { head, acct, sales, legal, ceo, units, plan } = await onSale();
    const [c1, c2] = await Promise.all([
      ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Phạm Văn Đức', phone: '0901111111' } }),
      ctx.prisma.saleCustomer.create({ data: { code: 'KH-0002', name: 'Lê Thị Hoa', phone: '0902222222' } }),
    ]);
    const book = (unit: string, customer: string, extra = 0) => http().post('/sale/bookings').set('Cookie', sales.cookie).send({ unitId: unit, customerId: customer, planId: plan.id, extraDiscount: extra, ...(extra && { extraReason: 'Khách thanh toán nhanh' }) });

    // 1 % of the price is inside group C's 2 % band: the Giám đốc Ban, due in working hours.
    const quote = (await http().post('/sale/bookings/quote').set('Cookie', sales.cookie).send({ unitId: units[0]!.id, customerId: c1.id, planId: plan.id, extraDiscount: 20_000_000 }).expect(201)).body;
    expect(quote).toMatchObject({ approver: 'Giám đốc Ban', belowFloor: false });
    expect(quote).not.toHaveProperty('belowCost');
    const inBand = (await book(units[0]!.id, c1.id, 20_000_000).expect(201)).body;
    const ask = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { docRef: `SALE_DISCOUNT/${inBand.code}` }, include: { steps: true } });
    expect([ask.ruleCode, ask.steps.map((x) => x.positionCode), typeof (ask.payload as { dueAt?: string }).dueAt]).toEqual(['SALE_DISCOUNT_BAN', ['HOME-BKD-01'], 'string']);
    await approve(ask.id, head.cookie).expect(200);

    // 150 m is 7.5 %: over the band and under the floor of 1.9 bn, so the CEO decides after the Giám đốc Ban.
    const over = (await book(units[2]!.id, c1.id, 150_000_000).expect(201)).body;
    const big = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { docRef: `SALE_DISCOUNT/${over.code}` }, include: { steps: { orderBy: { order: 'asc' } } } });
    expect([big.ruleCode, big.steps.map((x) => x.positionCode)]).toEqual(['SALE_DISCOUNT_BAN_OVER', ['HOME-BKD-01', 'HOME-BOD-01']]);
    expect(big.title).toContain('dưới giá sàn, dưới giá vốn');
    // Two live holds already: a third for the same customer is refused.
    await book(units[1]!.id, c1.id).expect(409);
    await http().post(`/sale/bookings/${over.id}/cancel`).set('Cookie', sales.cookie).send({ reason: 'Khách đổi ý' }).expect(201);

    // One extension, approved by the Giám đốc Ban.
    const before = (await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: inBand.id } })).expiresAt.getTime();
    const ext = (await http().post(`/sale/bookings/${inBand.id}/extend`).set('Cookie', sales.cookie).send({ reason: 'Khách chờ người nhà' }).expect(201)).body;
    await http().post(`/sale/bookings/${inBand.id}/extend`).set('Cookie', sales.cookie).send({ reason: 'Lần hai' }).expect(409);
    await approve(ext.extendRequestId, head.cookie).expect(200);
    const extended = await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: inBand.id } });
    expect([extended.extended, extended.expiresAt.getTime() - before]).toEqual([true, 72 * 3_600_000]);

    // QT-04 step 5: Kế toán Ban confirms, by transfer only.
    await http().post(`/sale/bookings/${inBand.id}/deposit`).set('Cookie', sales.cookie).send({ amount: 100_000_000, on: today, method: 'BANK' }).expect(403);
    await http().post(`/sale/bookings/${inBand.id}/deposit`).set('Cookie', acct.cookie).send({ amount: 100_000_000, on: today, method: 'CASH' }).expect(400);
    const dep = (await http().post(`/sale/bookings/${inBand.id}/deposit`).set('Cookie', acct.cookie).send({ amount: 100_000_000, on: today, method: 'BANK', bankRef: 'FT1' }).expect(201)).body;
    expect(dep.signBy).toBe(addDays(today, 15));

    // QT-04 (c): the signing deadline moves once for a bank-loan buyer.
    const sx = (await http().post(`/sale/bookings/${inBand.id}/sign-extension`).set('Cookie', sales.cookie).send({ to: addDays(today, 45), reason: 'Chờ ngân hàng giải ngân' }).expect(201)).body;
    await approve(sx.signRequestId, head.cookie).expect(200);
    expect((await http().get(`/sale/bookings/${inBand.id}`).set('Cookie', sales.cookie).expect(200)).body).toMatchObject({ signBy: addDays(today, 45), signExtended: true, ban: true });

    // BM-07 before signing: each line by its own seat; the deposit line is read from the receipt.
    const { id } = (await http().post('/sale/contracts').set('Cookie', sales.cookie).send({ bookingId: inBand.id }).expect(201)).body;
    await http().post(`/sale/contracts/${id}/ready`).set('Cookie', sales.cookie).expect(201);
    let c = (await http().get(`/sale/contracts/${id}`).set('Cookie', sales.cookie).expect(200)).body;
    expect(c.checklist.filter((x: { done: boolean }) => x.done).map((x: { key: string }) => x.key)).toEqual(['legal', 'deposit']);
    await http().post(`/sale/contracts/${id}/sign`).set('Cookie', sales.cookie).send({ contractNo: 'HĐ-ECO-01', signedOn: today, method: 'PAPER' }).expect(409);
    await http().post(`/sale/contracts/${id}/checklist`).set('Cookie', sales.cookie).send({ key: 'price', done: true }).expect(403);
    await http().post(`/sale/contracts/${id}/checklist`).set('Cookie', sales.cookie).send({ key: 'identity', done: true }).expect(201);
    for (const key of ['price', 'plan']) await http().post(`/sale/contracts/${id}/checklist`).set('Cookie', acct.cookie).send({ key, done: true }).expect(201);
    c = (await http().post(`/sale/contracts/${id}/sign`).set('Cookie', sales.cookie).send({ contractNo: 'HĐ-ECO-01', signedOn: today, method: 'PAPER' }).expect(201)).body;
    expect(c.status).toBe('SIGNED');

    // QT-17: liquidation goes through the Ban's request, not the Khối's endpoint.
    await http().post(`/sale/contracts/${id}/liquidate`).set('Cookie', sales.cookie).send({ reason: 'Khách xin chấm dứt', refund: 0, offTerms: false }).expect(409);
    const t = (await http().post('/sale/terminations').set('Cookie', sales.cookie).send({ contractId: id, reason: 'Khách xin chấm dứt hợp đồng' }).expect(201)).body;
    expect(t).toMatchObject({ kind: 'CONTRACT', paid: '100000000' });
    await http().post(`/sale/terminations/${t.id}/legal`).set('Cookie', legal.cookie).send({ opinion: 'Điều 6: phạt 10 % số đã thu' }).expect(201);
    await http().post(`/sale/terminations/${t.id}/sheet`).set('Cookie', acct.cookie).send({ penalty: 10_000_000, waived: 0, refund: 90_000_000 }).expect(201);
    const sub = (await http().post(`/sale/terminations/${t.id}/submit`).set('Cookie', head.cookie).expect(201)).body;
    expect((await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id } })).status).toBe('LIQUIDATING');
    await approve(sub.approvalRequestId, ceo.cookie, 'Quyết định 05/TGĐ').expect(200);
    expect((await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id } })).status).toBe('LIQUIDATED');
    expect(await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[0]!.id } })).toMatchObject({ status: 'AVAILABLE', reviewDue: true });
    void c2;
  });

  it('cancels a deposit only through the CEO, with Pháp chế and Kế toán Ban on the sheet, and records the refund against the signed record', async () => {
    const { head, acct, sales, legal, ceo, units, plan } = await onSale();
    const c = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Đỗ Minh Khang', phone: '0903333333' } });
    const b = (await http().post('/sale/bookings').set('Cookie', sales.cookie).send({ unitId: units[1]!.id, customerId: c.id, planId: plan.id }).expect(201)).body;
    await http().post(`/sale/bookings/${b.id}/deposit`).set('Cookie', acct.cookie).send({ amount: 100_000_000, on: today, method: 'BANK', bankRef: 'FT9' }).expect(201);
    await http().post(`/sale/bookings/${b.id}/cancel`).set('Cookie', sales.cookie).send({ reason: 'Khách hủy' }).expect(409);

    const t = (await http().post('/sale/terminations').set('Cookie', sales.cookie).send({ bookingId: b.id, reason: 'Khách xin hủy cọc vì đổi kế hoạch', retention: 'Đã đề xuất đổi căn, khách không đồng ý' }).expect(201)).body;
    await http().post('/sale/terminations').set('Cookie', sales.cookie).send({ bookingId: b.id, reason: 'Lần hai trùng' }).expect(409);
    await http().post(`/sale/terminations/${t.id}/submit`).set('Cookie', head.cookie).expect(409);
    await http().post(`/sale/terminations/${t.id}/legal`).set('Cookie', acct.cookie).send({ opinion: 'Không phải Pháp chế' }).expect(403);
    await http().post(`/sale/terminations/${t.id}/legal`).set('Cookie', legal.cookie).send({ opinion: 'Thỏa thuận cọc Điều 5: mất cọc' }).expect(201);
    await http().post(`/sale/terminations/${t.id}/sheet`).set('Cookie', acct.cookie).send({ penalty: 100_000_000, waived: 50_000_000, refund: 60_000_000 }).expect(400);
    await http().patch(`/sale/terminations/${t.id}`).set('Cookie', sales.cookie).send({ reason: t.reason, swapUnitId: units[1]!.id }).expect(400);
    await ctx.prisma.saleUnit.update({ where: { id: units[0]!.id }, data: { status: 'AVAILABLE' } });
    const heir = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0002', name: 'Đỗ Minh An', phone: '0903333334' } });
    await http().patch(`/sale/terminations/${t.id}`).set('Cookie', sales.cookie).send({ reason: t.reason, swapUnitId: units[0]!.id, newCustomerId: heir.id }).expect(200);
    const sheet = { penalty: 100_000_000, waived: 50_000_000, refund: 40_000_000, deduction: 10_000_000, refundPlanOn: addDays(today, 7) };
    await http().post(`/sale/terminations/${t.id}/sheet`).set('Cookie', acct.cookie).send(sheet).expect(400);
    await http().post(`/sale/terminations/${t.id}/sheet`).set('Cookie', acct.cookie).send({ ...sheet, refund: 50_000_000, deductionNote: 'Phí môi giới đã chi' }).expect(400);
    await http().post(`/sale/terminations/${t.id}/sheet`).set('Cookie', acct.cookie).send({ ...sheet, deductionNote: 'Phí môi giới đã chi' }).expect(201);
    await http().post(`/sale/terminations/${t.id}/submit`).set('Cookie', sales.cookie).expect(403);
    const sub = (await http().post(`/sale/terminations/${t.id}/submit`).set('Cookie', head.cookie).expect(201)).body;
    const req = await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: sub.approvalRequestId }, include: { steps: true } });
    expect([req.ruleCode, req.steps.map((x) => x.positionCode), req.title]).toEqual(['SALE_CANCEL_BAN', ['HOME-BOD-01'], expect.stringContaining('miễn giảm phạt 50.000.000 đồng')]);
    await approve(req.id, head.cookie, 'x').expect(403);
    await approve(req.id, ceo.cookie, 'Quyết định 07/TGĐ').expect(200);
    expect((await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('CANCELLED');
    expect(await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[1]!.id } })).toMatchObject({ status: 'AVAILABLE', reviewDue: true });
    expect((await http().get('/sale/stock/review?project=05').set('Cookie', head.cookie).expect(200)).body.items.map((u: { code: string }) => u.code)).toContain('A-102');

    await http().post(`/sale/terminations/${t.id}/to-accounting`).set('Cookie', acct.cookie).expect(403);
    expect((await http().post(`/sale/terminations/${t.id}/to-accounting`).set('Cookie', sales.cookie).expect(201)).body).toMatchObject({ accountingBy: expect.any(String), swapUnit: { code: 'A-101' }, newCustomer: { name: 'Đỗ Minh An' }, deduction: '10000000', deductionNote: 'Phí môi giới đã chi' });
    await http().post(`/sale/terminations/${t.id}/to-accounting`).set('Cookie', sales.cookie).expect(409);
    expect((await http().get('/sale/terminations').set('Cookie', head.cookie).expect(200)).body.items[0]).toMatchObject({ swapUnit: 'A-101', refundPlanOn: addDays(today, 7), refund: '40000000' });
    await http().post(`/sale/terminations/${t.id}/refund`).set('Cookie', acct.cookie).send({ signedOn: today, refundOn: today }).expect(400);
    await http().post(`/sale/terminations/${t.id}/refund`).set('Cookie', sales.cookie).send({ signedOn: today, refundOn: today, refundRef: 'FT10' }).expect(403);
    const done = (await http().post(`/sale/terminations/${t.id}/refund`).set('Cookie', acct.cookie).send({ signedOn: today, refundOn: today, refundRef: 'FT10' }).expect(201)).body;
    expect(done).toMatchObject({ status: 'REFUNDED', refundBy: 'ktban' });
    await http().post('/sale/stock/units/group').set('Cookie', head.cookie).send({ unitIds: [units[1]!.id], group: 'C' }).expect(201);
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[1]!.id } })).reviewDue).toBe(false);
  });

  it('shares a Ban lead out to the Ban consultants with a working-hour deadline and takes it back after the idle days', async () => {
    const { head, sales } = await setUp();
    const mkt = await signInAs('mktban', ['HOME-BKD-02']);
    const fresh = (await http().post('/sale/leads').set('Cookie', mkt.cookie).send({ name: 'Ngô Văn Lâm', phone: '0904444444', projectCode: '05', consent: true }).expect(201)).body;
    expect(fresh.assignedToId).toBeNull();
    // QT-03 step 5: marketing screens it before it goes to a consultant.
    const lead = (await http().post(`/sale/leads/${fresh.id}/screen`).set('Cookie', mkt.cookie).send({ qualified: true, note: 'Có nhu cầu mua ở, đủ tài chính' }).expect(200)).body;
    expect(lead.assignedToId).toBe(sales.user.id);
    const row = (await http().get(`/sale/leads/${lead.id}`).set('Cookie', head.cookie).expect(200)).body;
    const hours = (Date.parse(row.contactBy) - Date.parse(row.assignedAt)) / 3_600_000;
    // Two working hours: exactly two inside the day, more across the evening or a weekend.
    expect(hours).toBeGreaterThanOrEqual(2);

    await http().post(`/sale/leads/${lead.id}/interactions`).set('Cookie', sales.cookie).send({ kind: 'CALL', content: 'Đã gọi, khách hẹn xem căn' }).expect(201);
    const old = new Date(Date.now() - 40 * 86_400_000);
    await ctx.prisma.saleLead.update({ where: { id: lead.id }, data: { assignedAt: old } });
    await ctx.prisma.saleInteraction.updateMany({ where: { leadId: lead.id }, data: { at: old } });
    await saleReminders(ctx.app.get(PrismaService), ctx.app.get(NotificationsService), new Date());
    expect(await ctx.prisma.saleLead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ assignedToId: null, status: 'NEW' });
    expect(await ctx.prisma.notification.count({ where: { userId: head.user.id, title: { contains: 'Đã thu hồi khách tiềm năng' } } })).toBe(1);
  });
});
