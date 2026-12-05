import ExcelJS from 'exceljs';
import type { WeekSections } from '../milestones/weekly';

const vn = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
const LIGHT: Record<string, string> = { RED: 'Đỏ', YELLOW: 'Vàng', GREEN: 'Đúng kế hoạch', DONE: 'Hoàn thành', NO_DATA: 'Chưa có dữ liệu', NOT_DUE: 'Chưa thuộc kỳ đánh giá', NOT_APPLICABLE: 'Xám' };

interface Report {
  project: { code: string; name: string; displayName: string | null };
  report: { code: string | null; version: number; issues: string; proposals: string; decisions: string; cutoffAt: Date | string | null; onTime: boolean | null; decidedAt?: Date | string | null };
  qlda: WeekSections;
  planned: number;
  actual: number;
}

/** «Tải XLSX» of SCR-T1-08: one sheet for the summary and one per milestone table, in the order of the A4 print. */
export async function reportWorkbook(r: Report): Promise<Buffer> {
  const s = r.qlda;
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, header: string[], rows: (string | number | null)[][]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(header).font = { bold: true };
    for (const x of rows) ws.addRow(x);
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.columns.forEach((c, i) => { c.width = Math.min(60, Math.max(12, header[i]!.length + 2, ...rows.slice(0, 200).map((x) => String(x[i] ?? '').length + 2))); });
  };
  sheet('1-2 Thông tin, tóm tắt', ['Mục', 'Giá trị'], [
    ['Dự án', `${r.project.code} — ${r.project.displayName || r.project.name}`],
    ['Kỳ', `${s.period} (${vn(s.from)} – ${vn(s.to)})`],
    ['Mã báo cáo · phiên bản', `${r.report.code ?? ''} · phiên bản ${r.report.version}`],
    ['Thời điểm chốt số liệu', r.report.cutoffAt ? new Date(r.report.cutoffAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa chốt'],
    ['Concept dự án áp dụng', s.concept ?? 'Chưa có'],
    ['Phát hành', r.report.decidedAt ? `${new Date(r.report.decidedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}${r.report.onTime === false ? ' · Phát hành trễ' : r.report.onTime ? ' · Đúng hạn' : ''}` : 'Chưa phát hành'],
    ...s.phases.map((p) => [`Đèn ${p.code} ${p.name}`, LIGHT[p.light] ?? p.light]),
    ...s.kpis.map((k) => [k.label, k.value === null ? `[chưa có] ${k.missing}` : `${k.value}${k.unit}`]),
    ['Độ đầy đủ dữ liệu giai đoạn đang thực hiện', s.completeness.value === null ? '[chưa có]' : `${s.completeness.value}%`],
    ['Tiến độ thi công kế hoạch / thực tế', `${r.planned}% / ${r.actual}%`],
  ]);
  const ms = (name: string, rows: WeekSections['late']) => sheet(name, ['Mốc', 'Tên', 'Concept', 'Dự báo', 'Thực tế', 'Lệch (ngày)', 'Trạng thái', 'Màu', 'Lý do', 'Phụ trách', 'Văn bản chứng minh'],
    rows.map((m) => [m.code, m.name, vn(m.plannedOn), vn(m.forecastOn), vn(m.actualOn), m.slip, m.status, LIGHT[m.color] ?? m.color, m.reason || null, m.owner, m.proof]));
  ms('3 Đường găng', s.critical);
  ms('4 Hoàn thành trong kỳ', s.completed);
  ms('5 Mốc trễ', s.late);
  ms('6 Mốc sắp tới', s.upcoming);
  sheet('7 Hồ sơ tại cơ quan', ['Mục', 'Giá trị'], [
    ['Đang chờ cơ quan', s.filings.waiting], ['Quá hạn', s.filings.overdue], ['Có kết quả trong kỳ', s.filings.resulted],
    ...s.filings.statutory.map((x) => [`Kỳ báo cáo ${x.period} · ${x.kind}`, `hạn ${vn(x.dueOn)}${x.overdue ? ' · Quá hạn' : ''}`]),
  ]);
  sheet('8 Thay đổi trong kỳ', ['Loại', 'Đối tượng', 'Nội dung'], s.changes.map((c) => [c.kind === 'FORECAST' ? 'Dự báo' : 'Cơ cấu công việc', c.code, c.text]));
  sheet('9 Cảnh báo Đỏ', ['Cảnh báo', 'Quy tắc', 'Nội dung'], s.redAlerts.map((a) => [a.code, `${a.rule} ${a.ruleName}`, a.content]));
  sheet('10 Nhập tay', ['Mục', 'Nội dung'], [['Vướng mắc', r.report.issues], ['Đề xuất', r.report.proposals], ['Việc cần Lãnh đạo quyết', r.report.decisions], ...s.lineIssues.map((l) => [`Vướng mắc ${l.code}`, l.text])]);
  sheet('11 Dữ liệu còn thiếu', ['Nội dung'], s.missing.map((m) => [m]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
