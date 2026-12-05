import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('payment claims: mistakes and who is told (TT-02)', () => {
  it('tells the next person at each step, lets the maker fix or delete, and undoes an approval', async () => {
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: site, user: siteUser } = await signInAs('gst', ['HOME-PMO-05']);
    const { cookie: qs2 } = await signInAs('qs2', ['HOME-PMO-04']);
    const { user: clerk } = await signInAs('kt', ['HOME-FIN-02']);

    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '12', lotCode: null, number: 'HĐ-G01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1000000000', status: 'ACTIVE', retentionRate: 5 } });
    const item = await ctx.prisma.contractItem.create({ data: { contractId: contract.id, code: 'BT-01', name: 'Bê tông', unit: 'm3', quantity: '1200', unitPrice: '1850000' } });
    await ctx.prisma.inspection.create({ data: { projectCode: '12', number: 1, lotCode: 'G01', location: 'Móng', activity: 'Bê tông', itemId: item.id, quantity: '50', status: 'PASSED', signedAt: new Date(), requestedById: siteUser.id } });

    const claim = (await http().post(`/payments/${contract.id}/claims`).set('Cookie', qs).send({ penalty: '0' }).expect(201)).body;
    expect(claim.requested).toBe('87875000');
    const bell = await ctx.prisma.notification.findFirstOrThrow({ where: { userId: siteUser.id } });
    expect(bell).toMatchObject({ title: 'Thanh toán đợt 1 · HĐ-G01 chờ xác nhận khối lượng', link: `/thanh-toan?project=12&contract=${contract.id}&claim=${claim.id}` });

    // The maker fixes a penalty, then deletes it; nothing is left behind.
    expect((await http().patch(`/payments/claims/${claim.id}`).set('Cookie', qs).send({ penalty: '1000000' }).expect(200)).body.requested).toBe('86875000');
    await http().delete(`/payments/claims/${claim.id}`).set('Cookie', qs).expect(200);

    const again = (await http().post(`/payments/${contract.id}/claims`).set('Cookie', qs).send({}).expect(201)).body;
    // The queue's link names the project: the payment screen lists contracts of one project only.
    expect((await http().get('/payment-queue?project=12&queue=SENT').set('Cookie', qs).expect(200)).body.items[0].link).toBe(`/thanh-toan?project=12&contract=${contract.id}&claim=${again.id}`);
    // «Chờ tôi duyệt» lists the claim for whoever must act next, not for its maker.
    expect((await http().get('/my-work').set('Cookie', site).expect(200)).body).toMatchObject([{ kind: 'claim', id: again.id, actions: [{ label: 'Trả lại' }, { label: 'Xác nhận' }] }]);
    expect((await http().get('/my-work').set('Cookie', qs).expect(200)).body).toEqual([]);
    await http().post(`/payments/claims/${again.id}/confirm`).set('Cookie', site).expect(201);
    expect((await http().get('/my-work').set('Cookie', qs2).expect(200)).body[0].actions[1].label).toBe('Duyệt');
    await http().patch(`/payments/claims/${again.id}`).set('Cookie', qs).send({ penalty: '5' }).expect(409);
    await http().delete(`/payments/claims/${again.id}`).set('Cookie', qs).expect(409);
    expect(await ctx.prisma.notification.count({ where: { userId: qsUser.id, title: { contains: 'chờ duyệt giá trị' } } })).toBe(1);

    await http().post(`/payments/claims/${again.id}/approve`).set('Cookie', qs2).expect(201);
    expect(await ctx.prisma.notification.count({ where: { userId: clerk.id, title: { contains: 'đã duyệt, lập đề nghị chi' } } })).toBe(1);
    expect((await http().post(`/payments/claims/${again.id}/unapprove`).set('Cookie', qs2).expect(201)).body.status).toBe('CONFIRMED');
    await http().post(`/payments/claims/${again.id}/reject`).set('Cookie', site).send({ note: 'Thiếu bảng tính' }).expect(201);
    expect(await ctx.prisma.notification.count({ where: { userId: qsUser.id, title: { contains: 'bị trả lại: Thiếu bảng tính' } } })).toBe(1);
    await http().delete(`/payments/claims/${again.id}`).set('Cookie', qs).expect(200);
  });
});
