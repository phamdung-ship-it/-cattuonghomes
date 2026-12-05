import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

describe('contract book (MD-07, HD-04, HD-05)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.lot.createMany({ data: [
      { projectCode: '08', code: 'G01', name: 'Nhà ở xã hội khu OXH-01', startMonth: 3, endMonth: 32 },
      { projectCode: '08', code: 'G07', name: 'Hạ tầng kỹ thuật', startMonth: 2, endMonth: 46 },
    ] });
  });

  it('keeps one main contract per lot, signs it with a date and watches its bonds', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const base = { projectCode: '08', lotCode: 'G07', number: 'HĐ-G07', name: 'Thi công hạ tầng kỹ thuật', contractor: 'Công ty Hạ tầng A', value: '250000000000', advanceRate: 15, recoveryRate: 20, retentionRate: 5 };
    await http().post('/contracts').set('Cookie', qs).send({ ...base, lotCode: null }).expect(400);
    await http().post('/contracts').set('Cookie', qs).send({ ...base, lotCode: 'G99' }).expect(400);
    const c = (await http().post('/contracts').set('Cookie', qs).send({
      ...base,
      bonds: [{ kind: 'PERFORMANCE', number: 'BL-01', issuer: 'Ngân hàng B', amount: '25000000000', expiresOn: addDays(today, 20) }, { kind: 'INSURANCE', expiresOn: addDays(today, 400) }],
    }).expect(201)).body;
    expect(c).toMatchObject({ advance: '37500000000', lot: { code: 'G07', name: 'Hạ tầng kỹ thuật' }, status: 'DRAFT', watch: null });
    await http().post('/contracts').set('Cookie', qs).send({ ...base, number: 'HĐ-G07b' }).expect(409);
    await http().post('/contracts').set('Cookie', qs).send({ ...base, number: 'HĐ-G07', kind: 'CONSULTING', lotCode: null }).expect(409);

    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE' }).expect(400);
    // Rule NT-01: no contract for a lot that is still only planned.
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(409);
    await http().patch('/projects/08/lots/G07').set('Cookie', qs).send({ planDecisionRef: '12/QĐ-ĐHP' }).expect(400);
    await http().patch('/projects/08/lots/G07').set('Cookie', qs).send({ planDecisionRef: '12/QĐ-ĐHP', planDecidedOn: today }).expect(200);
    // QC-05 Điều 3: a contract this size waits for the legal opinion before it is recorded as signed.
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(409);
    await ctx.prisma.legalReview.create({ data: { code: 'RS-T-1', subject: base.name, contractId: c.id, group: 'B', dueOn: new Date(today), status: 'CLEARED', requestedById: (await ctx.prisma.user.findFirstOrThrow({ where: { username: 'qs' } })).id } });
    const signed = (await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(200)).body;
    expect(signed.watch).toMatchObject({ kind: 'PERFORMANCE', state: 'soon' });
    await http().delete(`/contracts/${c.id}`).set('Cookie', qs).expect(409);

    const sum = (await http().get('/contracts/summary?project=08').set('Cookie', qs).expect(200)).body;
    expect(sum).toMatchObject({ count: 1, active: 1, value: '250000000000', bondsSoon: 1, bondsExpired: 0, lotsWithout: ['G01'], committed: '250000000000', remaining: '250000000000', suspended: 0, issues: 0 });
    const board = (await http().get('/schedule/08/board').set('Cookie', qs).expect(200)).body;
    expect(board.lots.find((l: { code: string }) => l.code === 'G07').contractor).toBe('Công ty Hạ tầng A');
    // The construction side books one row per lot, the lot still without a contract included.
    const lots = (await http().get('/contracts/lots?project=08').set('Cookie', qs).expect(200)).body;
    expect(lots.find((l: { code: string }) => l.code === 'G07').contract).toMatchObject({ contractor: 'Công ty Hạ tầng A', bond: expect.objectContaining({ days: expect.any(Number) }) });
    expect(lots.find((l: { code: string }) => l.code === 'G01')).toMatchObject({ contract: null, stage: 'Chưa lựa chọn nhà thầu' });
    expect((await http().get(`/contracts/${c.id}`).set('Cookie', qs).expect(200)).body.number).toBe(signed.number);
    expect((await http().get('/contracts/summary?project=08&kind=CONSULTING').set('Cookie', qs).expect(200)).body.count).toBe(0);

    const renewed = (await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ bonds: [{ kind: 'PERFORMANCE', expiresOn: addDays(today, 200) }] }).expect(200)).body;
    expect(renewed).toMatchObject({ bonds: [expect.objectContaining({ state: 'ok' })], watch: null });
  });

  it('shows prices only to the seats that may see them', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const { cookie: sales } = await signInAs('banhang', ['HOME-SAL-01']);
    await http().post('/contracts').set('Cookie', site).send({ projectCode: '08', lotCode: 'G01', number: 'X', name: 'X', contractor: 'X', value: '1' }).expect(403);
    await http().post('/contracts').set('Cookie', qs).send({ projectCode: '08', kind: 'CONSULTING', number: 'TV-01', name: 'Tư vấn giám sát', contractor: 'Tư vấn C', value: '900000000' }).expect(201);
    expect((await http().get('/contracts?project=08&q=tu van').set('Cookie', site).expect(200)).body.items).toHaveLength(1);
    await http().get('/contracts?project=08').set('Cookie', sales).expect(403);
  });

  it('works out what is still owed and refuses figures that cannot be right (TT-10, TT-11, HD-09, HD-10)', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const consult = { projectCode: '08', kind: 'CONSULTING', name: 'Thẩm tra thiết kế', contractor: 'Tư vấn D', value: '564158000' };
    // Expected but not signed: no number yet, counted in the budget, never paid.
    const draft = (await http().post('/contracts').set('Cookie', qs).send({ ...consult, number: '' }).expect(201)).body;
    expect(draft).toMatchObject({ number: null, remaining: '564158000', issues: [expect.stringContaining('Chưa có số hợp đồng')] });
    await http().patch(`/contracts/${draft.id}`).set('Cookie', qs).send({ paid: '1000' }).expect(400);
    await http().patch(`/contracts/${draft.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(400);

    const c = (await http().post('/contracts').set('Cookie', qs).send({ ...consult, number: '01/2026/HĐXD-TT', status: 'ACTIVE', signedOn: today, paid: '169000000' }).expect(201)).body;
    expect(c.remaining).toBe('395158000');
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ settledValue: '600000000' }).expect(400);
    const appended = (await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ appendixValue: '50000000', settledValue: '600000000' }).expect(200)).body;
    expect(appended.remaining).toBe('431000000');
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ paid: '700000000' }).expect(400);

    // Suspended: what is owed waits for the liquidation record.
    const stopped = (await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'SUSPENDED', settledValue: null, disputed: '100000000', resolveBy: addDays(today, 30) }).expect(200)).body;
    expect(stopped).toMatchObject({ status: 'SUSPENDED', remaining: null, disputed: '100000000' });

    // A record loaded from the old book keeps its slip, and the book flags it.
    await ctx.prisma.contract.create({ data: { projectCode: '08', number: '256/2026/HĐXD-TT', name: 'Thẩm tra tổng mức', kind: 'CONSULTING', contractor: 'Trung tâm E', value: '2160000', settledValue: '21600000', paid: '21600000', status: 'CLOSED' } });
    const book = (await http().get('/contracts?project=08').set('Cookie', qs).expect(200)).body.items.find((x: { number: string }) => x.number === '256/2026/HĐXD-TT');
    expect(book.issues).toEqual([expect.stringContaining('lớn hơn giá trị hợp đồng'), expect.stringContaining('5 lần')]);
    const sum = (await http().get('/contracts/summary?project=08').set('Cookie', qs).expect(200)).body;
    expect(sum).toMatchObject({ suspended: 1, issues: 1, committed: String(564158000 + 564158000 + 50000000) });
  });
  it('counts each group and stage under the other filters for the chip rows', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const one = { projectCode: '08', contractor: 'Công ty Tư vấn A', value: '100000000' };
    await http().post('/contracts').set('Cookie', qs).send({ ...one, number: 'TV-01', name: 'Khảo sát', kind: 'CONSULTING', flags: ['SUNK_COST'] }).expect(201);
    await http().post('/contracts').set('Cookie', qs).send({ ...one, number: 'TV-02', name: 'Thiết kế', kind: 'CONSULTING', flags: ['HISTORY'] }).expect(201);
    await http().post('/contracts').set('Cookie', qs).send({ ...one, contractor: 'Chuyên gia B', number: 'K-01', name: 'Thuê chuyên gia', kind: 'OTHER' }).expect(201);
    const all = (await http().get('/contracts/facets?project=08').set('Cookie', qs).expect(200)).body;
    expect(all).toMatchObject({ groups: { CONSULTING: 2, OTHER: 1 }, stages: { NOT_SIGNED: 3 }, sunk: 1, history: 1, overpaid: 0, contractors: ['Chuyên gia B', 'Công ty Tư vấn A'] });
    expect((await http().get('/contracts?project=08&contractor=Chuy%C3%AAn%20gia%20B').set('Cookie', qs).expect(200)).body.items.map((c: { number: string }) => c.number)).toEqual(['K-01']);
    // A group filter narrows the stage counts but never the group counts themselves.
    const narrowed = (await http().get('/contracts/facets?project=08&kind=OTHER').set('Cookie', qs).expect(200)).body;
    expect(narrowed).toMatchObject({ groups: { CONSULTING: 2, OTHER: 1 }, stages: { NOT_SIGNED: 1 } });
  });
});
