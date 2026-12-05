import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('electronic debt statements with contractors (FI-04)', () => {
  it('freezes the figures for one contractor and lets only that contractor confirm or dispute them', async () => {
    const { user: clerkUser, cookie: clerk } = await signInAs('ktt2', ['HOME-FIN-02']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
    const { cookie: partner } = await signInAs('nta', [], { contractor: 'Công ty CP Xây dựng A' });
    const { cookie: other } = await signInAs('ntb', [], { contractor: 'Công ty B' });
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const c = await ctx.prisma.contract.create({ data: { projectCode: '08', lotCode: 'G01', number: 'HĐ-01', name: 'Thi công móng', contractor: 'Công ty CP Xây dựng A', value: '1000', appendixValue: '100', paid: '400', status: 'ACTIVE' } });
    await ctx.prisma.contract.create({ data: { projectCode: '08', number: 'HĐ-02', name: 'Khác', contractor: 'Công ty B', value: '5', status: 'ACTIVE' } });
    await ctx.prisma.paymentClaim.create({ data: { contractId: c.id, number: 1, periodTo: new Date('2026-10-31'), completed: '500', previous: '0', current: '500', recovery: '0', retention: '25', requested: '475', status: 'APPROVED', createdById: clerkUser.id } });
    await ctx.prisma.paymentClaim.create({ data: { contractId: c.id, number: 2, periodTo: new Date('2026-12-31'), completed: '900', previous: '500', current: '400', recovery: '0', retention: '20', requested: '380', status: 'APPROVED', createdById: clerkUser.id } });
    await ctx.prisma.ledgerDebt.create({ data: { asOf: new Date('2026-11-15'), contractNumber: 'HĐ-01', amount: '650' } });

    expect((await http().get('/finance/debt-statements/contractors').set('Cookie', clerk).expect(200)).body).toEqual(['Công ty B', 'Công ty CP Xây dựng A']);
    await http().post('/finance/debt-statements').set('Cookie', staff).send({ contractor: 'Công ty CP Xây dựng A', asOf: '2026-11-30' }).expect(403);
    await http().post('/finance/debt-statements').set('Cookie', clerk).send({ contractor: 'Công ty Không Có', asOf: '2026-11-30' }).expect(400);
    const issued = (await http().post('/finance/debt-statements').set('Cookie', clerk).send({ contractor: 'cong ty cp xay dung a', asOf: '2026-11-30' }).expect(201)).body;
    // Only the claim inside the date counts; the figures are those of the book and of MISA's latest import before it.
    expect(issued).toMatchObject({ contractor: 'Công ty CP Xây dựng A', status: 'PENDING', owed: '700', misa: '650' });
    expect(issued.lines).toEqual([expect.objectContaining({ number: 'HĐ-01', value: '1100', accepted: '500', paid: '400', retention: '25', owed: '700', misa: '650' })]);
    expect(await ctx.prisma.notification.count({ where: { title: { contains: 'Biên bản đối chiếu' } } })).toBe(1);

    // Each contractor sees only its own; another company's id answers as missing.
    expect((await http().get('/partner/debt-statements').set('Cookie', other).expect(200)).body).toEqual([]);
    await http().post(`/partner/debt-statements/${issued.id}/answer`).set('Cookie', other).send({ agree: true }).expect(404);
    await http().get('/partner/debt-statements').set('Cookie', staff).expect(403);
    expect((await http().get('/partner/debt-statements').set('Cookie', partner).expect(200)).body).toHaveLength(1);
    const file = await http().get(`/partner/debt-statements/${issued.id}/xlsx`).set('Cookie', partner).expect(200);
    expect(file.headers['content-type']).toContain('spreadsheetml');

    // A dispute needs the partner's note, which finance then reads; an answered statement stays.
    await http().post(`/partner/debt-statements/${issued.id}/answer`).set('Cookie', partner).send({ agree: false }).expect(400);
    await http().post(`/partner/debt-statements/${issued.id}/answer`).set('Cookie', partner).send({ agree: false, note: 'Đợt 2 đã nghiệm thu 900' }).expect(201);
    await http().post(`/partner/debt-statements/${issued.id}/answer`).set('Cookie', partner).send({ agree: true }).expect(409);
    const list = (await http().get('/finance/debt-statements').set('Cookie', clerk).expect(200)).body;
    expect(list.items[0]).toMatchObject({ status: 'DISPUTED', partnerNote: 'Đợt 2 đã nghiệm thu 900' });
    expect(list.counts).toEqual({ DISPUTED: 1 });
    expect(await ctx.prisma.notification.count({ where: { userId: clerkUser.id, title: { contains: 'có ý kiến' } } })).toBe(1);
    await http().delete(`/finance/debt-statements/${issued.id}`).set('Cookie', clerk).expect(409);

    const second = (await http().post('/finance/debt-statements').set('Cookie', clerk).send({ contractor: 'Công ty CP Xây dựng A', asOf: '2026-12-31' }).expect(201)).body;
    expect(second.lines[0]).toMatchObject({ accepted: '900', retention: '45' });
    await http().post(`/partner/debt-statements/${second.id}/answer`).set('Cookie', partner).send({ agree: true }).expect(201);
    expect((await http().get('/finance/debt-statements?status=CONFIRMED').set('Cookie', clerk).expect(200)).body.total).toBe(1);
  });
});
