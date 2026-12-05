import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('project templates (DA-02, spec 15.3)', () => {
  it('lays a template down on a new project and takes a new template from a project that has run', async () => {
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);

    const list = (await http().get('/templates').set('Cookie', pmo).expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ code: 'social-housing-high-rise', months: 36, lines: 16, lots: [] })]);
    expect((await http().get('/projects/next-code').set('Cookie', pmo).expect(200)).body.code).toBe('01');

    // The delivered template: the project gets its common lines at once, dated from T1.
    await http().post('/projects').set('Cookie', pmo).send({ code: '11', name: 'Dự án thử', t1On: '2027-01-04', templateCode: 'social-housing-high-rise' }).expect(201);
    expect(await ctx.prisma.project.findUnique({ where: { code: '11' } })).toMatchObject({ months: 36, templateCode: 'social-housing-high-rise' });
    const plan = await ctx.prisma.scheduleTask.findMany({ where: { projectCode: '11' } });
    expect(plan).toHaveLength(16);
    expect(plan.find((t) => t.name === 'Chấp thuận chủ trương đầu tư')).toMatchObject({ duration: 75 });
    // Buildings and lots added afterwards slot into that plan with their links, as if there from the start.
    await http().post('/works').set('Cookie', pmo).send({ projectCode: '11', part: '01', name: 'Nhà OXH-01', kind: 'CC' }).expect(201);
    await http().post('/projects/11/lots').set('Cookie', pmo).send({ code: 'G01', name: 'Nhà OXH-01', startMonth: 4, endMonth: 22 }).expect(201);
    const grown = await ctx.prisma.scheduleTask.findMany({ where: { projectCode: '11' } });
    expect(grown).toHaveLength(19);
    const building = grown.find((x) => x.workCode === '11.01')!;
    const start = grown.find((x) => x.name === 'Khởi công' && !x.lotCode)!;
    expect(building.links).toEqual([{ id: start.id, type: 'FS', lag: 0 }]);
    expect(grown.find((x) => x.name === 'Nghiệm thu hoàn thành đưa vào sử dụng')!.links).toEqual(expect.arrayContaining([{ id: building.id, type: 'FS', lag: 0 }]));

    // A project run with its own lots and month-based lines becomes a template.
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: '08', t1On: new Date('2027-04-01'), months: 50 } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G07', name: 'Hạ tầng', startMonth: 2, endMonth: 46 } });
    const group = await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', name: 'G07 · Hạ tầng', code: 'G07', lotCode: 'G07', track: 'CONSTRUCTION', sortOrder: 0 } });
    const tender = await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', name: 'Lựa chọn nhà thầu G07', code: 'G07-05', lotCode: 'G07', parentId: group.id, track: 'TENDER', sortOrder: 1, constraintOn: new Date('2027-04-01'), duration: 20 } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', name: 'Khởi công G07', code: 'M1', lotCode: 'G07', track: 'MANAGEMENT', milestone: true, duration: 0, sortOrder: 2, constraintOn: new Date('2027-05-01'), links: [{ id: tender.id, type: 'FS', lag: 0 }] } });
    await http().post('/templates').set('Cookie', site).send({ name: 'Theo Đại Hưng Phát', fromProject: '08' }).expect(403);
    const { code } = (await http().post('/templates').set('Cookie', pmo).send({ name: 'Theo Đại Hưng Phát', fromProject: '08' }).expect(201)).body;
    const t = (await http().get(`/templates/${code}`).set('Cookie', pmo).expect(200)).body;
    expect(t).toMatchObject({ months: 50, source: 'Kế hoạch dự án 08 Đại Hưng Phát', lots: [expect.objectContaining({ code: 'G07', startMonth: 2, endMonth: 46 })] });
    expect(t.lines.find((l: { key: string }) => l.key === 'M1')).toMatchObject({ milestone: true, startMonth: 2, after: ['G07-05'], lot: 'G07' });
    expect(t.lines.find((l: { key: string }) => l.key === 'G07-05')).toMatchObject({ parent: 'G07', startMonth: 1, days: 20 });

    // Its lots, lines, months and links come back on the next project, moved to that project's T1.
    await http().post('/projects').set('Cookie', pmo).send({ code: '12', name: 'Dự án sau', t1On: '2028-01-01', templateCode: code }).expect(201);
    expect(await ctx.prisma.lot.count({ where: { projectCode: '12' } })).toBe(1);
    const next = await ctx.prisma.scheduleTask.findMany({ where: { projectCode: '12' } });
    const m1 = next.find((x) => x.code === 'M1')!;
    expect(m1.constraintOn?.toISOString().slice(0, 10)).toBe('2028-02-01');
    expect(m1.links).toEqual([{ id: next.find((x) => x.code === 'G07-05')!.id, type: 'FS', lag: 0 }]);
    expect(next.find((x) => x.code === 'G07-05')!.parentId).toBe(next.find((x) => x.code === 'G07')!.id);

    // Edits are checked; a template in use is retired, not deleted.
    const lines = t.lines.map((l: { key: string }) => (l.key === 'M1' ? { ...l, after: ['KHONG-CO'] } : l));
    await http().patch(`/templates/${code}`).set('Cookie', pmo).send({ lines }).expect(400);
    await http().patch(`/templates/${code}`).set('Cookie', pmo).send({ name: 'Theo ĐHP', months: 48 }).expect(200);
    await http().delete(`/templates/${code}`).set('Cookie', pmo).expect(409);
    const copy = (await http().post('/templates').set('Cookie', pmo).send({ name: 'Bản sao', copyOf: code }).expect(201)).body.code;
    await http().delete(`/templates/${copy}`).set('Cookie', pmo).expect(200);
    await http().delete('/templates/social-housing-high-rise').set('Cookie', pmo).expect(409);
  });
});
