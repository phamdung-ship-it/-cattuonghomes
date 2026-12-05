import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// Phụ lục H IC-01: internal control reads every QLDA register and writes none of them.
const READS = [
  '/contracts?project=08', '/contracts/summary?project=08', '/group-contracts', '/document-checks', '/payment-queue', '/tmdt?project=08',
  '/cost/control?project=08', '/procurement/plans?project=08', '/procurement/packages?project=08', '/projects/08/design-dossiers',
  '/projects/08/estimates', '/projects/08/bim-models', '/projects/08/legal-plan', '/projects/08/register', '/projects/08/milestones', '/projects/08/alerts',
];
const WRITES = [
  '/contracts', '/group-contracts', '/tmdt', '/procurement/plans', '/procurement/packages', '/projects/08/design-dossiers', '/projects/08/estimates',
  '/projects/08/bim-models', '/projects/08/legal-plan/steps', '/projects/08/register', '/projects/08/milestones',
];

describe('internal control reads QLDA, never writes', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  });

  it('opens every QLDA register and is refused every write', async () => {
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    for (const path of READS) expect([path, (await http().get(path).set('Cookie', ic)).status]).toEqual([path, 200]);
    for (const path of WRITES) expect([path, (await http().post(path).set('Cookie', ic).send({})).status]).toEqual([path, 403]);
  });

  it('reads an unassigned alert but cannot acknowledge it', async () => {
    await ctx.prisma.alertRule.upsert({ where: { code: 'BR-TEST' }, update: {}, create: { code: 'BR-TEST', name: 'Quy tắc thử', module: 'T1', level: 'RED' } });
    const alert = await ctx.prisma.alert.create({ data: { code: 'CB-TEST-1', ruleCode: 'BR-TEST', level: 'RED', projectCode: '08', dedupeKey: 'test', content: 'Mốc trễ' } });
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const detail = await http().get(`/alerts/${alert.id}`).set('Cookie', ic);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ next: [], canHandle: false });
    expect((await http().post(`/alerts/${alert.id}/act`).set('Cookie', ic).send({ status: 'ACKNOWLEDGED' })).status).toBe(403);
  });
});
