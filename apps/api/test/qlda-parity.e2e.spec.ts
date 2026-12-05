import { auditSettled } from '../src/audit/audit.interceptor';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// Fake households only: never real people from the Khối's data.
describe('QLDA parity: household register, personal-data log, my task box', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Dự án thử', search: 'du an thu' } });
  });

  it('shows household names only to the GPMB owner and leadership, and logs those reads', async () => {
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: control } = await signInAs('ks', ['HOME-IC-01']);
    await http().post('/projects/08/households').set('Cookie', qs).send({ householdNo: 1, name: 'Nguyễn Văn Thử' }).expect(403);
    await http().post('/projects/08/households').set('Cookie', legal).send({ householdNo: 1 }).expect(400);
    await http().post('/projects/08/households').set('Cookie', legal).send({ householdNo: 1, name: 'Nguyễn Văn Thử', planAmount: '100000000', paidAmount: '40000000', areaM2: '120.5', papers: 'Thiếu' }).expect(201);
    await http().post('/projects/08/households').set('Cookie', legal).send({ householdNo: 1, name: 'Trùng số' }).expect(409);

    const mine = (await http().get('/projects/08/households').set('Cookie', legal).expect(200)).body;
    expect(mine).toMatchObject({ named: true, canEdit: true, cards: { households: 1, plan: 100000000, paid: 40000000, unpaid: 1, missingPapers: 1 } });
    expect(mine.items[0]).toMatchObject({ name: 'Nguyễn Văn Thử', state: 'Chi một phần' });
    const counted = (await http().get('/projects/08/households').set('Cookie', qs).expect(200)).body;
    expect(counted).toMatchObject({ named: false, canEdit: false });
    expect(counted.items[0].name).toBeNull();

    await auditSettled();
    const log = (await http().get('/pii-access').set('Cookie', control).expect(200)).body;
    expect(log.items.filter((r: { entity: string }) => r.entity === 'households')).toHaveLength(1);
    await http().get('/pii-access').set('Cookie', qs).expect(403);
  });

  it('gathers what waits on me and what I sent into one box', async () => {
    const { cookie } = await signInAs('tp', ['HOME-PMO-01']);
    const box = (await http().get('/my-box?tab=da-gui').set('Cookie', cookie).expect(200)).body;
    expect(box.tab).toBe('da-gui');
    expect(Object.keys(box.counts)).toEqual(['giao-toi', 'cho-kiem-tra', 'cho-duyet', 'tra-lai', 'canh-bao', 'de-xuat-ai', 'da-gui']);
    expect(box.items).toEqual([]);
    const front = (await http().get('/projects/08/front').set('Cookie', cookie).expect(200)).body;
    expect(front.info).toMatchObject({ code: '08', name: 'Dự án thử', works: 0, lots: 0 });
  });
});
