import { randomUUID } from 'crypto';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { saleReminders } from '../src/sale/reminders';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const RULES = { holdHours: 72, holdAmount: 0, graceDays: 10, lateRatePerDay: 0.05, commissionAfter: 1, staffCommission: 0.5 };

describe('Ban leasing, maintenance, handover and pink books', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '04', name: 'Thống Nhất', search: 'thong nhat' } });
  });

  const approve = (id: string, cookie: string) => http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send({});
  const steps = async (id: string) => (await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id }, include: { steps: { orderBy: { order: 'asc' } } } })).steps.map((s) => s.positionCode);
  const photo = (ownerType: string, ownerId: string, by: string) => ctx.prisma.storedFile.create({ data: { ownerType, ownerId, documentId: randomUUID(), version: 1, name: 'anh.jpg', mime: 'image/jpeg', size: 1, sha256: 'x', storageKey: randomUUID(), uploadedById: by } });

  async function setUp(careRules: Record<string, number> = {}) {
    const head = await signInAs('gdban', ['HOME-BKD-01']);
    const lease = await signInAs('chothue', ['HOME-BKD-03']);
    const acct = await signInAs('ktban', ['HOME-BKD-04']);
    const sales = await signInAs('tuvan', ['HOME-BKD-05']);
    const care = await signInAs('cskh', ['HOME-BKD-06']);
    const titles = await signInAs('sodo', ['HOME-BKD-07']);
    const legal = await signInAs('phapche', ['HOME-ADM-02']);
    const ceo = await signInAs('tgd', ['HOME-BOD-01']);
    await http().put('/sale/settings/04').set('Cookie', head.cookie).send({ ...RULES, owner: 'BAN', contactHours: 2, careRules }).expect(200);
    const unit = (code: string) => http().post('/sale/units').set('Cookie', head.cookie).send({ projectCode: '04', block: 'N3', code, kind: 'Căn hộ', floorArea: 60 }).expect(201).then((r) => r.body as { id: string });
    const units = [await unit('N3-101'), await unit('N3-102'), await unit('N3-103')];
    await http().post('/sale/stock/units/legal').set('Cookie', legal.cookie).send({ unitIds: [units[0]!.id, units[1]!.id, units[2]!.id], level: 'READY' }).expect(201);
    return { head, lease, acct, sales, care, titles, legal, ceo, units };
  }

  async function priceList(s: Awaited<ReturnType<typeof setUp>>) {
    await http().post('/sale/lease-prices').set('Cookie', s.lease.cookie).send({ projectCode: '04', quarter: '2027-Q1', lines: [{ kind: 'Căn hộ', rent: 8_000_000, depositMonths: 2, comps: [7_500_000, 8_000_000] }] }).expect(400);
    const p = (await http().post('/sale/lease-prices').set('Cookie', s.lease.cookie).send({ projectCode: '04', quarter: '2027-Q1', lines: [{ kind: 'Căn hộ', rent: 8_000_000, depositMonths: 2, comps: [7_500_000, 8_000_000, 8_500_000] }] }).expect(201)).body;
    const sent = (await http().post(`/sale/lease-prices/${p.id}/submit`).set('Cookie', s.lease.cookie).expect(201)).body;
    expect(await steps(sent.approvalRequestId)).toEqual(['HOME-BKD-04', 'HOME-BKD-01']);
    await approve(sent.approvalRequestId, s.acct.cookie).expect(200);
    await approve(sent.approvalRequestId, s.head.cookie).expect(200);
  }

  it('leases two units with the sale clause after Kế toán Ban confirms the money, collects rent, extends and liquidates', async () => {
    const s = await setUp();
    const { head, lease, acct, sales, units } = s;
    const terms = { projectCode: '04', tenantName: 'Nguyễn Văn Thuê', tenantKind: 'PERSON', tenantPhone: '0901000111', fromOn: today, payMonths: 1 };
    const toOn = addDays(today, 180);
    const lines = [{ unitId: units[0]!.id, rent: 8_000_000, deposit: 16_000_000 }, { unitId: units[1]!.id, rent: 8_000_000, deposit: 16_000_000 }];

    // No approved lease price list yet.
    await http().post('/sale/leases').set('Cookie', lease.cookie).send({ ...terms, toOn, lines, saleClause: true }).expect(409);
    await priceList(s);

    // Tenant prospect: due within two working hours, checked before a lease is drawn for them.
    const p = (await http().post('/sale/lease-prospects').set('Cookie', lease.cookie).send({ projectCode: '04', name: 'Nguyễn Văn Thuê', phone: '0901 000 111', kind: 'PERSON', source: 'ADS' }).expect(201)).body;
    expect(new Date(p.contactBy).getTime()).toBeGreaterThan(Date.now());
    await http().post('/sale/lease-prospects').set('Cookie', lease.cookie).send({ projectCode: '04', name: 'Trùng', phone: '0901000111', kind: 'PERSON', source: 'ADS' }).expect(409);
    await http().post('/sale/leases').set('Cookie', lease.cookie).send({ ...terms, toOn, lines, saleClause: true, prospectId: p.id }).expect(409);
    await http().post(`/sale/lease-prospects/${p.id}/sheet`).set('Cookie', lease.cookie).send({ idNo: '001090000111', purpose: 'Ở gia đình', occupants: 3, payNote: 'Lương 30 triệu/tháng' }).expect(200);

    // The sale clause is not optional; held units and units Pháp chế has not cleared are refused.
    await http().post('/sale/leases').set('Cookie', lease.cookie).send({ ...terms, toOn, lines, saleClause: false, prospectId: p.id }).expect(400);
    await ctx.prisma.saleUnit.update({ where: { id: units[2]!.id }, data: { status: 'RESERVED' } });
    expect((await http().post('/sale/leases').set('Cookie', lease.cookie).send({ ...terms, toOn, lines: [{ unitId: units[2]!.id, rent: 8_000_000, deposit: 0 }], saleClause: true }).expect(409)).body.message).toContain('giữ chỗ');
    await ctx.prisma.saleUnit.update({ where: { id: units[2]!.id }, data: { status: 'AVAILABLE', legalLevel: 'NOT_READY' } });
    expect((await http().post('/sale/leases').set('Cookie', lease.cookie).send({ ...terms, toOn, lines: [{ unitId: units[2]!.id, rent: 8_000_000, deposit: 0 }], saleClause: true }).expect(409)).body.message).toContain('Pháp chế');
    await http().post('/sale/leases').set('Cookie', sales.cookie).send({ ...terms, toOn, lines, saleClause: true }).expect(403);

    const l = (await http().post('/sale/leases').set('Cookie', lease.cookie).send({ ...terms, toOn, lines, saleClause: true, prospectId: p.id }).expect(201)).body;
    expect(l).toMatchObject({ status: 'DRAFT', saleClause: true, edited: false });
    expect(l.body).toContain('Điều khoản bán');
    expect(l.periods[0]).toMatchObject({ no: 1, dueOn: today, amount: '16000000' });

    // Kế toán Ban confirms deposit and first period before the Giám đốc Ban signs.
    await http().post(`/sale/leases/${l.id}/submit`).set('Cookie', lease.cookie).expect(409);
    await http().post(`/sale/leases/${l.id}/money`).set('Cookie', lease.cookie).send({ depositOn: today, depositRef: 'FT1', firstRef: 'FT2' }).expect(403);
    await http().post(`/sale/leases/${l.id}/money`).set('Cookie', acct.cookie).send({ depositOn: today, depositRef: 'FT1', firstRef: 'FT2' }).expect(201);
    const sent = (await http().post(`/sale/leases/${l.id}/submit`).set('Cookie', lease.cookie).expect(201)).body;
    const req = await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: sent.approvalRequestId } });
    expect([req.ruleCode, await steps(req.id)]).toEqual(['SALE_LEASE_BAN', ['HOME-BKD-01']]);
    await approve(req.id, head.cookie).expect(200);

    // BM-11 needs photos; then the units show leased with the tenant.
    const handover = { on: today, items: [{ item: 'Tường, trần, sàn', state: 'Tốt' }], electricity: 120, water: 30 };
    await http().post(`/sale/leases/${l.id}/handover`).set('Cookie', lease.cookie).send(handover).expect(409);
    await photo('salelease', l.id, lease.user.id);
    expect((await http().post(`/sale/leases/${l.id}/handover`).set('Cookie', lease.cookie).send(handover).expect(201)).body.status).toBe('ACTIVE');
    expect(await ctx.prisma.saleUnit.findMany({ where: { id: { in: [units[0]!.id, units[1]!.id] } }, select: { status: true, leasedTo: true } })).toEqual([{ status: 'LEASED', leasedTo: 'Nguyễn Văn Thuê' }, { status: 'LEASED', leasedTo: 'Nguyễn Văn Thuê' }]);
    expect((await ctx.prisma.saleLeaseProspect.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('LEASED');
    expect((await http().get(`/sale/leases/${l.id}/record`).set('Cookie', lease.cookie).expect(200)).body.body).toContain('Chỉ số điện: 120');

    // Rent per period, by transfer, never more than owed.
    const detail = (await http().get(`/sale/leases/${l.id}`).set('Cookie', acct.cookie).expect(200)).body;
    const second = detail.periods[1];
    await http().post(`/sale/leases/periods/${second.id}/receipt`).set('Cookie', acct.cookie).send({ amount: 17_000_000, paidOn: today, bankRef: 'FT3' }).expect(400);
    await http().post(`/sale/leases/periods/${second.id}/receipt`).set('Cookie', lease.cookie).send({ amount: 1_000_000, paidOn: today, bankRef: 'FT3' }).expect(403);
    await http().post(`/sale/leases/periods/${second.id}/receipt`).set('Cookie', acct.cookie).send({ amount: 16_000_000, paidOn: today, bankRef: 'FT3' }).expect(201);
    expect((await http().get(`/sale/leases/periods/${detail.periods[2].id}/notice`).set('Cookie', lease.cookie).expect(200)).body.body).toContain('THÔNG BÁO THANH TOÁN');

    // Past the debt days a period goes to debt handling; the Giám đốc Ban hears of it.
    await ctx.prisma.saleLeasePeriod.update({ where: { id: detail.periods[2].id }, data: { dueOn: new Date(addDays(today, -31)) } });
    await saleReminders(ctx.app.get(PrismaService), ctx.app.get(NotificationsService), new Date());
    expect((await ctx.prisma.saleLeasePeriod.findUniqueOrThrow({ where: { id: detail.periods[2].id } })).debtAt).not.toBeNull();
    expect(await ctx.prisma.notification.count({ where: { userId: head.user.id, title: { contains: 'Chuyển xử lý nợ tiền thuê' } } })).toBe(1);
    expect(await ctx.prisma.notification.count({ where: { userId: lease.user.id, title: { contains: 'quá hạn 31 ngày' } } })).toBe(1);

    // Extension keeps the sale clause and adds periods once signed.
    await http().post(`/sale/leases/${l.id}/extend`).set('Cookie', lease.cookie).send({ toOn: addDays(toOn, 90), percent: 5, saleClause: false }).expect(400);
    await http().post(`/sale/leases/${l.id}/option`).set('Cookie', sales.cookie).send({ option: 'RENEW' }).expect(201);
    const ext = (await http().post(`/sale/leases/${l.id}/extend`).set('Cookie', lease.cookie).send({ toOn: addDays(toOn, 90), percent: 5, saleClause: true }).expect(201)).body;
    await approve(ext.extensions[0].requestId, head.cookie).expect(200);
    const extended = (await http().get(`/sale/leases/${l.id}`).set('Cookie', lease.cookie).expect(200)).body;
    expect([extended.toOn, extended.lines[0].rent, extended.periods.at(-1).toOn]).toEqual([addDays(toOn, 90), '8400000', addDays(toOn, 90)]);

    // Liquidation: refund plus deductions within the deposit, approved by the Giám đốc Ban; units come back.
    const end = { reason: 'Người thuê trả trước hạn', returnedOn: today, signedOn: today, items: [{ item: 'Tường, trần, sàn', state: 'Bẩn', deduction: 2_000_000 }], refund: 31_000_000 };
    await http().post(`/sale/leases/${l.id}/end`).set('Cookie', lease.cookie).send(end).expect(400);
    const ending = (await http().post(`/sale/leases/${l.id}/end`).set('Cookie', lease.cookie).send({ ...end, refund: 30_000_000 }).expect(201)).body;
    expect(ending.status).toBe('ENDING');
    expect(await steps(ending.ending.requestId)).toEqual(['HOME-BKD-04', 'HOME-BKD-01']);
    await approve(ending.ending.requestId, acct.cookie).expect(200);
    await approve(ending.ending.requestId, head.cookie).expect(200);
    expect((await http().get(`/sale/leases/${l.id}`).set('Cookie', acct.cookie).expect(200)).body).toMatchObject({ status: 'ENDED', can: { refund: true } });
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[0]!.id } }))).toMatchObject({ status: 'AVAILABLE', leasedTo: '' });
    await http().post(`/sale/leases/${l.id}/refund`).set('Cookie', acct.cookie).send({ refundOn: today }).expect(400);
    await http().post(`/sale/leases/${l.id}/refund`).set('Cookie', acct.cookie).send({ refundOn: today, refundRef: 'FT9' }).expect(201);
  });

  it('takes over old leases as legacy, sells a leased unit only under a confirmed plan, and blocks the plain release', async () => {
    const { lease, sales, legal, acct, units } = await setUp();
    await ctx.prisma.saleUnit.updateMany({ where: { id: { in: [units[0]!.id, units[1]!.id] } }, data: { status: 'LEASED', leasedTo: 'Công ty TNHH Gotek' } });
    expect((await http().post('/sale/leases/import').set('Cookie', lease.cookie).send({ projectCode: '04' }).expect(200)).body).toEqual({ leases: 1, units: 2 });
    expect((await http().post('/sale/leases/import').set('Cookie', lease.cookie).send({ projectCode: '04' }).expect(200)).body).toEqual({ leases: 0, units: 0 });
    const list = (await http().get('/sale/leases?project=04&flag=legacy').set('Cookie', lease.cookie).expect(200)).body;
    expect(list.items[0]).toMatchObject({ tenantName: 'Công ty TNHH Gotek', legacy: true, saleClause: false, units: 2, status: 'ACTIVE' });
    // Terms filled in later without adding the clause; no price list needed for a lease taken over.
    const l = list.items[0];
    await http().patch(`/sale/leases/${l.id}`).set('Cookie', lease.cookie).send({ projectCode: '04', tenantName: 'Công ty TNHH Gotek', tenantKind: 'COMPANY', fromOn: addDays(today, -30), toOn: addDays(today, 335), payMonths: 3, saleClause: false, lines: [{ unitId: units[0]!.id, rent: 6_000_000, deposit: 12_000_000 }, { unitId: units[1]!.id, rent: 6_000_000, deposit: 12_000_000 }] }).expect(200);

    await http().post(`/sale/units/${units[0]!.id}/release`).set('Cookie', (await signInAs('kd', ['HOME-BKD-01'])).cookie).expect(409);
    // The stock screen hides «Chuyển sang bán» for it instead of offering a button that is refused.
    const stock = (await http().get('/sale/stock-report?project=04').set('Cookie', lease.cookie).expect(200)).body;
    expect(stock.units.find((u: { id: string }) => u.id === units[0]!.id)).toMatchObject({ status: 'LEASED', inLease: true });

    const o = (await http().post('/sale/lease-offers').set('Cookie', sales.cookie).send({ unitId: units[0]!.id }).expect(201)).body;
    await http().post(`/sale/lease-offers/${o.id}/offer`).set('Cookie', sales.cookie).send({ price: 1_500_000_000, sentOn: today, replyBy: addDays(today, 7) }).expect(409);
    const reviewed = (await http().post(`/sale/lease-offers/${o.id}/review`).set('Cookie', lease.cookie).send({ note: 'Người thuê hợp tác' }).expect(201)).body;
    expect(reviewed.review).toContain('Điều khoản bán: không có');
    await http().post(`/sale/lease-offers/${o.id}/offer`).set('Cookie', sales.cookie).send({ price: 1_500_000_000, sentOn: today, replyBy: addDays(today, 7) }).expect(201);
    await http().post(`/sale/lease-offers/${o.id}/reply`).set('Cookie', sales.cookie).send({ reply: 'NONE', replyOn: today }).expect(409);
    await http().post(`/sale/lease-offers/${o.id}/reply`).set('Cookie', sales.cookie).send({ reply: 'DECLINE', replyOn: today }).expect(201);
    expect(await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[0]!.id } })).toMatchObject({ group: 'B', status: 'AVAILABLE', leasedTo: 'Công ty TNHH Gotek' });

    await http().post(`/sale/lease-offers/${o.id}/viewings`).set('Cookie', lease.cookie).send({ at: today, noticedOn: today }).expect(400);
    await http().post(`/sale/lease-offers/${o.id}/viewings`).set('Cookie', lease.cookie).send({ at: addDays(today, 2), noticedOn: today }).expect(201);
    // An old lease without the clause is sold with the buyer taking it over, unless the tenant agreed in writing.
    await http().post(`/sale/lease-offers/${o.id}/reconcile`).set('Cookie', acct.cookie).send({ transferOn: today, rentDue: 0, toBuyer: 0, refund: 0, offset: 0 }).expect(409);
    await http().post(`/sale/lease-offers/${o.id}/plan`).set('Cookie', sales.cookie).send({ plan: 'INHERIT', note: 'Người mua kế thừa' }).expect(403);
    await http().post(`/sale/lease-offers/${o.id}/plan`).set('Cookie', legal.cookie).send({ plan: 'LIQUIDATE', note: 'Thanh lý trước hạn' }).expect(409);
    await http().post(`/sale/lease-offers/${o.id}/plan`).set('Cookie', legal.cookie).send({ plan: 'INHERIT', note: 'Người mua kế thừa đến hết hạn' }).expect(201);
    await http().post(`/sale/lease-offers/${o.id}/reconcile`).set('Cookie', acct.cookie).send({ transferOn: today, rentDue: 0, toBuyer: 13_000_000, refund: 0, offset: 0 }).expect(400);
    await http().post(`/sale/lease-offers/${o.id}/reconcile`).set('Cookie', acct.cookie).send({ transferOn: today, rentDue: 0, toBuyer: 12_000_000, refund: 0, offset: 0 }).expect(201);
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[0]!.id } })).leasedTo).toBe('');
    expect((await http().get(`/sale/leases/${l.id}`).set('Cookie', lease.cookie).expect(200)).body).toMatchObject({ status: 'ACTIVE', lines: expect.arrayContaining([expect.objectContaining({ code: 'N3-101', endedOn: today })]) });
  });

  it('answers a repair within working hours, needs quotes and the matrix, accepts with photos and adds the cost to the unit', async () => {
    const { head, lease, acct, ceo, units } = await setUp();
    const t = (await http().post('/sale/repairs').set('Cookie', lease.cookie).send({ unitId: units[0]!.id, requester: 'Người thuê', phone: '0901', source: 'TENANT', description: 'Rò nước nhà vệ sinh' }).expect(201)).body;
    expect(new Date(t.respondBy).getTime()).toBeGreaterThan(Date.now());
    await http().post(`/sale/repairs/${t.id}/respond`).set('Cookie', lease.cookie).send({ priority: 'NORMAL', payer: 'BAN' }).expect(201);
    await http().post(`/sale/repairs/${t.id}/estimate`).set('Cookie', lease.cookie).send({ items: [{ item: 'Thay ống', estimate: 6_000_000 }] }).expect(400);
    await http().post(`/sale/repairs/${t.id}/estimate`).set('Cookie', lease.cookie).send({ items: [{ item: 'Thay ống', estimate: 6_000_000, quotes: [{ supplier: 'Công ty A', amount: 6_000_000 }, { supplier: 'Công ty B', amount: 6_500_000 }] }] }).expect(201);
    const sent = (await http().post(`/sale/repairs/${t.id}/submit`).set('Cookie', lease.cookie).expect(201)).body;
    expect(await steps(sent.approvalRequestId)).toEqual(['HOME-BKD-04', 'HOME-BKD-01']);
    await http().post(`/sale/repairs/${t.id}/done`).set('Cookie', lease.cookie).send({ doneOn: today, cost: 6_000_000 }).expect(409);
    await approve(sent.approvalRequestId, acct.cookie).expect(200);
    await approve(sent.approvalRequestId, head.cookie).expect(200);
    const approved = (await http().get(`/sale/repairs/${t.id}`).set('Cookie', lease.cookie).expect(200)).body;
    expect(approved.status).toBe('APPROVED');
    expect(new Date(approved.dueBy).getTime() - Date.now()).toBeGreaterThan(6 * 86_400_000);
    await http().post(`/sale/repairs/${t.id}/done`).set('Cookie', lease.cookie).send({ doneOn: today, cost: 5_800_000 }).expect(201);
    await http().post(`/sale/repairs/${t.id}/accept`).set('Cookie', lease.cookie).send({}).expect(409);
    await photo('salerepair', t.id, lease.user.id);
    await photo('salerepair', t.id, lease.user.id);
    expect((await http().post(`/sale/repairs/${t.id}/accept`).set('Cookie', lease.cookie).send({}).expect(201)).body.status).toBe('ACCEPTED');
    const seen = (await http().get('/sale/stock/units?project=04').set('Cookie', acct.cookie).expect(200)).body;
    expect(seen.items.find((u: { code: string }) => u.code === 'N3-101').repairCost).toBe('5800000');

    // Above 20 million the CEO approves after the Giám đốc Ban, Kế toán Ban and the finance department.
    const big = (await http().post('/sale/repairs').set('Cookie', lease.cookie).send({ unitId: units[1]!.id, requester: 'Ban', source: 'SALE', description: 'Cải tạo bếp' }).expect(201)).body;
    await http().post(`/sale/repairs/${big.id}/respond`).set('Cookie', lease.cookie).send({ priority: 'UPGRADE', payer: 'BAN' }).expect(201);
    await http().post(`/sale/repairs/${big.id}/estimate`).set('Cookie', lease.cookie).send({ items: [{ item: 'Bếp', estimate: 25_000_000, quotes: [{ supplier: 'Công ty A', amount: 25_000_000 }, { supplier: 'Công ty B', amount: 26_000_000 }] }] }).expect(201);
    expect(await steps((await http().post(`/sale/repairs/${big.id}/submit`).set('Cookie', lease.cookie).expect(201)).body.approvalRequestId)).toEqual(['HOME-BKD-01', 'HOME-BKD-04', 'HOME-FIN-01', 'HOME-BOD-01']);
    void ceo;
  });

  it('hands over a sold unit after the debt check, opens tickets for defects and files its book in a batch until the owner collects it', async () => {
    const { head, acct, care, titles, legal, units } = await setUp({ batchMin: 2, batchMax: 100 });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Trần Mua', phone: '0902000222' } });
    const k = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '04', unitId: units[2]!.id, customerId: customer.id, salesUserId: head.user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date(today), createdById: head.user.id } });
    await ctx.prisma.saleUnit.update({ where: { id: units[2]!.id }, data: { status: 'CONTRACTED' } });

    const record = { handedOn: today, items: [{ item: 'Vệ sinh', state: 'Đạt' }], electricity: 10, water: 2, keys: 3, recipient: 'Trần Mua', proxy: false, defects: [{ text: 'Trầy cửa sổ', dueOn: addDays(today, 5) }] };
    await http().post(`/sale/handovers/${k.id}/notice`).set('Cookie', care.cookie).send({ noticeOn: today, plannedOn: addDays(today, 3) }).expect(400);
    await http().post(`/sale/handovers/${k.id}/notice`).set('Cookie', care.cookie).send({ noticeOn: today, plannedOn: addDays(today, 7) }).expect(201);
    await http().post(`/sale/handovers/${k.id}/reschedule`).set('Cookie', care.cookie).send({ plannedOn: addDays(today, 30) }).expect(400);
    await http().post(`/sale/handovers/${k.id}/reschedule`).set('Cookie', care.cookie).send({ plannedOn: addDays(today, 10) }).expect(201);
    await http().post(`/sale/handovers/${k.id}/reschedule`).set('Cookie', care.cookie).send({ plannedOn: addDays(today, 12) }).expect(409);
    await http().post(`/sale/handovers/${k.id}/record`).set('Cookie', care.cookie).send(record).expect(409);
    await http().put(`/sale/handovers/${k.id}`).set('Cookie', care.cookie).send({ handedOn: today, titleSteps: [] }).expect(409);
    await http().post(`/sale/handovers/${k.id}/debt`).set('Cookie', care.cookie).send({}).expect(403);
    await http().post(`/sale/handovers/${k.id}/debt`).set('Cookie', acct.cookie).send({ note: 'Đã thu 95 %' }).expect(201);
    const done = (await http().post(`/sale/handovers/${k.id}/record`).set('Cookie', care.cookie).send(record).expect(201)).body;
    expect(done.recordNo).toMatch(/^BBBG-/);
    expect(done.defects[0].code).toMatch(/^YC-/);
    expect(await ctx.prisma.saleTicket.findFirstOrThrow({ where: { contractId: k.id, category: 'QUALITY' } })).toMatchObject({ assignedSeat: 'HOME-BKD-03', projectCode: '04' });
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[2]!.id } })).status).toBe('HANDED_OVER');
    expect((await http().get(`/sale/handovers/${k.id}/print`).set('Cookie', care.cookie).expect(200)).body.body).toContain('Chỉ số điện: 10');

    // Units sold before the system come from the debt workbook; a book already handed over is left out.
    const imp = await ctx.prisma.saleLedgerImport.create({ data: { projectCode: '04', fileName: 'TN.xlsx', stated: {}, importedById: head.user.id } });
    const line = (unitCode: string, titleStatus: string, remaining: number) => ({ importId: imp.id, projectCode: '04', section: 'SPA', house: 'N1', unitCode, customerName: `Khách ${unitCode}`, total: 1, dueToDate: 1, paid: 1, overdue: 0, remaining, titleStatus });
    await ctx.prisma.saleLedgerLine.createMany({ data: [line('TN_N1_01', '', 0), line('TN_N1_02', 'Chưa nộp hồ sơ', 50_000_000), line('TN_N1_03', 'Đã có sổ - đã bàn giao', 0), line('TN_N1_04', 'Đã có sổ - chưa bàn giao', 0)] });
    expect((await http().post('/sale/titles/sync').set('Cookie', titles.cookie).send({ projectCode: '04' }).expect(200)).body).toEqual({ added: 3 });
    expect((await http().post('/sale/titles/sync').set('Cookie', titles.cookie).send({ projectCode: '04' }).expect(200)).body).toEqual({ added: 0 });
    const all = (await http().get('/sale/titles?project=04&size=50').set('Cookie', titles.cookie).expect(200)).body;
    expect(all.items.map((t: { unitCode: string; category: string; step: string }) => [t.unitCode, t.category, t.step])).toEqual([
      ['N3-103', 'MISSING', 'LISTED'], ['TN_N1_01', 'MISSING', 'LISTED'], ['TN_N1_02', 'OWING', 'LISTED'], ['TN_N1_04', 'MISSING', 'IN_STOCK'],
    ]);
    const id = (code: string) => all.items.find((t: { unitCode: string }) => t.unitCode === code).id as string;

    await http().post('/sale/titles/category').set('Cookie', titles.cookie).send({ ids: [id('TN_N1_01')], category: 'PROJECT' }).expect(200);
    await http().post('/sale/titles/batches').set('Cookie', titles.cookie).send({ projectCode: '04', titleIds: [id('N3-103'), id('TN_N1_01')] }).expect(409);
    await http().post('/sale/titles/batches').set('Cookie', titles.cookie).send({ projectCode: '04', titleIds: [id('N3-103')] }).expect(400);
    const b = (await http().post('/sale/titles/batches').set('Cookie', titles.cookie).send({ projectCode: '04', titleIds: [id('N3-103'), id('TN_N1_02')], collectOn: addDays(today, 5) }).expect(201)).body;
    expect(b.titles[0]).toMatchObject({ step: 'BATCH', seat: 'Chuyên viên Pháp chế', dueOn: addDays(today, 3) });
    await http().post(`/sale/titles/batches/${b.id}/notice`).set('Cookie', care.cookie).send({ noticeOn: today }).expect(409);
    await http().post(`/sale/titles/batches/${b.id}/investor`).set('Cookie', titles.cookie).send({}).expect(403);
    await http().post(`/sale/titles/batches/${b.id}/investor`).set('Cookie', legal.cookie).send({ note: 'Đủ hồ sơ dự án' }).expect(201);
    const noticed = (await http().post(`/sale/titles/batches/${b.id}/notice`).set('Cookie', care.cookie).send({ noticeOn: today }).expect(201)).body;
    expect(noticed.titles[0]).toMatchObject({ step: 'PAPERS', dueOn: addDays(today, 10) });
    expect((await http().get(`/sale/titles/batches/${b.id}/papers`).set('Cookie', care.cookie).expect(200)).body.body).toContain('50.000.000 đồng');

    const t = id('N3-103');
    const papers = noticed.titles[0].papers.map((p: { item: string }) => ({ item: p.item, received: true }));
    await http().post(`/sale/titles/${t}/debt`).set('Cookie', acct.cookie).send({}).expect(409);
    await http().post(`/sale/titles/${t}/papers`).set('Cookie', titles.cookie).send({ papers }).expect(201);
    await http().post(`/sale/titles/${t}/debt`).set('Cookie', acct.cookie).send({ taxAmount: 12_000_000, taxNote: 'Lệ phí trước bạ' }).expect(201);
    // The one who took the papers does not cross-check them.
    await http().post(`/sale/titles/${t}/check`).set('Cookie', titles.cookie).expect(409);
    await http().post(`/sale/titles/${t}/check`).set('Cookie', head.cookie).expect(201);
    expect((await http().post(`/sale/titles/batches/${b.id}/submit`).set('Cookie', titles.cookie).send({ submittedOn: today, receiptNo: 'PTN-01', appointmentOn: addDays(today, 30) }).expect(201)).body.submitted).toBe(1);
    const back = (await http().post(`/sale/titles/${t}/return`).set('Cookie', titles.cookie).send({ kind: 'INFO', reason: 'Sai năm sinh', returnedOn: today }).expect(201)).body;
    expect(back).toMatchObject({ step: 'RETURNED', fixBy: addDays(today, 3), returns: 1 });
    await http().post(`/sale/titles/${t}/issued`).set('Cookie', titles.cookie).send({ issuedOn: today, issueNo: 'DA 123456' }).expect(409);
    await http().patch(`/sale/titles/${t}/receipt`).set('Cookie', titles.cookie).send({ submittedOn: today, receiptNo: 'PTN-02', appointmentOn: addDays(today, 20) }).expect(200);
    await http().post(`/sale/titles/${t}/issued`).set('Cookie', titles.cookie).send({ issuedOn: today, issueNo: 'DA 123456', bookNo: 'CS 01' }).expect(201);

    // No book leaves the safe before the final payment is confirmed; a proxy needs the power of attorney on file.
    const deliver = { deliveredOn: today, recipient: 'Trần Mua', recipientIdNo: '001090000222', proxy: true };
    await http().post(`/sale/titles/${t}/deliver`).set('Cookie', care.cookie).send(deliver).expect(409);
    // Kế toán Ban cannot confirm the final payment while the schedule still shows money owed.
    const { contractId } = await ctx.prisma.saleTitle.findUniqueOrThrow({ where: { id: t } });
    const unpaid = await ctx.prisma.saleInstallment.create({ data: { contractId: contractId!, no: 99, title: 'Đợt cuối', amount: 30_000_000, dueOn: new Date(today) } });
    expect((await http().post(`/sale/titles/${t}/final-debt`).set('Cookie', acct.cookie).expect(409)).body.message).toContain('còn nợ 30.000.000');
    await ctx.prisma.saleInstallment.delete({ where: { id: unpaid.id } });
    await http().post(`/sale/titles/${t}/final-debt`).set('Cookie', acct.cookie).expect(201);
    expect((await http().post(`/sale/titles/${t}/deliver`).set('Cookie', care.cookie).send(deliver).expect(409)).body.message).toContain('ủy quyền');
    const given = (await http().post(`/sale/titles/${t}/deliver`).set('Cookie', care.cookie).send({ ...deliver, proxy: false }).expect(201)).body;
    expect(given.recordNo).toMatch(/^BBGS-/);
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: units[2]!.id } })).status).toBe('TITLED');
    expect((await http().get(`/sale/titles/${t}/record`).set('Cookie', care.cookie).expect(200)).body.body).toContain('DA 123456');
    expect((await http().get('/sale/titles?project=04').set('Cookie', care.cookie).expect(200)).body.summary).toMatchObject({ deliveredThisYear: 1, target: 1500 });

    // Monthly count of the safe: one book (TN_N1_04) is in it.
    await http().post('/sale/titles/counts').set('Cookie', titles.cookie).send({ month: today.slice(0, 7), countedOn: today, found: 0 }).expect(400);
    const c = (await http().post('/sale/titles/counts').set('Cookie', titles.cookie).send({ month: today.slice(0, 7), countedOn: today, found: 1 }).expect(201)).body;
    await http().post(`/sale/titles/counts/${c.id}/witness`).set('Cookie', acct.cookie).expect(201);
  });
});
