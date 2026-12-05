import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { cyclesOf, dueRuleOf, historyEntry, historyPeriod, readBook, templateBook } from './compliance-import';

describe('compliance Excel library', () => {
  it('reads cycles in words', () => {
    expect(cyclesOf('Hằng tháng')).toEqual(['MONTHLY']);
    expect(cyclesOf('Quý')).toEqual(['QUARTERLY']);
    expect(cyclesOf('6 tháng')).toEqual(['HALF_YEARLY']);
    expect(cyclesOf('Năm')).toEqual(['YEARLY']);
  });

  it('reads the due rule and refuses to guess one', () => {
    expect(dueRuleOf('Trước ngày 15 tháng sau', 'MONTHLY')).toEqual({ dueDay: 15, monthsAfter: 1 });
    expect(dueRuleOf('ngày 30 của tháng cuối quý', 'QUARTERLY')).toEqual({ dueDay: 30, monthsAfter: 0 });
    expect(dueRuleOf('Trước 31/3 năm sau', 'YEARLY')).toEqual({ dueDay: 31, monthsAfter: 3 });
    expect(dueRuleOf('10 ngày kể từ ngày phát sinh', 'IRREGULAR')).toEqual({ daysAfter: 10 });
    expect(dueRuleOf('Theo yêu cầu', 'MONTHLY')).toBeNull();
  });

  it('finds sheets by name, columns by header, groups and ticked cycles', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Theo dõi tuân thủ 2026');
    ws.addRow(['Bảng theo dõi']);
    ws.addRow(['STT', 'Tên báo cáo', 'CSPL', 'Loại báo cáo', '', '', 'Hạn nộp']);
    ws.addRow(['', '', '', 'Tháng', 'Quý', 'Năm', '']);
    ws.addRow(['Lĩnh vực: THUẾ', 'Lĩnh vực: THUẾ', 'Lĩnh vực: THUẾ', 'Lĩnh vực: THUẾ', 'Lĩnh vực: THUẾ', 'Lĩnh vực: THUẾ', 'Lĩnh vực: THUẾ']);
    ws.addRow([1, 'Tờ khai thuế GTGT', 'Luật Quản lý thuế', 'x', '', '', 'ngày 20 tháng sau']);
    wb.addWorksheet('Ghi chú khác').addRow(['x']);
    const r = await readBook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(r.skipped).toEqual(['Ghi chú khác']);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ sheet: 'DUTY', group: 'THUẾ', cycles: ['MONTHLY'], values: { name: 'Tờ khai thuế GTGT', basis: 'Luật Quản lý thuế', due: 'ngày 20 tháng sau' } });
  });

  it('reads its own template', async () => {
    const r = await readBook(await templateBook());
    expect(r.rows.map((x) => [x.sheet, x.cycles])).toEqual([['DUTY', ['HALF_YEARLY']]]);
  });

  it('reads fixed day/month deadlines from the period end', () => {
    expect(dueRuleOf('15/12', 'YEARLY')).toEqual({ dueDay: 15, monthsAfter: 0 });
    expect(dueRuleOf('15/06', 'HALF_YEARLY')).toEqual({ dueDay: 15, monthsAfter: 0 });
    expect(dueRuleOf('10/07', 'HALF_YEARLY')).toEqual({ dueDay: 10, monthsAfter: 1 });
    expect(dueRuleOf('05/01', 'HALF_YEARLY')).toEqual({ dueDay: 5, monthsAfter: 1 });
  });

  it('reads continuation rows as more deadlines and the June–October history', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Theo dõi tuân thủ');
    ws.getRow(1).values = ['STT', 'BÁO CÁO', 'CSPL', 'Loại Báo cáo', '', '', '', '', 'Hạn nộp', 'Bộ phận thực hiện', 'BIỂU MẪU', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10'];
    ws.mergeCells('D1:H1');
    ws.getRow(2).values = ['', '', '', 'Tháng', 'Quý', '6 tháng', 'Năm', 'Khác'];
    for (const c of ['A', 'B', 'C', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P']) ws.mergeCells(`${c}1:${c}2`);
    ws.getRow(3).values = ['1', 'Báo cáo công tác PCCC', 'NĐ 105/2025/NĐ-CP', '', '', 'x', '', '', '15/06', 'PC', 'Mẫu PC04', 'Đã nộp'];
    ws.getRow(4).values = ['', '', '', '', '', '', 'x', '', '15/12', '', 'Mẫu PC04'];
    for (const c of ['A', 'B', 'C', 'J']) ws.mergeCells(`${c}3:${c}4`);
    ws.getRow(5).values = ['2', 'Báo cáo thuế GTGT', 'Luật Quản lý thuế', 'x', '', '', '', '', 'ngày 20 của tháng tiếp theo', 'TCKT', 'Mẫu 01', '', '', 'Đã nhắc lịch: 17/08\nĐã nộp: 19/08', '', 'Nhắc lịch: 17/10/2026'];
    ws.getRow(6).values = ['', '', '', '', 'x', '', '', '', 'ngày 30 của tháng tiếp theo', '', 'Mẫu 01'];
    for (const c of ['A', 'B', 'C', 'J']) ws.mergeCells(`${c}5:${c}6`);
    const r = await readBook(Buffer.from(await wb.xlsx.writeBuffer()), '2026-11-18');
    expect(r.rows.map((x) => x.values.name)).toEqual(['Báo cáo công tác PCCC', 'Báo cáo thuế GTGT']);
    const [pccc, vat] = r.rows as [(typeof r.rows)[number], (typeof r.rows)[number]];
    expect(pccc.milestones!.map((m) => [m.cycles, m.values.due])).toEqual([[['HALF_YEARLY'], '15/06'], [['YEARLY'], '15/12']]);
    expect(pccc.milestones![0]!.months).toEqual({ '06': 'Đã nộp' });
    expect(vat.milestones!.map((m) => m.cycles)).toEqual([['MONTHLY'], ['QUARTERLY']]);
    expect(vat.milestones![0]!.months).toEqual({ '08': 'Đã nhắc lịch: 17/08\nĐã nộp: 19/08', '10': 'Nhắc lịch: 17/10/2026' });
    expect([vat.historyYear, vat.startFrom]).toEqual([2026, '2026-11-01']);
  });

  it('turns a history cell into the filed period, never a reminder', () => {
    expect(historyEntry('Nhắc lịch: 17/10/2026', 10, 2026)).toBeNull();
    expect(historyEntry('Đã nhắc lịch: 17/08\nĐã nộp: 19/08', 8, 2026)).toEqual({ submittedOn: '2026-08-19', note: 'Đã nộp ngày 19/08/2026' });
    expect(historyEntry('2/6 nhắc lịch, m4 đã nộp', 6, 2026)?.submittedOn).toBe('2026-06-04');
    const monthly = { code: 'L1', cycle: 'MONTHLY' as const, dueDay: 20, monthsAfter: 1 };
    const quarterly = { code: 'L2', cycle: 'QUARTERLY' as const, dueDay: 30, monthsAfter: 1 };
    expect(historyPeriod([monthly], [quarterly], 8, 2026, '2026-08-19')).toEqual({ scheduleCode: 'L1', periodKey: '2026-M07', dueOn: '2026-08-20' });
    // A first-half report due 15/06 marked in the June column.
    expect(historyPeriod([{ code: 'L1', cycle: 'HALF_YEARLY', dueDay: 15, monthsAfter: 0 }], [], 6, 2026, null)).toEqual({ scheduleCode: 'L1', periodKey: '2026-H1', dueOn: '2026-06-15' });
    expect(historyPeriod([{ code: 'L1', cycle: 'IRREGULAR', daysAfter: 10 }], [], 7, 2026, '2026-07-04')).toEqual({ scheduleCode: 'L1', periodKey: 'SK-LS-2026-M07', dueOn: '2026-07-04' });
    expect(historyPeriod([], [], 7, 2026, null)).toBeNull();
  });
});
