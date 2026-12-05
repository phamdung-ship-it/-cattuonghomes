import { vnDay } from '../src/positions/positions';
import { eventually, useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

// dac-ta KD §12.2: every sales approval of the Khối reaches «Chờ tôi duyệt» of the seat that decides it.
describe('sales: director and head-of-sales approvals through the approval centre', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const boss = await signInAs('gdk', ['HOME-BOD-01']);
    const staff = await signInAs('nvhs', ['HOME-SAL-05']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.saleLaunchCheck.create({ data: { projectCode: '08', title: 'Giấy phép xây dựng', confirmedAt: new Date(), confirmedById: head.user.id } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'RESERVED' } });
    const waiting = async (cookie: string) => (await http().get('/approvals').set('Cookie', cookie).expect(200)).body.items as { id: string; ruleCode: string; title: string }[];
    return { head, boss, staff, customer, unit, waiting };
  }

  it('sends a collect plan and a customer notice to the head of sales and follows the decision back', async () => {
    const { head, staff, waiting } = await seed();
    const plan = await ctx.prisma.saleCollectPlan.create({ data: { code: 'KHT-2026-12', month: today.slice(0, 7), createdById: staff.user.id, lines: { create: [{ projectCode: '08', unitCode: 'A-01', expected: 100, expectedOn: new Date(today) }] } } });
    await http().post(`/sale/collect-plans/${plan.id}/submit`).set('Cookie', staff.cookie).expect(201);
    const [asked] = await waiting(head.cookie);
    expect(asked).toMatchObject({ ruleCode: 'SALE_COLLECT_PLAN' });
    expect((await eventually(() => ctx.prisma.notification.findMany({ where: { userId: head.user.id } }), (n) => n.length > 0))[0]!.title).toContain('Chờ bạn duyệt');
    expect((await http().get(`/sale/collect-plans/${plan.id}`).set('Cookie', head.cookie).expect(200)).body.canApprove).toBe(true);
    expect((await http().get(`/sale/collect-plans/${plan.id}`).set('Cookie', staff.cookie).expect(200)).body.canApprove).toBe(false);
    await http().post(`/approvals/${asked!.id}/approve`).set('Cookie', head.cookie).send({}).expect(200);
    expect((await http().get(`/sale/collect-plans/${plan.id}`).set('Cookie', staff.cookie).expect(200)).body.status).toBe('APPROVED');

    const n = (await http().post('/sale/customer-notices').set('Cookie', staff.cookie).send({ title: 'Thông báo thu tiền', kind: 'PAYMENT', audience: 'PROJECT', channel: 'SMS', projectCode: '08' }).expect(201)).body;
    await http().post(`/sale/customer-notices/${n.id}/submit`).set('Cookie', staff.cookie).expect(201);
    const req = (await waiting(head.cookie)).find((r) => r.ruleCode === 'SALE_CUSTOMER_NOTICE')!;
    await http().post(`/approvals/${req.id}/reject`).set('Cookie', head.cookie).send({ note: 'Sửa nội dung' }).expect(200);
    expect((await http().get('/sale/customer-notices').set('Cookie', staff.cookie).expect(200)).body.items[0]).toMatchObject({ status: 'REJECTED', approvalRequestId: null, canDecide: false });
  });

  it('lets the block director decide what waits on the head of sales, as «TP/Giám đốc Khối» in the spec', async () => {
    const { boss, staff, waiting } = await seed();
    const plan = await ctx.prisma.saleCollectPlan.create({ data: { code: 'KHT-2026-12', month: today.slice(0, 7), createdById: staff.user.id, lines: { create: [{ projectCode: '08', unitCode: 'A-01', expected: 100, expectedOn: new Date(today) }] } } });
    await http().post(`/sale/collect-plans/${plan.id}/submit`).set('Cookie', staff.cookie).expect(201);
    const [asked] = await waiting(boss.cookie);
    expect(asked).toMatchObject({ ruleCode: 'SALE_COLLECT_PLAN' });
    expect((await http().get(`/sale/collect-plans/${plan.id}`).set('Cookie', boss.cookie).expect(200)).body.canApprove).toBe(true);
    await http().post(`/approvals/${asked!.id}/approve`).set('Cookie', boss.cookie).send({}).expect(200);
    expect((await http().get(`/sale/collect-plans/${plan.id}`).set('Cookie', staff.cookie).expect(200)).body.status).toBe('APPROVED');
  });

  it('signs a contract only on «Duyệt & chuyển Đã ký» by the head of sales or a delegate within the limit, checking the NOXH file', async () => {
    const { head, staff, customer, unit, waiting } = await seed();
    const file = await ctx.prisma.saleNoxhFile.create({ data: { code: 'NOXH-2026-0001', projectCode: '08', unitId: unit.id, customerId: customer.id, receivedOn: new Date(today), status: 'REVIEW', createdById: staff.user.id } });
    const k = await ctx.prisma.saleContract.create({
      data: {
        code: 'HDMB-2026-0001', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: staff.user.id, createdById: staff.user.id, noxhFileId: file.id,
        price: 2_000_000_000, total: 2_000_000_000, body: 'Số {{so_hop_dong}} ngày {{ngay_ky}}', terms: { schedule: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Sau 60 ngày', percent: 70, days: 60 }] },
      },
    });
    await http().post(`/sale/contracts/${k.id}/ready`).set('Cookie', staff.cookie).expect(201);
    let c = (await http().get(`/sale/contracts/${k.id}`).set('Cookie', staff.cookie).expect(200)).body;
    expect([c.status, c.statusLabel, c.can.approve, c.can.sign, c.signing.waitingOn]).toEqual(['READY', 'Chờ duyệt & chuyển Đã ký', false, false, 'Trưởng phòng Kinh doanh']);
    expect((await waiting(head.cookie)).map((r) => r.ruleCode)).toEqual(['SALE_CONTRACT_SIGN']);
    // The staff who drafted it may not sign it, neither directly nor through the approval.
    await http().post(`/sale/contracts/${k.id}/sign`).set('Cookie', staff.cookie).send({ contractNo: 'X-01', signedOn: today, method: 'PAPER' }).expect(409);
    await http().post(`/sale/contracts/${k.id}/approve-sign`).set('Cookie', staff.cookie).send({}).expect(403);

    // A delegate of the head signs up to the delegation's limit.
    const deputy = await signInAs('pho', ['HOME-SAL-02']);
    await ctx.prisma.delegation.create({ data: { positionCode: 'HOME-SAL-01', toUserId: deputy.user.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 86_400_000), reason: 'Nghỉ phép', maxAmount: 1_000_000_000, createdBy: head.user.id } });
    expect((await http().get(`/sale/contracts/${k.id}`).set('Cookie', deputy.cookie).expect(200)).body.can.approve).toBe(true);
    expect((await http().post(`/sale/contracts/${k.id}/approve-sign`).set('Cookie', deputy.cookie).send({}).expect(403)).body.message).toContain('hạn mức ủy quyền');

    // AC-KD-15: no SXD result yet, the contract stays unsigned.
    const refused = (await http().post(`/sale/contracts/${k.id}/approve-sign`).set('Cookie', head.cookie).send({}).expect(409)).body.message;
    expect(refused).toContain('Chưa có kết quả xét duyệt của Sở Xây dựng');
    await ctx.prisma.saleNoxhFile.update({ where: { id: file.id }, data: { status: 'APPROVED', sxdResult: 'OK', sxdDocNo: '123/SXD' } });
    c = (await http().post(`/sale/contracts/${k.id}/approve-sign`).set('Cookie', head.cookie).send({}).expect(201)).body;
    const no = `HDCH.${today.slice(2, 4)}${today.slice(5, 7)}-0001`;
    expect([c.status, c.signedOn, c.contractNo, c.body]).toEqual(['SIGNED', today, no, `Số ${no} ngày ${today.split('-').reverse().join('/')}`]);
    expect(c.installments).toHaveLength(2);
  });

  it('sends a rejected contract back to draft, and an appendix through approval to signing with its signed copy', async () => {
    const { head, boss, staff, customer, unit, waiting } = await seed();
    const k = await ctx.prisma.saleContract.create({ data: { code: 'HDMB-2026-0002', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: staff.user.id, createdById: staff.user.id, price: 1, total: 1, terms: { schedule: [{ title: 'Ký HĐ', percent: 100, days: 0 }] } } });
    await http().post(`/sale/contracts/${k.id}/ready`).set('Cookie', staff.cookie).expect(201);
    await http().post(`/sale/contracts/${k.id}/return-sign`).set('Cookie', head.cookie).send({ note: 'Sai địa chỉ bên mua' }).expect(201);
    expect((await http().get(`/sale/contracts/${k.id}`).set('Cookie', staff.cookie).expect(200)).body).toMatchObject({ status: 'DRAFT', approvalRequestId: null });
    await http().post(`/sale/contracts/${k.id}/ready`).set('Cookie', staff.cookie).expect(201);
    await http().post(`/sale/contracts/${k.id}/approve-sign`).set('Cookie', head.cookie).send({ contractNo: 'HĐ-02' }).expect(201);

    const a = (await http().post(`/sale/contracts/${k.id}/appendices`).set('Cookie', staff.cookie).send({ title: 'Giãn tiến độ', body: '', approvalLevel: 'BLOCK_DIRECTOR', signedOn: today }).expect(201)).body;
    expect([a.status, a.signedOn]).toEqual(['DRAFT', null]);
    await http().post(`/sale/appendices/${a.id}/sign`).set('Cookie', staff.cookie).send({ signedOn: today }).expect(409);
    await http().post(`/sale/appendices/${a.id}/submit`).set('Cookie', staff.cookie).expect(201);
    expect(await waiting(head.cookie)).toEqual([]);
    const [asked] = await waiting(boss.cookie);
    expect(asked).toMatchObject({ ruleCode: 'SALE_APPENDIX_BOD' });
    await http().post(`/approvals/${asked!.id}/approve`).set('Cookie', boss.cookie).send({}).expect(200);
    expect((await http().post(`/sale/appendices/${a.id}/sign`).set('Cookie', staff.cookie).send({ signedOn: today }).expect(400)).body.message).toContain('Đính kèm bản phụ lục đã ký');
    await ctx.prisma.storedFile.create({ data: { ownerType: 'saleappendix', ownerId: a.id, documentId: a.id, version: 1, name: 'pl.pdf', mime: 'application/pdf', size: 1, sha256: 'x', storageKey: a.id, uploadedById: staff.user.id } });
    expect((await http().post(`/sale/appendices/${a.id}/sign`).set('Cookie', staff.cookie).send({ signedOn: today }).expect(200)).body).toMatchObject({ status: 'SIGNED' });
  });
});
