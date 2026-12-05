import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// DA-02 «Chính sách bán hàng / cho thuê»: BR-KD-21 (schedule ≠ 100 % saves, does not submit), BR-KD-23 (sellers served),
// BR-KD-25 (new version), BR-KD-26 (in force → open bookings and draft contracts move to it).
describe('sales: sale policy', () => {
  const approve = async (id: string, people: [string, string?][]) => {
    for (const [cookie, note] of people) await http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send(note ? { note } : {}).expect(200);
  };

  it('saves a schedule short of 100 % with a warning, refuses to submit it, and moves bookings and draft contracts on approval', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const { cookie: head, user: headUser } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const people: [string, string?][] = [[chief], [legal], [boss], [boss, 'Nghị quyết HĐQT 15/2026']];
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', floorArea: 50, listPrice: 1_000_000_000, status: 'RESERVED' } });
    await ctx.prisma.saleNotice.create({ data: { code: 'TB-MOBAN-2026-0001', projectCode: '08', title: 'Mở bán A', unitIds: [unit.id], status: 'ISSUED', decidedAt: new Date(), createdById: headUser.id } });

    const v1 = (await http().post('/sale/price-lists').set('Cookie', head).send({ projectCode: '08', name: 'Chính sách đợt 1', docNo: '12/QĐ-KD', sellerTypes: ['DIRECT', 'AGENCY'] }).expect(201)).body;
    const old = (await http().post(`/sale/price-lists/${v1.id}/policies`).set('Cookie', head).send({ kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 100, days: 0 }] }).expect(201)).body;
    expect(old.warning).toBeNull();
    await approve((await http().post(`/sale/price-lists/${v1.id}/submit`).set('Cookie', head).expect(201)).body.approvalRequestId, people);

    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH000001', name: 'Nguyễn Văn A', phone: '0901000001', createdById: headUser.id } });
    const booking = await ctx.prisma.saleBooking.create({ data: { code: 'GC-1', unitId: unit.id, customerId: customer.id, salesUserId: headUser.id, priceListId: v1.id, planId: old.id, basePrice: 1_000_000_000, netPrice: 1_000_000_000, expiresAt: new Date(Date.now() + 86_400_000), status: 'CONVERTED', sellerSource: 'DIRECT' } });
    const draft = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: headUser.id, bookingId: booking.id, price: 1_000_000_000, total: 1_000_000_000, createdById: headUser.id } });

    // BR-KD-25: the issued version is not edited; a new draft version copies it whole.
    await http().put(`/sale/price-lists/${v1.id}`).set('Cookie', head).send({ name: 'Sửa' }).expect(409);
    const v2 = (await http().post(`/sale/price-lists/${v1.id}/new-version`).set('Cookie', head).expect(201)).body;
    expect(v2.version).toBe(2);
    const copy = (await http().get(`/sale/price-lists/${v2.id}`).set('Cookie', head).expect(200)).body;
    expect([copy.docNo, copy.sellerTypes, copy.policies.length, copy.status]).toEqual(['12/QĐ-KD', ['DIRECT', 'AGENCY'], 1, 'DRAFT']);
    await http().post(`/sale/price-lists/${v1.id}/new-version`).set('Cookie', head).expect(409);

    // AC-KD-07: 30 + 40 + 25 saves with «tổng 95% — cần tăng 5%», and is refused on submit.
    await http().put(`/sale/policies/${copy.policies[0].id}`).set('Cookie', head).send({ kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 40, days: 60 }, { title: 'Nhận nhà', percent: 25, days: 10, event: 'HANDOVER' }] }).expect(200)
      .then((r) => expect(r.body.warning).toBe('Tiến độ thu tiền: tổng tỷ lệ các đợt đang 95% — cần điều chỉnh tăng 5% để đủ 100%'));
    expect((await http().post(`/sale/price-lists/${v2.id}/submit`).set('Cookie', head).expect(409)).body.message).toContain('đang 95%');
    const fixed = (await http().put(`/sale/policies/${copy.policies[0].id}`).set('Cookie', head).send({ kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 40, days: 60 }, { title: 'Nhận nhà', percent: 30, days: 10, event: 'HANDOVER' }] }).expect(200)).body;
    // An event row carries the words the hand-over notice looks for.
    expect(fixed.plan[2]).toMatchObject({ title: 'Nhận nhà (trong 10 ngày kể từ ngày thông báo bàn giao)', event: 'HANDOVER', days: 10 });
    await http().put(`/sale/price-lists/${v2.id}/items`).set('Cookie', head).send({ items: [{ unitId: unit.id, price: 1_000_000_000, vatRate: 10, finishValue: 120_000_000 }] }).expect(200);

    // AC-KD-08: approved and in force, the booking and its draft contract take the new schedule and finishing value.
    await approve((await http().post(`/sale/price-lists/${v2.id}/submit`).set('Cookie', head).expect(201)).body.approvalRequestId, people);
    const lists = (await http().get('/sale/price-lists?project=08').set('Cookie', head).expect(200)).body.items;
    expect(lists.map((l: { version: number; status: string }) => [l.version, l.status])).toEqual([[2, 'ACTIVE'], [1, 'RETIRED']]);
    // Without a project the list holds every project's rounds, and rent price tables read-only, each naming its project.
    await ctx.prisma.saleLeasePrice.create({ data: { code: 'BGT-0001', projectCode: '08', quarter: '2026-Q4', lines: [{ kind: 'A1' }], note: 'Theo CSTHUE-01 v1', status: 'ACTIVE', createdById: (await ctx.prisma.user.findFirstOrThrow()).id } });
    const every = (await http().get('/sale/price-lists').set('Cookie', head).expect(200)).body.items;
    expect(every.map((l: { projectCode: string; version: number; lease?: boolean }) => [l.projectCode, l.version, !!l.lease])).toEqual([['08', 2, false], ['08', 1, false], ['08', 1, true]]);
    expect(every[2]).toMatchObject({ kind: 'LEASE', name: 'CSTHUE-01 v1', effectiveFrom: '2026-10-01', count: 1 });
    const moved = await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: booking.id } });
    expect([moved.priceListId, moved.planId, Number(moved.finishValue)]).toEqual([v2.id, fixed.id, 120_000_000]);
    const terms = (await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id: draft.id } })).terms as { schedule: { percent: number }[] };
    expect(terms.schedule.map((s) => s.percent)).toEqual([30, 40, 30]);
    expect((await http().post(`/sale/price-lists/${v2.id}/apply`).set('Cookie', head).expect(201)).body).toEqual({ bookings: 0, contracts: 0 });

    // BR-KD-23: the policy serves direct and sàn sales only; a CTV booking is refused with the reason.
    const { servesSeller } = await import('../src/sale/pricing.controller');
    const live = await ctx.prisma.salePriceList.findUniqueOrThrow({ where: { id: v2.id } });
    expect([servesSeller(live, 'DIRECT', null), servesSeller(live, 'CTV', null)]).toEqual([true, false]);
  });
});
