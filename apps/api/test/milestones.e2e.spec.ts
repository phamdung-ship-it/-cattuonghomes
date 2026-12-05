import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function setup() {
  await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', shortName: 'DHP', search: 'dai hung phat' } });
  for (const [code, phase, critical, prerequisites] of [['MOC-01', 'GD1', true, []], ['MOC-02', 'GD1', true, ['MOC-01']]] as const) {
    const data = { name: `Mốc ${code}`, phase, critical, criticalOrder: critical ? Number(code.slice(-1)) : null, prerequisites: [...prerequisites], gates: ['G2 – Quyết định đầu tư'], sortOrder: Number(code.slice(-2)) };
    await ctx.prisma.milestoneDef.upsert({ where: { code }, create: { code, ...data }, update: data });
  }
  for (const code of ['BR-121', 'BR-113']) await ctx.prisma.alertRule.upsert({ where: { code }, create: { code, name: code, module: 'T1', level: 'YELLOW', schedule: 'CA_HAI' }, update: { enabled: true } });
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));

describe('milestones, update batches and alerts (SCR-T1, SCR-CM-06)', () => {
  it('applies the library, colours milestones, applies a checked batch and raises then closes alerts', async () => {
    await setup();
    const { cookie: head, user: headUser } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: sale } = await signInAs('kinhdoanh', ['HOME-SAL-02']);

    await http().post('/projects/08/milestones/apply-library').set('Cookie', sale).expect(403);
    expect((await http().post('/projects/08/milestones/apply-library').set('Cookie', head).expect(201)).body.added).toBe(2);
    let list = (await http().get('/projects/08/milestones').set('Cookie', sale).expect(200)).body;
    const [m1, m2] = list.milestones as { id: string; code: string; color: string }[];
    expect(list.milestones.map((m: { code: string }) => m.code)).toEqual(['DHP-MOC-01', 'DHP-MOC-02']);

    await http().patch(`/projects/08/milestones/${m1!.id}`).set('Cookie', head).send({ applicable: false, notApplicableReason: 'không áp dụng cho dự án này' }).expect(400);
    await http().patch(`/projects/08/milestones/${m1!.id}`).set('Cookie', legal).send({ plannedOn: daysAgo(40) }).expect(403);
    await http().patch(`/projects/08/milestones/${m1!.id}`).set('Cookie', head).send({ plannedOn: daysAgo(40) }).expect(200);
    list = (await http().get('/projects/08/milestones').set('Cookie', sale).expect(200)).body;
    expect(list.milestones[0]).toMatchObject({ color: 'RED' });

    const u = (await http().post('/projects/08/milestone-updates').set('Cookie', legal).send({ kind: 'ADHOC', dataOn: daysAgo(0), prefill: 'NONE' }).expect(201)).body;
    await http().put(`/projects/08/milestone-updates/${u.id}/lines`).set('Cookie', legal).send({ lines: [{ milestoneId: m2!.id, status: 'DONE', actualOn: daysAgo(1), actualStartOn: daysAgo(10) }] }).expect(200);
    await http().post(`/projects/08/milestone-updates/${u.id}/submit`).set('Cookie', legal).expect(400);
    const doc = (await http().post('/projects/08/register').set('Cookie', legal).send({ docType: 'LVB-QD', summary: 'QĐ phê duyệt QHCT 1/500', number: '9/QĐ-UBND' }).expect(201)).body.id;
    await http().put(`/projects/08/milestone-updates/${u.id}/lines`).set('Cookie', legal).send({ lines: [{ milestoneId: m2!.id, status: 'DONE', actualOn: daysAgo(1), actualStartOn: daysAgo(10), proofId: doc }] }).expect(200);
    await http().post(`/projects/08/milestone-updates/${u.id}/submit`).set('Cookie', legal).expect(201);
    await http().post(`/projects/08/milestone-updates/${u.id}/approve`).set('Cookie', head).send({}).expect(409);
    await http().post(`/projects/08/register/${doc}/submit`).set('Cookie', legal).expect(201);
    const { cookie: boss } = await signInAs('giamdoc', ['HOME-BOD-01']);
    await http().post(`/projects/08/register/${doc}/approve`).set('Cookie', boss).send({}).expect(201);
    await http().post(`/projects/08/milestone-updates/${u.id}/approve`).set('Cookie', head).send({}).expect(201);
    const detail = (await http().get(`/projects/08/milestones/${m2!.id}`).set('Cookie', sale).expect(200)).body;
    expect(detail).toMatchObject({ status: 'DONE', color: 'DONE', prerequisitesOpen: true });
    expect(detail.history[0]).toMatchObject({ update: u.code, status: 'Hoàn thành' });

    await http().post('/alert-runs').set('Cookie', legal).send({ project: '08' }).expect(403);
    const run = (await http().post('/alert-runs').set('Cookie', head).send({ project: '08' }).expect(201)).body;
    expect(run).toMatchObject({ status: 'DONE', created: 2 });
    let alerts = (await http().get('/projects/08/alerts').set('Cookie', sale).expect(200)).body;
    expect(alerts.items.map((a: { ruleCode: string; level: string }) => `${a.ruleCode}:${a.level}`).sort()).toEqual(['BR-113:YELLOW', 'BR-121:RED']);
    expect(alerts.chips).toMatchObject({ RED: 1, YELLOW: 1 });
    expect((await ctx.prisma.notification.count({ where: { userId: headUser.id } }))).toBe(1);

    const red = alerts.items.find((a: { level: string }) => a.level === 'RED');
    await http().post(`/alerts/${red.id}/act`).set('Cookie', head).send({ status: 'IGNORED', note: 'ngắn' }).expect(400);
    await http().post(`/alerts/${red.id}/act`).set('Cookie', head).send({ status: 'ACKNOWLEDGED' }).expect(201);
    expect((await http().post('/alert-runs').set('Cookie', head).send({ project: '08' }).expect(201)).body).toMatchObject({ created: 0, kept: 2 });

    await http().patch(`/projects/08/milestones/${m1!.id}`).set('Cookie', head).send({ plannedOn: null }).expect(200);
    expect((await http().post('/alert-runs').set('Cookie', head).send({ project: '08' }).expect(201)).body).toMatchObject({ closed: 1 });
    alerts = (await http().get('/projects/08/alerts?state=closed').set('Cookie', sale).expect(200)).body;
    expect(alerts.items[0]).toMatchObject({ ruleCode: 'BR-121', status: 'AUTO_CLOSED' });

    const progress = (await http().get('/projects/08/progress').set('Cookie', sale).expect(200)).body;
    expect(progress.critical).toMatchObject({ done: 1, total: 2 });
    expect(progress.gates[0]).toMatchObject({ gate: 'G2', met: 1, total: 2 });
  });

  it('versions the work breakdown from the template and lets only someone else approve it', async () => {
    await setup();
    await ctx.prisma.wbsTemplateNode.deleteMany({ where: { template: 'MAU-WBS-NOXH' } });
    await ctx.prisma.wbsTemplateNode.createMany({ data: [{ template: 'MAU-WBS-NOXH', code: '1', name: 'Quản trị dự án', level: 1, sortOrder: 1 }, { template: 'MAU-WBS-NOXH', code: '1.1', name: 'Khởi động', level: 2, parentCode: '1', sortOrder: 2 }] });
    const { cookie: plan } = await signInAs('kehoach', ['HOME-PMO-04']);
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const w = (await http().post('/projects/08/wbs').set('Cookie', plan).send({}).expect(201)).body;
    await http().post('/projects/08/wbs').set('Cookie', plan).send({}).expect(409);
    let wbs = (await http().get('/projects/08/wbs').set('Cookie', plan).expect(200)).body;
    expect(wbs.nodes.map((n: { code: string }) => n.code)).toEqual(['DHP.1', 'DHP.1.1']);
    await http().post(`/projects/08/wbs/${w.id}/nodes`).set('Cookie', plan).send({ code: 'DHP.1.2', name: 'Kế hoạch, baseline' }).expect(201);
    await http().post(`/projects/08/wbs/${w.id}/submit`).set('Cookie', plan).expect(201);
    await http().post(`/projects/08/wbs/${w.id}/approve`).set('Cookie', head).expect(201);
    wbs = (await http().get('/projects/08/wbs').set('Cookie', plan).expect(200)).body;
    expect(wbs.current).toMatchObject({ version: 1, status: 'APPROVED' });
    await http().post('/projects/08/wbs').set('Cookie', plan).send({}).expect(400);
  });

  it('edits a parameter only with the right and only to a value of its type', async () => {
    await ctx.prisma.parameter.upsert({ where: { code: 'TS-T1-MOC-DO-NGAY' }, create: { code: 'TS-T1-MOC-DO-NGAY', name: 'Ngưỡng đỏ', module: 'T1', valueType: 'SO_NGUYEN', value: '30' }, update: { value: '30' } });
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    await http().patch('/parameters/TS-T1-MOC-DO-NGAY').set('Cookie', legal).send({ value: '20' }).expect(403);
    await http().patch('/parameters/TS-T1-MOC-DO-NGAY').set('Cookie', head).send({ value: 'hai mươi' }).expect(400);
    await http().patch('/parameters/TS-T1-MOC-DO-NGAY').set('Cookie', head).send({ value: '20' }).expect(200);
    expect((await http().get('/parameters?q=MOC-DO').set('Cookie', legal).expect(200)).body.items[0]).toMatchObject({ value: '20' });
    await ctx.prisma.parameter.update({ where: { code: 'TS-T1-MOC-DO-NGAY' }, data: { value: '30' } });
  });
});
