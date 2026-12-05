import ExcelJS from 'exceljs';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function actualsFile(rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Phát sinh chi phí');
  ws.addRow(['Tháng', 'Mã dự án', 'Nhóm chi phí', 'Phòng ban', 'Khoản mục', 'Số tiền', 'Mã chi phí']);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('cost of sales and actual IRR (FI-06)', () => {
  it('gathers cost by work from MISA, unsent payments and loan interest, spreads it by saleable area and works out the IRR', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { user: clerkUser, cookie: clerk } = await signInAs('ktt2', ['HOME-FIN-02']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.work.createMany({ data: [
      { code: '08.CT1', projectCode: '08', name: 'Tháp A' },
      { code: '08.CT2', projectCode: '08', name: 'Tháp B' },
      { code: '08.QL', projectCode: '08', name: 'Quản lý dự án' },
    ] });

    // The cost code fills project, work and cost group; a code of another project is refused.
    const file = await actualsFile([
      ['01/2027', '', '', '', '', 6000, '08.CT1.PC.XD.001'],
      ['01/2027', '', '', '', '', 2000, '08.CT2.PC.XD.001'],
      ['02/2027', '', '', '', '', 1000, '08.QL.QL.QL.001'],
      ['02/2027', '08', 'XD', '', '', 500, '12.CT1.PC.XD.001'],
    ]);
    const imported = (await http().post('/finance/misa/import/actuals').set('Cookie', clerk).attach('file', file, 'actuals.xlsx').expect(200)).body;
    expect(imported).toMatchObject({ imported: 3, errors: [{ row: 5, message: 'Mã chi phí không thuộc mã dự án của dòng' }] });

    // A paid request not yet sent to MISA counts; one already sent does not (MISA's actuals carry it).
    const spend = (code: string, exportedAt: Date | null) => ctx.prisma.spendRequest.create({ data: { code, kind: 'EXPENSE', projectCode: '08', payee: 'NCC', purpose: code, amount: '300', dueOn: new Date('2027-03-01'), status: 'PAID', paidAmount: '300', exportedAt, createdById: clerkUser.id, payments: { create: { paidOn: new Date('2027-03-05'), amount: '300', createdById: clerkUser.id } } } });
    await spend('DN-1', null);
    await spend('DN-2', new Date());
    // Interest of a term loan of this project.
    await ctx.prisma.termLoan.create({ data: { bank: 'VCB', number: 'TDH-01', credit: '1', principal: '1', projectCode: '08', installments: { create: { no: 1, dueOn: new Date('2027-03-31'), principal: '0', interest: '700', paidInterest: '700', paidOn: new Date('2027-03-31') } } } });
    await ctx.prisma.cashPlanLine.createMany({ data: [{ month: '2027-06', direction: 'IN', category: 'Thu bán hàng', projectCode: '08', amount: '12000' }, { month: '2027-06', direction: 'IN', category: 'Thu bán hàng', projectCode: '12', amount: '99' }] });

    await http().patch('/finance/cost-of-sales/works/08.CT1').set('Cookie', staff).send({ saleableArea: '1000' }).expect(403);
    await http().patch('/finance/cost-of-sales/works/08.CT1').set('Cookie', chief).send({ saleableArea: '1000', plannedRevenue: '10000' }).expect(200);
    await http().patch('/finance/cost-of-sales/works/08.CT2').set('Cookie', chief).send({ saleableArea: '3000' }).expect(200);
    await http().patch('/finance/cost-of-sales/08').set('Cookie', chief).send({ appraisalIrr: 'abc' }).expect(400);
    await http().patch('/finance/cost-of-sales/08').set('Cookie', chief).send({ appraisalIrr: '14.5' }).expect(200);

    await http().get('/finance/cost-of-sales/08').set('Cookie', staff).expect(403);
    const sheet = (await http().get('/finance/cost-of-sales/08').set('Cookie', clerk).expect(200)).body;
    // Pool: management 1000 + unsent payment 300 + interest 700 = 2000, spread 1:3 by area.
    expect(sheet.works.map((w: { code: string; direct: string; shared: string; total: string }) => [w.code, w.direct, w.shared, w.total])).toEqual([
      ['08.CT1', '6000', '500', '6500'], ['08.CT2', '2000', '1500', '3500'], ['08.QL', '1000', '0', '0'],
    ]);
    expect(sheet.works[0]).toMatchObject({ perM2: 7, revenue: '10000', margin: '3500', marginRate: 35 });
    expect(sheet.totals).toMatchObject({ cost: '10000', unallocated: '0' });
    expect(sheet.groups.find((g: { code: string }) => g.code === 'LV')).toMatchObject({ interest: '700', actual: '700' });
    expect(sheet.groups.find((g: { code: string }) => g.code === 'XD')).toMatchObject({ misa: '8000' });
    expect(sheet.project.appraisalIrr).toBe('14.5');
    // Out 8000 in Jan, 1000 in Feb, 1000 in Mar; in 12000 in Jun: a positive IRR over six months.
    expect(sheet.cash.map((c: { month: string; net: string }) => [c.month, c.net])).toEqual([['2027-01', '-8000'], ['2027-02', '-1000'], ['2027-03', '-1000'], ['2027-04', '0'], ['2027-05', '0'], ['2027-06', '12000']]);
    expect(sheet.irr).toBeGreaterThan(40);
  });
});
