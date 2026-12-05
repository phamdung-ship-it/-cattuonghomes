import ExcelJS from 'exceljs';
import type { Response } from 'superagent';
import { fiscalMonths, fiscalYearOf } from '../src/finance/rules';
import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const fy = fiscalYearOf(today);
const twelve = (v: number) => Array(12).fill(String(v));
const binary = (res: Response, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};
const workbook = async (buffer: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buffer as unknown as ArrayBuffer); return wb; };

async function people() {
  const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
  const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
  await ctx.prisma.legalEntity.createMany({ data: [{ code: 'PN1', name: 'Công ty Mẫu A', search: 'cong ty mau a' }, { code: 'PN2', name: 'Công ty Mẫu B', search: 'cong ty mau b' }] });
  return { clerk, staff };
}

describe('annual plan workbook: export, template and upload into a draft', () => {
  it('exports every tab, hands out the empty template and fills only a draft from it', async () => {
    const { clerk, staff } = await people();
    const plan = (await http().post('/finance/annual-plans').set('Cookie', clerk).send({
      entityCode: 'PN1', fiscalYear: fy, opening: '1000', cashIn: { goods: twelve(100) }, revenue: { goods: twelve(90) }, balanceSheet: { equity_owner: '1' },
    }).expect(201)).body;

    const exported = await workbook((await http().get(`/finance/annual-plans/${plan.id}/export`).set('Cookie', clerk).buffer(true).parse(binary).expect(200)).body);
    expect(exported.worksheets.map((w) => w.name)).toEqual(['Dòng thu', 'Dòng chi', 'Doanh thu', 'Chi phí', 'Ngân sách', 'KQKD', 'Cân đối kế toán']);
    const cashIn = exported.getWorksheet('Dòng thu')!;
    const col = (cashIn.getRow(1).values as string[]).indexOf('Thu bán HH, DV');
    expect(cashIn.getRow(2).getCell(1).value).toBe('T4');
    expect(cashIn.getRow(2).getCell(col).value).toBe(100);
    expect(cashIn.getRow(14).values).toEqual(expect.arrayContaining(['Tổng năm', 1200]));
    expect(exported.getWorksheet('Ngân sách')!.getCell('B1').value).toBe(1000);
    expect(exported.getWorksheet('KQKD')!.getRow(14).values).toEqual(expect.arrayContaining(['Tổng năm', 1080]));
    const bs = exported.getWorksheet('Cân đối kế toán')!;
    expect(bs.getRow(2).values).toEqual(expect.arrayContaining(['Tiền và tương đương tiền (tồn cuối kỳ)', 2200]));

    const template = await workbook((await http().get(`/finance/annual-plans/${plan.id}/import/template`).set('Cookie', clerk).buffer(true).parse(binary).expect(200)).body);
    const sheet = template.getWorksheet('Dòng thu')!;
    expect(sheet.getRow(2).getCell(col).value).toBeNull();
    sheet.getRow(3).getCell(col).value = 250;
    template.getWorksheet('Chi phí')!.getRow(2).getCell(2).value = 'mười';
    template.getWorksheet('Ngân sách')!.getCell('B1').value = 5000;
    const file = Buffer.from(await template.xlsx.writeBuffer());

    await http().post(`/finance/annual-plans/${plan.id}/import/preview`).set('Cookie', clerk).attach('file', Buffer.from('not a workbook'), 'kh.xlsx').expect(400);
    await http().post(`/finance/annual-plans/${plan.id}/import/preview`).set('Cookie', staff).attach('file', file, 'kh.xlsx').expect(403);
    const preview = (await http().post(`/finance/annual-plans/${plan.id}/import/preview`).set('Cookie', clerk).attach('file', file, 'kh.xlsx').expect(200)).body.rows;
    expect(preview.map((r: { status: string; labels: { item: string } }) => `${r.labels.item}:${r.status}`)).toEqual(['Dòng thu:ok', 'Chi phí:error', 'Ngân sách:ok']);
    const commit = (await http().post(`/finance/annual-plans/${plan.id}/import/commit`).set('Cookie', clerk).field('rows', '1,2,3').attach('file', file, 'kh.xlsx').expect(200)).body;
    expect(commit).toMatchObject({ created: 2, failed: [{ row: 2 }] });

    // Rows the file left empty keep what was typed; the file's rows replace theirs.
    const detail = (await http().get(`/finance/annual-plans/${plan.id}`).set('Cookie', clerk).expect(200)).body;
    expect(detail.cashIn.goods.slice(0, 3)).toEqual(['100', '250', '100']);
    expect(detail).toMatchObject({ opening: '5000', revenue: { goods: twelve(90) } });

    await http().patch(`/finance/annual-plans/${plan.id}`).set('Cookie', clerk).send({ balanceSheet: { equity_owner: '6350' } }).expect(200);
    await http().post(`/finance/annual-plans/${plan.id}/submit`).set('Cookie', clerk).expect(200);
    await http().post(`/finance/annual-plans/${plan.id}/import/preview`).set('Cookie', clerk).attach('file', file, 'kh.xlsx').expect(409);

    // A plan saved when cash rows were keyed by group name still reads, its old rows summed under «Thu khác».
    await ctx.prisma.cashPlanLine.create({ data: { annualPlanId: plan.id, direction: 'IN', category: 'Nhóm cũ', month: fiscalMonths(fy)[0]!, amount: '7', planned: true, entityCode: 'PN1' } });
    expect((await http().get(`/finance/annual-plans/${plan.id}`).set('Cookie', clerk).expect(200)).body.cashIn.other[0]).toBe('7');
  });
});
