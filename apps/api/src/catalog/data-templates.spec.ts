import { describe, expect, it } from 'vitest';
import { checkRow } from './data-loaders';
import ExcelJS from 'exceljs';
import { moneyOf, percentOf, readTemplate, TEMPLATES } from './data-templates';

describe('reading the Khối templates', () => {
  it('reads money as whole đồng, never a decimal point as a thousands dot', () => {
    expect(moneyOf('51602763541.59')).toBe('51602763542');
    expect(moneyOf('8500000')).toBe('8500000');
    expect(moneyOf('1.250.000')).toBe('1250000');
    expect(moneyOf('1,250,000')).toBe('1250000');
    expect(moneyOf('abc')).toBeNull();
    expect(moneyOf('')).toBeNull();
  });

  it('reads 10%, 0,1, 0.1 and 10 as ten percent', () => {
    expect([percentOf('10%'), percentOf('0,1'), percentOf('0.1'), percentOf('10'), percentOf('0.085')]).toEqual([10, 10, 10, 10, 8.5]);
    expect(percentOf('')).toBeNull();
    expect(percentOf('mười')).toBeNaN();
  });

  it('spells a pick-list value as the list does, refuses strict lists, keeps loose ones with a note', () => {
    const t = TEMPLATES.find((x) => x.key === '02')!;
    const row = (v: Record<string, string>) => ({ at: 2, get: (h: string) => v[h] ?? '' });
    const ok = checkRow(t, row({ 'Mã công trình': '08.01', 'Tên công trình': 'Nhà A', 'Mã dự án': '08', 'Loại công trình': 'cc' }));
    expect(ok.problems).toEqual([]);
    expect(ok.row.get('Loại công trình')).toBe('CC – Chung cư');
    expect(checkRow(t, row({ 'Loại công trình': 'NG' })).notes[0]).toContain('vẫn lưu');
    expect(checkRow(t, row({})).row.missing).toEqual(['Mã công trình', 'Tên công trình', 'Mã dự án', 'Loại công trình']);
    const p = TEMPLATES.find((x) => x.key === '01')!;
    expect(checkRow(p, row({ 'Tình trạng': 'Tạm dừng' })).problems[0]).toContain('phải chọn trong danh sách');
  });

  it('reads the words the Khối used on 21/11 for package states, milestones and open-ended delegations', () => {
    const row = (v: Record<string, string>) => ({ at: 2, get: (h: string) => v[h] ?? '' });
    const pkg = TEMPLATES.find((x) => x.key === '04')!;
    expect(checkRow(pkg, row({ 'Trạng thái': 'Đang thực hiện' })).row.get('Trạng thái')).toBe('Thực hiện');
    const dropped = checkRow(pkg, row({ 'Trạng thái': 'Không thực hiện' }));
    expect([dropped.row.get('Trạng thái'), dropped.problems, dropped.notes[0]]).toEqual(['Đóng', [], expect.stringContaining('lưu là «Đóng»')]);
    expect(checkRow(TEMPLATES.find((x) => x.key === '08')!, row({ 'Đã đạt': 'Chưa thực hiện' })).row.get('Đã đạt')).toBe('Không');
    const until = checkRow(TEMPLATES.find((x) => x.key === '14')!, row({ 'Đến ngày': 'Đến khi có QĐ mới' }));
    expect([until.problems, until.row.get('Đến ngày'), until.row.missing.includes('Đến ngày')]).toEqual([[], '', false]);
    expect(checkRow(TEMPLATES.find((x) => x.key === '05')!, row({})).row.missing).not.toContain('Ngân hàng');
  });

  it('reads a budget file whose spent column lost «theo MISA» from its title', async () => {
    const t = TEMPLATES.find((x) => x.key === '07')!;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Dữ liệu');
    ws.addRow(t.cols.map((c) => (c.h === 'Đã chi luỹ kế theo MISA (đồng)' ? 'Đã chi luỹ kế  (đồng)' : c.h)));
    ws.addRow(['06', '06.01.ME.02', 'XD – Xây lắp', 'Cơ điện', 50510687199, 24995191583]);
    const [r] = await readTemplate(t, Buffer.from(await wb.xlsx.writeBuffer()));
    expect(r!.get('Đã chi luỹ kế theo MISA (đồng)')).toBe('24995191583');
  });
});
