import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// GD-03 «Thông báo mở bán / cho thuê căn hộ»: drafted, approved by the head of sales, issuing puts the units on sale.
describe('sales: sale notices', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const seller = await signInAs('nvkd', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const unit = (code: string) => ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code, kind: 'Căn hộ', status: 'NOT_LAUNCHED' } });
    const [a, b, c] = [await unit('A-01'), await unit('A-02'), await unit('A-03')];
    await ctx.prisma.salePriceList.create({ data: { projectCode: '08', code: 'BG-08-1', name: 'Đợt 1', version: 1, status: 'ACTIVE', createdById: head.user.id, items: { create: [a, b].map((u) => ({ unitId: u.id, price: 1_000_000_000 })) } } });
    return { head, seller, a, b, c };
  }
  const status = async (id: string) => (await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id } })).status;

  it('issues a round, puts its units on sale, withdraws one and cancels the rest', async () => {
    const { head, seller, a, b, c } = await seed();
    const draft = { projectCode: '08', deal: 'SALE', title: 'Mở bán đợt 1 tòa A', docNo: '01/TB-KD', openOn: '2026-12-01', closeOn: '2026-12-15', unitIds: [a.id, b.id] };
    await http().post('/sale/notices').set('Cookie', seller.cookie).send({ ...draft, closeOn: '2026-11-01' }).expect(400);
    const n = (await http().post('/sale/notices').set('Cookie', seller.cookie).send(draft).expect(201)).body;
    expect(n).toMatchObject({ code: expect.stringMatching(/^TB-MOBAN-\d{4}-0001$/), status: 'DRAFT' });
    await http().post(`/sale/notices/${n.id}/submit`).set('Cookie', seller.cookie).expect(200);
    // The seller cannot approve; a second round on the same unit clashes.
    await http().post(`/sale/notices/${n.id}/decide`).set('Cookie', seller.cookie).send({ decision: 'APPROVE' }).expect(403);
    const other = (await http().post('/sale/notices').set('Cookie', seller.cookie).send({ ...draft, title: 'Đợt trùng', unitIds: [b.id, c.id] }).expect(409)).body;
    expect(other.message).toContain('A-02');
    await http().post(`/sale/notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'APPROVE' }).expect(200);
    expect([await status(a.id), await status(b.id)]).toEqual(['AVAILABLE', 'AVAILABLE']);

    await ctx.prisma.saleUnit.update({ where: { id: b.id }, data: { status: 'RESERVED' } });
    const list = (await http().get('/sale/notices?project=08').set('Cookie', head.cookie).expect(200)).body;
    expect(list.items[0]).toMatchObject({ units: 2, taken: 1, free: 1, status: 'ISSUED' });
    // «Rút căn» is the head of sales' or the director's, and the notice keeps who took which unit out and why.
    await http().post(`/sale/notices/${n.id}/withdraw`).set('Cookie', seller.cookie).send({ unitId: a.id, reason: 'Chủ đầu tư giữ lại' }).expect(403);
    expect((await http().get(`/sale/notices/${n.id}`).set('Cookie', seller.cookie).expect(200)).body.canWithdraw).toBe(false);
    const { cookie: director, user: directorUser } = await signInAs('gdk', ['HOME-BOD-01']);
    await http().post(`/sale/notices/${n.id}/withdraw`).set('Cookie', director).send({ unitId: b.id, reason: 'Khách đã giữ chỗ' }).expect(409);
    const after = (await http().post(`/sale/notices/${n.id}/withdraw`).set('Cookie', director).send({ unitId: a.id, reason: 'Chủ đầu tư giữ lại' }).expect(200)).body;
    expect([after.unitIds, after.withdrawn.map((w: { code: string; byId: string }) => [w.code, w.byId]), await status(a.id)]).toEqual([[b.id], [['A-01', directorUser.id]], 'NOT_LAUNCHED']);

    await http().post(`/sale/notices/${n.id}/cancel`).set('Cookie', seller.cookie).send({ reason: 'Dừng đợt' }).expect(403);
    await http().post(`/sale/notices/${n.id}/cancel`).set('Cookie', head.cookie).send({ reason: 'Dừng đợt' }).expect(200);
    // The taken unit keeps its hold.
    expect(await status(b.id)).toBe('RESERVED');
  });

  it('issues a Khối round before its price, and lets the head of sales reject with a reason', async () => {
    const { head, seller, c } = await seed();
    const n = (await http().post('/sale/notices').set('Cookie', seller.cookie).send({ projectCode: '08', deal: 'SALE', title: 'Đợt 2', unitIds: [c.id] }).expect(201)).body;
    await http().post(`/sale/notices/${n.id}/submit`).set('Cookie', seller.cookie).expect(200);
    await http().post(`/sale/notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'REJECT' }).expect(400);
    expect((await http().post(`/sale/notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'REJECT', note: 'Sai tên đợt' }).expect(200)).body.status).toBe('REJECTED');
    await http().post(`/sale/notices/${n.id}/submit`).set('Cookie', seller.cookie).expect(200);
    // dac-ta BR-KD-12: issuing opens the units for sale; the Khối's price comes later from the policy of this notice.
    expect((await http().post(`/sale/notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'APPROVE' }).expect(200)).body.status).toBe('ISSUED');
    expect(await status(c.id)).toBe('AVAILABLE');
  });

  it('keeps the lease policy a lease notice names, and none on a sale notice', async () => {
    const { head, seller, c } = await seed();
    const policy = await ctx.prisma.salePriceList.create({ data: { projectCode: '08', code: 'BG-08-2', name: 'Cho thuê', version: 2, kind: 'LEASE', status: 'ACTIVE', createdById: head.user.id } });
    const send = { projectCode: '08', deal: 'LEASE', title: 'Cho thuê đợt 1', unitIds: [c.id], policyId: policy.id };
    // Their V277: every unit of a lease notice needs a plan, let or sold on the sale plan.
    await http().post('/sale/notices').set('Cookie', seller.cookie).send(send).expect(400);
    await http().post('/sale/notices').set('Cookie', seller.cookie).send({ ...send, unitPlans: { [c.id]: 'RENT' } }).expect(400);
    const lease = (await http().post('/sale/notices').set('Cookie', seller.cookie).send({ ...send, unitPlans: { [c.id]: 'SELL', stray: 'LEASE' } }).expect(201)).body;
    expect(lease.policyId).toBe(policy.id);
    expect(lease.unitPlans).toEqual({ [c.id]: 'SELL' });
    expect((await http().get(`/sale/notices/${lease.id}`).set('Cookie', seller.cookie).expect(200)).body.unitList.map((u: { plan: string }) => u.plan)).toEqual(['SELL']);
    const sale = (await http().put(`/sale/notices/${lease.id}`).set('Cookie', seller.cookie).send({ projectCode: '08', deal: 'SALE', title: 'Mở bán đợt 1', unitIds: [c.id], policyId: policy.id }).expect(200)).body;
    expect(sale.policyId).toBeNull();
    expect(sale.unitPlans).toEqual({});
  });
});
