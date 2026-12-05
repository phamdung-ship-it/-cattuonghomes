import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('sales: receipts and debt screens matched to the Khối app (group C)', () => {
  const today = vnDay(new Date());

  async function seed() {
    const { cookie, user } = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567', search: 'kh-0001 nguyen van an' } });
    const contract = await ctx.prisma.saleContract.create({
      data: {
        code: 'HD-1', contractNo: 'HD-1/HĐMB', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: user.id, createdById: user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date(today),
        installments: { create: [{ no: 1, title: 'Đợt 1', amount: 400_000_000, dueOn: new Date(addDays(today, -5)) }, { no: 2, title: 'Đợt 2', amount: 600_000_000, dueOn: new Date(addDays(today, 30)) }] },
      },
    });
    return { cookie, contract };
  }

  const paid = async (contractId: string) => (await ctx.prisma.saleInstallment.findMany({ where: { contractId }, orderBy: { no: 'asc' } })).map((i) => Number(i.paidAmount));
  const pay = (cookie: string, contractId: string, amount: number) => http().post('/sale/receipts').set('Cookie', cookie).send({ contractId, amount, paidOn: today, method: 'BANK', kind: 'INSTALLMENT' });

  it('counts one receipt source: switching parks the other source as «Không tính» and back again', async () => {
    const { cookie, contract } = await seed();
    await pay(cookie, contract.id, 300_000_000).expect(201);
    expect(await paid(contract.id)).toEqual([300_000_000, 0]);

    const sw = (mode: string) => http().post('/sale/receipts/source').set('Cookie', cookie).send({ mode });
    expect((await sw('TCKT').expect(200)).body).toMatchObject({ moved: 1, back: 0 });
    expect(await paid(contract.id)).toEqual([0, 0]);

    // typed while the Tài chính source is counted: kept, not counted
    expect((await pay(cookie, contract.id, 100_000_000).expect(201)).body.off).toBeTruthy();
    expect(await paid(contract.id)).toEqual([0, 0]);
    const list = (await http().get(`/sale/vouchers?from=${today.slice(0, 7)}-01&to=${today}`).set('Cookie', cookie).expect(200)).body;
    expect(list.rows.filter((r: { off?: boolean }) => r.off)).toHaveLength(2);
    expect(list.totals.in).toBe(0);
    const state = (await http().get('/sale/receipts/source').set('Cookie', cookie).expect(200)).body;
    expect(state).toMatchObject({ mode: 'TCKT', excel: { n: 2, s: 400_000_000 } });

    expect((await sw('EXCEL').expect(200)).body).toMatchObject({ back: 2, kept: 0 });
    expect(await paid(contract.id)).toEqual([400_000_000, 0]);
  });

  it('opens the pink-book file from the signed contract: fee 0.5 % of the taxable value, step by the furthest date', async () => {
    const { cookie, contract } = await seed();
    const created = (await http().post('/sale/titles').set('Cookie', cookie).send({ unitId: contract.unitId }).expect(201)).body;
    expect(created).toMatchObject({ khoiStep: 1, feeRate: 0.5, feeAmountShown: '5000000', totalFee: '5000000' });

    const edited = (await http().patch(`/sale/titles/${created.id}`).set('Cookie', cookie).send({ deptOn: today, backOn: today, certFee: 200_000, appraisalFee: 300_000 }).expect(200)).body;
    expect(edited).toMatchObject({ khoiStep: 5, totalFee: '5500000' });
    const filtered = (await http().get('/sale/titles?kstep=5').set('Cookie', cookie).expect(200)).body;
    expect(filtered.items.map((t: { id: string }) => t.id)).toEqual([created.id]);
    expect((await http().get('/sale/titles?kstep=2').set('Cookie', cookie).expect(200)).body.items).toHaveLength(0);
  });

  it('takes a schedule by amount: up to 2 500 đ off the total is absorbed by the last row, more is refused', async () => {
    const { cookie, contract } = await seed();
    await ctx.prisma.saleContract.update({ where: { id: contract.id }, data: { status: 'DRAFT', signedOn: null } });
    const put = (amounts: number[]) => http().put(`/sale/contracts/${contract.id}/schedule`).set('Cookie', cookie).send({ rows: amounts.map((amount, i) => ({ title: `Đợt ${i + 1}`, percent: 0, amount, days: i * 30 })) });
    await put([400_000_000, 599_998_000]).expect(200);
    const stored = (await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id: contract.id } })).terms as { schedule: { amount: number }[] };
    expect(stored.schedule.map((r) => r.amount)).toEqual([400_000_000, 600_000_000]);
    await put([400_000_000, 599_996_000]).expect(400);
  });
});
