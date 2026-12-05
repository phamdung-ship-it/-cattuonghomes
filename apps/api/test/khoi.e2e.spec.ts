import { useApp } from './harness';

const { http, signInAs, ctx } = useApp();

describe('Khối level (spec 15)', () => {
  it('puts every project on one line with what blocks it, and lists the shared libraries', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    const d = new Date();
    const t1On = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án thử', t1On, templateCode: 'social-housing-high-rise' }).expect(201);
    await http().post('/projects/11/lots').set('Cookie', cookie).send({ code: 'G01', name: 'Nhà OXH-01', startMonth: 1, endMonth: 20 }).expect(201);
    await http().post('/projects/11/lots').set('Cookie', cookie).send({ code: 'G02', name: 'Nhà OXH-02', startMonth: 30, endMonth: 40 }).expect(201);

    const o = (await http().get('/khoi/overview').set('Cookie', cookie).expect(200)).body;
    expect(o.templates).toEqual({ active: 1, total: 1 });
    const p = o.projects.find((x: { code: string }) => x.code === '11');
    expect(p).toMatchObject({ name: 'Dự án thử', template: 'Nhà ở xã hội cao tầng kèm hạ tầng', stage: 'PREPARING', overdue: 0 });
    // G01 starts next month without a contract: blocked. G02 starts in two and a half years: not yet.
    expect(p.blocked.map((b: { lot: string }) => b.lot)).toEqual(['G01']);
    expect(p.blocked[0].missing).toContain('Hợp đồng thi công có hiệu lực');
    expect(p.next).toMatchObject({ on: expect.any(String) });
    expect(p.gaps).toEqual(expect.arrayContaining([expect.stringMatching(/^MD-03 /)]));

    const lib = (await http().get('/khoi/library').set('Cookie', cookie).expect(200)).body;
    expect(lib.find((l: { key: string }) => l.key === 'templates')).toMatchObject({ href: '/khuon-du-an', projects: ['11'] });
    expect(lib.find((l: { key: string }) => l.key === 'entities').href).toBeNull();
  });

  it('adds investor-level contract values per project and keeps handed-down ones apart', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án thử' }).expect(201);
    await ctx.prisma.contract.create({ data: { projectCode: '11', number: 'HĐ-01', name: 'Tư vấn', contractor: 'Công ty A', value: '1000', appendixValue: '200', status: 'ACTIVE' } });
    await ctx.prisma.contract.create({ data: { projectCode: '11', number: 'HĐ-02', name: 'Nháp', contractor: 'Công ty B', value: '999', status: 'DRAFT' } });
    const top = await ctx.prisma.groupContract.create({ data: { projectCode: '11', number: 'GC-01', name: 'Tổng thầu', tier: 'A_B', value: '5000' } });
    await ctx.prisma.groupContract.create({ data: { projectCode: '11', number: 'GC-02', name: 'Thầu phụ', tier: 'B_B1', parentId: top.id, value: '3000' } });

    const b = (await http().get('/khoi/board?project=11').set('Cookie', cookie).expect(200)).body;
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0]).toMatchObject({ code: '11', value: '6200', handedDown: '3000', contracts: 2, registerOnly: 1, red: 0 });
    expect(b.total).toMatchObject({ projects: 1, value: '6200' });
    // The register names the investor as party A: it is the whole book, and the same contracts entered for payment add nothing.
    await ctx.prisma.project.update({ where: { code: '11' }, data: { investorName: 'Công ty CP Cát Tường' } });
    await ctx.prisma.groupContract.create({ data: { projectCode: '11', number: 'GC-03', name: 'Tư vấn', tier: 'B1_B2', partyA: 'CÔNG TY CỔ PHẦN CÁT TƯỜNG', value: '700' } });
    const named = (await http().get('/khoi/board?project=11').set('Cookie', cookie).expect(200)).body.rows[0];
    expect(named).toMatchObject({ value: '700', handedDown: '3000', contracts: 1, registerOnly: 1 });
    await http().get('/khoi/board?asOf=28-11-2026').set('Cookie', cookie).expect(400);
    const { cookie: site } = await signInAs('site', ['HOME-PMO-05']);
    const hidden = (await http().get('/khoi/board?project=11').set('Cookie', site).expect(200)).body;
    expect(hidden.rows[0].value === null || hidden.money).toBe(true);
  });

  it('keeps a project switched off in the catalogue on the board while it holds contracts', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án đang chạy' }).expect(201);
    await http().post('/projects').set('Cookie', cookie).send({ code: '12', name: 'Dự án tắt, có sổ' }).expect(201);
    await http().post('/projects').set('Cookie', cookie).send({ code: '13', name: 'Dự án tắt, trống' }).expect(201);
    await ctx.prisma.project.updateMany({ where: { code: { in: ['12', '13'] } }, data: { active: false } });
    await ctx.prisma.groupContract.create({ data: { projectCode: '12', number: 'GC-01', name: 'Tổng thầu', tier: 'A_B', value: '7000' } });
    const b = (await http().get('/khoi/board').set('Cookie', cookie).expect(200)).body;
    expect(b.rows.map((r: { code: string }) => r.code)).toEqual(['11', '12']);
    expect(b.rows[1]).toMatchObject({ value: '7000', registerOnly: 1 });
  });
});
