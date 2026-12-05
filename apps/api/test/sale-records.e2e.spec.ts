import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('sales record panel: notes, history and approvals (Khối record tabs)', () => {
  it('keeps notes on any sales record, shows who made it and refuses unknown kinds', async () => {
    const { cookie, user } = await signInAs('kd.chuyenvien', ['HOME-SAL-02']);
    const { cookie: outsider } = await signInAs('giamsat', ['HOME-PMO-06']);
    const c = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-T1', name: 'Nguyễn Văn Thử', createdById: user.id } });

    await http().get(`/sale/records/customer/${c.id}`).set('Cookie', outsider).expect(403);
    await http().get(`/sale/records/khong-co/${c.id}`).set('Cookie', cookie).expect(400);
    await http().get('/sale/records/customer/00000000-0000-4000-8000-000000000009').set('Cookie', cookie).expect(404);
    await http().post(`/sale/records/customer/${c.id}/notes`).set('Cookie', cookie).send({ body: '' }).expect(400);

    const notes = (await http().post(`/sale/records/customer/${c.id}/notes`).set('Cookie', cookie).send({ body: 'Khách hẹn xem căn thứ bảy' }).expect(201)).body;
    expect(notes).toMatchObject([{ body: 'Khách hẹn xem căn thứ bảy' }]);
    const s = (await http().get(`/sale/records/customer/${c.id}`).set('Cookie', cookie).expect(200)).body;
    expect(s.createdBy).toBeTruthy();
    expect(s.notes).toHaveLength(1);
    expect(s.approvals).toEqual([]);
    expect(s.history.map((h: { what: string }) => h.what)).toContain('Thêm trao đổi');
  });

  it('opens a handover by its contract before any handover step, and a receipt after it was cancelled', async () => {
    const { cookie, user } = await signInAs('kd.chuyenvien2', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '09', name: 'Thử', location: 'Hà Nội', search: 'thu' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '09', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const c = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-T2', name: 'Trần Văn Thử', createdById: user.id } });
    const k = await ctx.prisma.saleContract.create({ data: { code: 'HD-T', projectCode: '09', unitId: unit.id, customerId: c.id, salesUserId: user.id, createdById: user.id, price: 1, total: 1, status: 'SIGNED' } });
    await http().post(`/sale/records/handover/${k.id}/notes`).set('Cookie', cookie).send({ body: 'Khách hẹn nhận nhà tuần sau' }).expect(201);
    const v = await ctx.prisma.saleReceiptVoid.create({ data: { id: '00000000-0000-4000-8000-00000000aa01', createdAt: new Date(), code: 'PT-V', contractId: k.id, kind: 'INSTALLMENT', amount: 1, paidOn: new Date('2026-01-02'), method: 'BANK', reason: 'Nhầm', cancelledById: user.id, createdById: user.id } });
    expect((await http().get(`/sale/records/receipt/${v.id}`).set('Cookie', cookie).expect(200)).body.notes).toEqual([]);
  });
});
