import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

// dac-ta KD fix 12 (BR-KD-93/95/96, AC-KD-25/26): the Khối's five handover steps and their money conditions.
describe('sales: Khối handover conditions and steps', () => {
  async function seed() {
    const care = await signInAs('cskh', ['HOME-SAL-04']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567' } });
    const contract = async (code: string) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'K', code: `CTS-K-${code}`, kind: 'Căn hộ', status: 'CONTRACTED' } });
      return ctx.prisma.saleContract.create({
        data: {
          code: `HDMB-${code}`, projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: care.user.id, createdById: care.user.id, status: 'SIGNED', signedOn: new Date(today), price: 1_000_000_000, total: 1_000_000_000,
          installments: { create: [
            { no: 1, title: 'Ký hợp đồng', amount: 699_500_000, paidAmount: 699_500_000, dueOn: new Date(today) },
            { no: 2, title: 'Trước bàn giao', amount: 280_500_000, dueOn: new Date(addDays(today, 30)) },
            { no: 3, title: 'Phí bảo trì 2%', amount: 20_000_000, dueOn: new Date(addDays(today, 30)) },
          ] },
        },
        include: { installments: { orderBy: { no: 'asc' } } },
      });
    };
    return { care, a: await contract('103'), b: await contract('104') };
  }
  const mark = (cookie: string, contractIds: string[], step: string) => http().post('/sale/handovers/mark').set('Cookie', cookie).send({ contractIds, step }).expect(201).then((r) => r.body);
  const flow = async (cookie: string, id: string) => ((await http().get('/sale/handover-flow?project=08').set('Cookie', cookie).expect(200)).body as { contractId: string; step: string; eligible: boolean; recon: { need: string } }[]).find((r) => r.contractId === id)!;

  it('waits for 70 % paid, numbers the minutes, books the day and refuses «ready» until the debt check passes', async () => {
    const { care, a, b } = await seed();
    const pay = (no: number, paid: number) => ctx.prisma.saleInstallment.update({ where: { contractId_no: { contractId: a.id, no } }, data: { paidAmount: paid } });
    // AC-KD-25: 69.95 % paid is not 70 %.
    const stage = async (s: string) => ((await http().get(`/sale/handovers?stage=${s}`).set('Cookie', care.cookie).expect(200)).body.items as { contractId: string }[]).map((r) => r.contractId);
    expect(await stage('TERMS')).toContain(a.id);
    expect((await flow(care.cookie, a.id)).eligible).toBe(false);
    await pay(2, 500_000);
    expect(await stage('DATE')).toContain(a.id);

    expect((await flow(care.cookie, a.id)).step).toBe('K1');
    await mark(care.cookie, [a.id], 'PRINTED');
    expect((await ctx.prisma.saleHandover.findUniqueOrThrow({ where: { contractId: a.id } })).recordNo).toBe('K-103/BBBG/08');
    expect((await flow(care.cookie, a.id)).step).toBe('K2');
    await mark(care.cookie, [a.id], 'NOTIFIED');
    expect((await flow(care.cookie, a.id)).step).toBe('K3');

    // B4: two units from tomorrow, 08:30 then 45 minutes later; one a day moves the second to the next day.
    const from = addDays(today, 1);
    const planned = (await http().post('/sale/handovers/schedule').set('Cookie', care.cookie).send({ contractIds: [a.id, b.id], from }).expect(201)).body.planned;
    expect(planned.map((p: { plannedOn: string; plannedTime: string }) => [p.plannedOn, p.plannedTime])).toEqual([[from, '08:30'], [from, '09:15']]);
    const daily = (await http().post('/sale/handovers/schedule').set('Cookie', care.cookie).send({ contractIds: [a.id, b.id], from, perDay: 1 }).expect(201)).body.planned;
    expect(daily.map((p: { plannedOn: string; plannedTime: string }) => [p.plannedOn, p.plannedTime])).toEqual([[from, '08:30'], [addDays(from, 1), '08:30']]);
    expect((await flow(care.cookie, a.id)).step).toBe('K4');

    // AC-KD-26: 95 % of the house money (980 tr → 931 tr) and the full maintenance fee before «ready».
    const refused = await mark(care.cookie, [a.id], 'READY');
    expect(refused.list[0]).toMatchObject({ ok: false, why: 'chưa đủ điều kiện đối chiếu (còn thiếu 251.000.000 đ)' });
    await pay(2, 231_499_999);
    expect((await flow(care.cookie, a.id)).recon.need).toBe('20000001');
    await pay(2, 231_500_000);
    expect((await flow(care.cookie, a.id)).recon.need).toBe('20000000');
    await pay(3, 20_000_000);
    expect((await mark(care.cookie, [a.id], 'READY')).list[0]).toMatchObject({ ok: true });
    expect((await flow(care.cookie, a.id)).step).toBe('K5');
    await http().put(`/sale/handovers/${a.id}`).set('Cookie', care.cookie).send({ plannedOn: from, handedOn: today, keys: 2, titleSteps: [] }).expect(200);
    expect((await flow(care.cookie, a.id)).step).toBe('DONE');
  });
});
