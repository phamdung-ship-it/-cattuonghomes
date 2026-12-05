import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const ID = '00000000-0000-4000-8000-000000000000';
type Call = [method: 'post' | 'patch' | 'put' | 'delete', path: string];

// One feature or more per subsystem that has «Xem»: what the view right opens, and writes it must still refuse.
const CASES: { view: string; reads: string[]; writes: Call[] }[] = [
  { view: 'system.accounts.view', reads: ['/accounts'], writes: [['post', '/accounts'], ['patch', `/accounts/${ID}`], ['delete', `/accounts/${ID}`]] },
  { view: 'system.positions.view', reads: ['/access-matrix', '/access-review'], writes: [['post', '/positions'], ['patch', '/positions/HOME-PMO-07'], ['delete', '/positions/HOME-PMO-07']] },
  { view: 'system.delegations.view', reads: ['/delegations'], writes: [['post', '/delegations'], ['patch', `/delegations/${ID}`], ['delete', `/delegations/${ID}`]] },
  { view: 'system.entities.view', reads: ['/legal-entities/overview'], writes: [['post', '/legal-entities'], ['patch', '/legal-entities/X'], ['delete', '/legal-entities/X']] },
  { view: 'pm.legal.view', reads: ['/infra-handovers'], writes: [['post', '/infra-handovers'], ['patch', `/infra-handovers/${ID}`], ['delete', `/infra-handovers/${ID}`]] },
  { view: 'pm.intake.view', reads: ['/ai-queue'], writes: [] },
  { view: 'ops.meetings.view', reads: ['/ops/exec-reports'], writes: [['patch', '/ops/exec-reports/2026-11-30']] },
  { view: 'ops.staff.view', reads: ['/training/plans/2026'], writes: [['post', '/training/plans/2026/items']] },
  { view: 'ops.letters.view', reads: ['/office/sign-intake'], writes: [['post', '/office/sign-intake']] },
  { view: 'ops.competency.view', reads: ['/competency/rounds/2026'], writes: [['post', '/competency/rounds']] },
  { view: 'ops.purchase.view', reads: ['/purchases/suppliers'], writes: [] },
  { view: 'ops.bsc.view', reads: ['/ops/succession'], writes: [['put', '/ops/succession'], ['delete', `/ops/succession/${ID}`]] },
];

async function seatWith(name: string, permissions: string[]) {
  await ctx.prisma.position.update({ where: { code: 'HOME-PMO-07' }, data: { permissions: { set: permissions } } });
  return (await signInAs(name, ['HOME-PMO-07'])).cookie;
}

describe('«Xem» rights', () => {
  it.each(CASES)('$view reads its feature and nothing more', async ({ view, reads, writes }) => {
    await ctx.prisma.competencyRound.create({ data: { year: 2026, selfDue: new Date('2026-12-15'), managerDue: new Date('2026-12-31'), openedById: ID } });
    const none = await seatWith('khong-quyen', []);
    for (const path of reads) await http().get(path).set('Cookie', none).expect(403);

    const viewer = await seatWith('chi-xem', [view]);
    for (const path of reads) await http().get(path).set('Cookie', viewer).expect(200);
    for (const [method, path] of writes) await http()[method](path).set('Cookie', viewer).send({}).expect(403);
  });

  it('lets a seat with the write right read without ticking «Xem»', async () => {
    const writer = await seatWith('nguoi-lap', ['pm.legal', 'ops.letters', 'system.positions']);
    for (const path of ['/infra-handovers', '/office/sign-intake', '/access-matrix']) await http().get(path).set('Cookie', writer).expect(200);
    const me = await http().get('/me').set('Cookie', writer).expect(200);
    expect(me.body.perms).toEqual(expect.arrayContaining(['pm.legal.view', 'ops.letters.view', 'system.positions.view']));
  });

  it('lists the «Xem» rights in the matrix with the right each write implies', async () => {
    const admin = await seatWith('quan-tri', ['system.positions']);
    const { body } = await http().get('/access-matrix').set('Cookie', admin).expect(200);
    const item = (key: string) => body.items.find((i: { key: string }) => i.key === key);
    for (const key of CASES.map((c) => c.view)) expect(item(key)).toMatchObject({ action: 'Xem' });
    expect(item('pm.design')).toMatchObject({ implies: 'pm.design.view' });
    expect(item('pm.estimate.approve')).toMatchObject({ implies: 'pm.estimate.view' });
    expect(item('pm.site.contractor')).toMatchObject({ implies: null });
  });
});
