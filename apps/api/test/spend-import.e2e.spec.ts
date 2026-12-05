import ExcelJS from 'exceljs';
import { ENTITY_COLUMN, IMPORT_COLUMNS } from '../src/finance/spends.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function sheet(rows: (string | number)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đề nghị chi');
  ws.addRow([...IMPORT_COLUMNS, ENTITY_COLUMN]);
  for (const r of rows) ws.addRow([...r, 'CT']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('spend requests from Excel (HTQT daily habit)', () => {
  it('checks every row first, makes drafts, and updates my own drafts by code', async () => {
    const { cookie } = await signInAs('qs', ['HOME-PMO-04']);
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Cát Tường', search: 'ct' } });
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    await ctx.prisma.budgetLine.create({ data: { scope: 'PROJECT', projectCode: '12', name: 'Chi phí quản lý dự án', amount: '50000000', fiscalYear: 2026, approvedAt: new Date() } });

    const template = await http().get('/finance/spends/template.xlsx').set('Cookie', cookie).expect(200);
    expect(template.headers['content-type']).toContain('spreadsheetml');

    const bad = await sheet([
      ['', 'Chi phí', '12', 'Chi phí quản lý dự án', 'Công ty In A', '0451 0006 7788', 'In hồ sơ nghiệm thu', '8.500.000', '25/11/2026'],
      ['', 'Mua sắm', '99', 'Không có', '', '', '', 'abc', '2026/11/25'],
    ]);
    const refused = (await http().post('/finance/spends/import').set('Cookie', cookie).attach('file', bad, 'dnc.xlsx').expect(200)).body;
    expect(refused.created).toBe(0);
    expect(refused.errors).toHaveLength(1);
    expect(refused.errors[0]).toMatchObject({ row: 3 });
    expect(refused.errors[0].message).toContain('Loại phải là');
    expect(await ctx.prisma.spendRequest.count()).toBe(0);

    const good = await sheet([
      ['', 'Chi phí', '12', 'Chi phí quản lý dự án', 'Công ty In A', '0451 0006 7788', 'In hồ sơ nghiệm thu', '8.500.000', '25/11/2026'],
      ['', 'Tạm ứng', 'Chung', '', 'Nguyễn Văn B', '', 'Tạm ứng công tác phí', 3000000, '26/11/2026'],
    ]);
    expect((await http().post('/finance/spends/import').set('Cookie', cookie).attach('file', good, 'dnc.xlsx').expect(200)).body).toMatchObject({ created: 2, updated: 0, errors: [] });
    const made = await ctx.prisma.spendRequest.findFirstOrThrow({ where: { kind: 'EXPENSE' } });
    expect(made).toMatchObject({ status: 'DRAFT', projectCode: '12', payee: 'Công ty In A' });
    expect(made.amount.toFixed(0)).toBe('8500000');

    const fix = await sheet([[made.code, 'Chi phí', '12', 'Chi phí quản lý dự án', 'Công ty In A', '0451 0006 7788', 'In 12 bộ hồ sơ nghiệm thu', '9000000', '25/11/2026']]);
    expect((await http().post('/finance/spends/import').set('Cookie', cookie).attach('file', fix, 'dnc.xlsx').expect(200)).body).toMatchObject({ created: 0, updated: 1 });
    expect((await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: made.id } })).amount.toFixed(0)).toBe('9000000');

    const { cookie: other } = await signInAs('kt', ['HOME-FIN-02']);
    const theirs = (await http().post('/finance/spends/import').set('Cookie', other).attach('file', fix, 'dnc.xlsx').expect(200)).body;
    expect(theirs.errors[0].message).toContain('không phải nháp của bạn');
  });
});
