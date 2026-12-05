import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

// dac-ta KD fix 8 (FR-KD-47, BR-KD-73/88): «Đề xuất hoàn tiền – đối trừ», approved by the head of sales or the director, carried out by accounting.
describe('sales: refund and offset proposals', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const boss = await signInAs('gdk', ['HOME-BOD-01']);
    const staff = await signInAs('nvkd', ['HOME-SAL-02']);
    const clerk = await signInAs('kt', ['HOME-FIN-02']);
    // The rule comes with migration 20270130110000; the harness reseeds rules from scripts/seed.ts, which does not list it yet.
    await ctx.prisma.approvalRule.upsert({ where: { code: 'SALE_REFUND' }, update: {}, create: { code: 'SALE_REFUND', name: 'Đề xuất hoàn tiền – đối trừ công nợ', tiers: { create: [{ sortOrder: 0, steps: ['HOME-SAL-01'] }] } } });
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567' } });
    const contract = async (code: string) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code, kind: 'Căn hộ', status: 'CONTRACTED' } });
      return ctx.prisma.saleContract.create({ data: { code: `HD-${code}`, projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: staff.user.id, createdById: staff.user.id, price: 1, total: 1, status: 'SIGNED', installments: { create: [{ no: 1, title: 'Ký HĐ', amount: 500_000_000, paidAmount: 300_000_000, dueOn: new Date(today) }] } } });
    };
    return { head, boss, staff, clerk, k1: await contract('A-01'), k2: await contract('A-02') };
  }
  const attach = (id: string, by: string) => ctx.prisma.storedFile.create({ data: { ownerType: 'salerefund', ownerId: id, documentId: id, version: 1, name: 'de-nghi.pdf', mime: 'application/pdf', size: 1, sha256: 'x', storageKey: id, uploadedById: by } });

  it('refunds no more than was paid, needs the papers, goes to the head of sales and is closed by accounting with the payment voucher', async () => {
    const { head, staff, clerk, k1, k2 } = await seed();
    expect((await http().post('/sale/refunds').set('Cookie', staff.cookie).send({ kind: 'REFUND', contractId: k1.id, amount: 300_000_001, reason: 'Khách đổi ý' }).expect(400)).body.message).toContain('lớn hơn số đã thu');
    await http().post('/sale/refunds').set('Cookie', staff.cookie).send({ kind: 'TRANSFER', contractId: k1.id, amount: 1_000_000, reason: 'Chuyển khoản' }).expect(400);
    await http().post('/sale/refunds').set('Cookie', staff.cookie).send({ kind: 'TRANSFER', contractId: k1.id, toContractId: k1.id, amount: 1_000_000, reason: 'Chuyển khoản' }).expect(400);
    const r = (await http().post('/sale/refunds').set('Cookie', staff.cookie).send({ kind: 'REFUND', contractId: k1.id, amount: 50_000_000, reason: 'Hoàn tiền nộp thừa' }).expect(201)).body;
    expect(r).toMatchObject({ code: expect.stringMatching(/^HT-\d{4}-0001$/), status: 'DRAFT', kindLabel: 'Hoàn tiền' });
    expect((await http().post(`/sale/refunds/${r.id}/submit`).set('Cookie', staff.cookie).expect(400)).body.message).toContain('Đính kèm chứng từ');
    await attach(r.id, staff.user.id);
    await http().post(`/sale/refunds/${r.id}/submit`).set('Cookie', staff.cookie).expect(201);
    await http().post(`/sale/refunds/${r.id}/decide`).set('Cookie', staff.cookie).send({ decision: 'APPROVE' }).expect(403);
    const row = (await http().get('/sale/refunds').set('Cookie', head.cookie).expect(200)).body.items[0];
    expect([row.status, row.canDecide, row.contract.unit]).toEqual(['PENDING', true, 'A-01']);
    await http().post(`/sale/refunds/${r.id}/decide`).set('Cookie', head.cookie).send({ decision: 'APPROVE' }).expect(201);

    // Only accounting closes it, with a refund payment voucher of this contract within the approved amount.
    const pay = (amount: number, contractId = k1.id) => ctx.prisma.salePayment.create({ data: { code: `PC-${amount}-${contractId.slice(0, 4)}`, contractId, projectCode: '08', group: 'REFUND', amount, paidOn: new Date(today), createdById: clerk.user.id } });
    const done = { doneVoucher: 'UNC-125', doneOn: today };
    await http().post(`/sale/refunds/${r.id}/done`).set('Cookie', staff.cookie).send(done).expect(403);
    await http().post(`/sale/refunds/${r.id}/done`).set('Cookie', clerk.cookie).send(done).expect(400);
    await http().post(`/sale/refunds/${r.id}/done`).set('Cookie', clerk.cookie).send({ ...done, paymentId: (await pay(60_000_000)).id }).expect(400);
    await http().post(`/sale/refunds/${r.id}/done`).set('Cookie', clerk.cookie).send({ ...done, paymentId: (await pay(50_000_000, k2.id)).id }).expect(400);
    const p = await pay(50_000_000);
    expect((await http().post(`/sale/refunds/${r.id}/done`).set('Cookie', clerk.cookie).send({ ...done, paymentId: p.id }).expect(201)).body).toMatchObject({ status: 'DONE', doneVoucher: 'UNC-125', doneOn: today, paymentId: p.id });
  });

  it('lets the director decide an offset in place of the head of sales, and a rejection sends it back', async () => {
    const { boss, staff, clerk, k1, k2 } = await seed();
    const r = (await http().post('/sale/refunds').set('Cookie', staff.cookie).send({ kind: 'OFFSET', contractId: k1.id, toContractId: k2.id, amount: 900_000_000, reason: 'Đối trừ sang căn A-02' }).expect(201)).body;
    await attach(r.id, staff.user.id);
    await http().post(`/sale/refunds/${r.id}/submit`).set('Cookie', staff.cookie).expect(201);
    expect((await http().post(`/sale/refunds/${r.id}/decide`).set('Cookie', boss.cookie).send({ decision: 'REJECT', note: 'Thiếu xác nhận của khách' }).expect(201)).body.status).toBe('REJECTED');
    await http().post(`/sale/refunds/${r.id}/submit`).set('Cookie', staff.cookie).expect(201);
    await http().post(`/sale/refunds/${r.id}/decide`).set('Cookie', boss.cookie).send({ decision: 'APPROVE' }).expect(201);
    expect((await http().post(`/sale/refunds/${r.id}/done`).set('Cookie', clerk.cookie).send({ doneVoucher: 'BT-01', doneOn: today }).expect(201)).body.status).toBe('DONE');
  });
});
