import { cookies, PASSWORD, useApp } from './harness';

const { ctx, http, createUser, signInAs } = useApp();

describe('seats per project and lot (DA-05)', () => {
  beforeEach(async () => {
    for (const code of ['08', '09']) await ctx.prisma.project.create({ data: { code, name: `Dự án ${code}`, search: code, t1On: new Date('2026-12-01') } });
    await ctx.prisma.lot.createMany({ data: [
      { projectCode: '08', code: 'G07', name: 'Hạ tầng', startMonth: 2, endMonth: 46 },
      { projectCode: '08', code: 'G01', name: 'OXH-01', startMonth: 3, endMonth: 32 },
    ] });
    const line = (projectCode: string, code: string, lotCode: string | null) => ctx.prisma.scheduleTask.create({
      data: { projectCode, code, lotCode, name: `Việc ${code}`, track: 'CONSTRUCTION', ownerPosition: 'HOME-PMO-05', duration: 5, startsOn: new Date('2026-11-02'), endsOn: new Date('2026-11-06') },
    });
    await line('08', 'G07-08', 'G07');
    await line('08', 'G01-08', 'G01');
    await line('08', 'DA-30', null);
    await line('09', 'X-01', null);
  });

  it('gives a site engineer the lines of the project and lot assigned, and only those', async () => {
    const { cookie: admin } = await signInAs('quantri', ['HOME-ADM-04']);
    const user = await createUser('giamsat');
    const hold = (body: object) => http().post('/positions/HOME-PMO-05/holders').set('Cookie', admin).send({ userId: user.id, startsOn: '2026-01-01', ...body });
    await hold({ projectCode: '08', lotCode: 'G99' }).expect(400);
    await hold({ projectCode: '08', lotCode: 'G07' }).expect(201);
    await hold({ projectCode: '08', lotCode: 'G07' }).expect(409);

    const login = await http().post('/auth/login').send({ username: 'giamsat', password: PASSWORD }).expect(200);
    const site = `home_at=${cookies(login).home_at}`;
    const mine = (await http().get('/tasks/mine').set('Cookie', site).expect(200)).body.lines.map((l: { code: string }) => l.code).sort();
    expect(mine).toEqual(['DA-30', 'G07-08']);

    const ids = new Map((await ctx.prisma.scheduleTask.findMany()).map((t) => [t.code, t.id]));
    await http().post(`/tasks/${ids.get('G01-08')}/state`).set('Cookie', site).send({ state: 'DOING' }).expect(403);
    await http().post(`/tasks/${ids.get('G07-08')}/state`).set('Cookie', site).send({ state: 'DOING' }).expect(200);

    // A second assignment to the other lot widens the list; the other project stays out.
    await hold({ projectCode: '08', lotCode: 'G01' }).expect(201);
    expect((await http().get('/tasks/mine').set('Cookie', site).expect(200)).body.lines.map((l: { code: string }) => l.code).sort()).toEqual(['DA-30', 'G01-08', 'G07-08']);
  });

  it('keeps someone bound to one project out of the others, and leaves a project-wide holder alone', async () => {
    const one = await createUser('gs.08');
    await ctx.prisma.positionHolder.create({ data: { userId: one.id, positionCode: 'HOME-PMO-05', startsOn: new Date('2026-01-01'), projectCode: '08' } });
    const login = await http().post('/auth/login').send({ username: 'gs.08', password: PASSWORD }).expect(200);
    const cookie = `home_at=${cookies(login).home_at}`;
    const projects = (await http().get('/projects').set('Cookie', cookie).expect(200)).body;
    expect(projects.items.map((p: { code: string }) => p.code)).toEqual(['08']);
    await http().get('/site-logs?project=08').set('Cookie', cookie).expect(200);
    await http().get('/site-logs?project=09').set('Cookie', cookie).expect(403);

    const { cookie: wide } = await signInAs('gs.all', ['HOME-PMO-05']);
    const all = (await http().get('/projects').set('Cookie', wide).expect(200)).body;
    expect(all.items.map((p: { code: string }) => p.code).sort()).toEqual(['08', '09']);
    await http().get('/site-logs?project=09').set('Cookie', wide).expect(200);
  });
});
