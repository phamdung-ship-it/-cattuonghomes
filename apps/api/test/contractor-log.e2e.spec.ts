import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('contractors log their own site work (NK-01)', () => {
  it('lets a contractor account log only its lots and locks what it submitted', async () => {
    const { cookie: admin } = await signInAs('admin', [], { systemAdmin: true });
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-05']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    for (const code of ['G01', 'G02']) await ctx.prisma.lot.create({ data: { projectCode: '12', code, name: `Gói ${code}`, startMonth: 1, endMonth: 12 } });
    await ctx.prisma.contract.create({ data: { projectCode: '12', lotCode: 'G01', number: 'HĐ-G01', name: 'Thi công', kind: 'CONSTRUCTION', contractor: 'Công ty CP Xây dựng A', value: '1', status: 'ACTIVE' } });

    // An account with no seat but a contractor's name is a contractor account.
    await http().post('/accounts').set('Cookie', admin).send({ username: 'nta', fullName: 'Chỉ huy trưởng A', password: 'Cat@Tuong2026!', contractor: 'công ty cp xây dựng a' }).expect(201);
    await ctx.prisma.user.update({ where: { username: 'nta' }, data: { mustChangePassword: false } });
    const login = await http().post('/auth/login').send({ username: 'nta', password: 'Cat@Tuong2026!' }).expect(200);
    const cookie = login.headers['set-cookie'] as unknown as string[];

    await http().post('/site-logs').set('Cookie', cookie).send({ projectCode: '12', lotCode: 'G02', activity: 'Đào đất', labour: 5 }).expect(403);
    const log = (await http().post('/site-logs').set('Cookie', cookie).send({ projectCode: '12', lotCode: 'G01', activity: 'Đổ bê tông móng', quantity: '12', unit: 'm3', labour: 8 }).expect(201)).body;
    await http().delete(`/site-logs/${log.id}`).set('Cookie', cookie).expect(403);
    await http().post(`/site-logs/${log.id}/confirm`).set('Cookie', site).send({}).expect(201);

    // Photos go on the lines the contractor wrote, never on someone else's.
    await http().post('/files').set('Cookie', cookie).field('ownerType', 'sitelog').field('ownerId', log.id).attach('file', Buffer.from('jpg'), 'mong.jpg').expect(201);
    const other = (await http().post('/site-logs').set('Cookie', site).send({ projectCode: '12', lotCode: 'G02', activity: 'Đắp cát' }).expect(201)).body;
    await http().post('/files').set('Cookie', cookie).field('ownerType', 'sitelog').field('ownerId', other.id).attach('file', Buffer.from('jpg'), 'cat.jpg').expect(403);

    // NK-03: written with no signal two hours ago, sent now: the original time is kept; a time in the future is not.
    const written = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const late = (await http().post('/site-logs').set('Cookie', cookie).send({ projectCode: '12', lotCode: 'G01', activity: 'Tháo cốp pha', recordedAt: written }).expect(201)).body;
    expect(new Date(late.createdAt).toISOString()).toBe(written);
    const future = (await http().post('/site-logs').set('Cookie', cookie).send({ projectCode: '12', lotCode: 'G01', activity: 'Vệ sinh', recordedAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(201)).body;
    expect(Date.parse(future.createdAt)).toBeLessThanOrEqual(Date.now());

    // It reads only its own lots: the other contractor's G02 line stays out of the day, the history and the pickers.
    const dayView = (await http().get('/site-logs?project=12').set('Cookie', cookie).expect(200)).body;
    expect(dayView.logs.every((l: { lotCode: string }) => l.lotCode === 'G01')).toBe(true);
    expect(dayView.lots.map((l: { code: string }) => l.code)).toEqual(['G01']);
    const history = (await http().get('/site-logs/days?project=12').set('Cookie', cookie).expect(200)).body;
    expect(history.some((d: { work: string }) => d.work.includes('G02'))).toBe(false);
    expect((await http().get('/site-logs/activities?project=12&lot=G02').set('Cookie', cookie).expect(200)).body).toEqual([]);
    const staffView = (await http().get('/site-logs?project=12').set('Cookie', site).expect(200)).body;
    expect(staffView.logs.some((l: { lotCode: string }) => l.lotCode === 'G02')).toBe(true);
  });
});
