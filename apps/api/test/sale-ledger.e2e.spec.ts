import ExcelJS from 'exceljs';
import { estimate, median } from '../src/sale/ledger.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const thisYear = new Date().getUTCFullYear();

type Line = [stt: number | null, unit: string, name: string, signed: Date | null, money: [number, number, number, number, number], title?: string];

/** The Khối's «Bảng tổng hợp công nợ»: title, two header rows at 7–8, numbered sections, a merged subtotal per building. */
async function ledger(title: string, sections: { label: string; houses: { label: string; lines: Line[] }[] }[], stated?: number[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Bảng tổng hợp công nợ - kinh do');
  ws.getCell('D3').value = title;
  ws.getRow(7).values = ['Stt', 'Mã căn hộ', 'Mã khách hàng', 'Họ và tên', 'Ngày ký hợp đồng', 'Ngày ký VBTT', 'Tổng hợp', null, null, null, null, 'Tình trạng sổ đỏ', 'Số hợp đồng'];
  ws.getRow(8).values = [null, null, null, null, null, null, 'Tổng phải thu', 'Tổng phải thu theo tiến độ', 'Tổng đã thu', 'Số còn lại theo tiến độ', 'Tổng công nợ còn lại'];
  let r = 9;
  for (const s of sections) {
    ws.getRow(r++).values = [null, s.label];
    for (const h of s.houses) {
      ws.getRow(r).values = [null, h.label];
      ws.mergeCells(r, 2, r, 4);
      r++;
      for (const [stt, unit, name, signed, m, t] of h.lines) ws.getRow(r++).values = [stt, unit, unit, name, signed, null, ...m, t ?? null, `${unit}/HĐMB`];
    }
  }
  if (stated) ws.getRow(r).values = [null, 'Tổng cộng:', null, null, null, null, ...stated];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function stock(sheets: { name: string; rows: (string | number | null)[][] }[]) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.getRow(1).values = [null, 'DANH SÁCH TỒN HÀNG TỒN KHO'];
    ws.getRow(2).values = ['STT', 'Mã căn hộ', 'Tên căn hộ', 'Công trình'];
    s.rows.forEach((row, i) => { ws.getRow(i + 3).values = row; });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const b = 1_000_000_000;

describe('sales: the Khối debt and stock workbooks, receivables, stock with estimated prices', () => {
  beforeEach(async () => {
    await ctx.prisma.project.createMany({ data: [{ code: '04', name: 'Thống Nhất', search: 'thong nhat' }, { code: '07', name: 'Cát Tường Smart City', search: 'cat tuong smart city' }] });
  });

  it('loads both workbooks, flags what does not add up, and prices the stock from the sales of the same building', async () => {
    const { cookie: head } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);
    const signed = new Date(Date.UTC(thisYear, 0, 15));
    const cts = await ledger('BẢNG TỔNG HỢP CÔNG NỢ DỰ ÁN CÁT TƯỜNG SMART', [
      { label: '1. HỢP ĐỒNG CĂN HỘ/NHÀ LIỀN KỀ (3)', houses: [{ label: '02.K', lines: [
        [1, 'CTS-K-0101', 'Nguyễn Văn A', signed, [1 * b, 1 * b, 1 * b, 0, 0], 'Đã có sổ - đã bàn giao'],
        [2, 'CTS-K-0102', 'Trần Thị B', signed, [1.2 * b, 1 * b, 0.4 * b, 0.6 * b, 0.8 * b], 'Đã có sổ - chưa bàn giao'],
        // Typed in without a serial number: still a contract.
        [null, 'CTS-K-0103', 'Lê Văn C', signed, [1.4 * b, 0.5 * b, 0.5 * b, 0, 0.9 * b]],
      ] }] },
      { label: '2. VĂN BẢN THỎA THUẬN (1)', houses: [{ label: '01.LK', lines: [[1, 'CTS-LK-0001', 'Phạm D', null, [0, 0, 0.1 * b, -0.1 * b, -0.1 * b]]] }] },
    ], [3.6 * b, 2.5 * b, 2 * b, 0.5 * b, 1.6 * b]);

    await http().post('/sale/ledger').set('Cookie', clerk).attach('file', cts, 'cong-no-cts.xlsx').expect(403);
    const loaded = (await http().post('/sale/ledger').set('Cookie', head).attach('file', cts, 'cong-no-cts.xlsx').expect(200)).body;
    expect(loaded).toMatchObject({ project: '07', lines: 4, mismatched: [] });
    // A second load of the same project replaces the first.
    await http().post('/sale/ledger').set('Cookie', head).attach('file', cts, 'cong-no-cts.xlsx').expect(200);
    expect(await ctx.prisma.saleLedgerLine.count({ where: { projectCode: '07' } })).toBe(4);
    const agreement = await ctx.prisma.saleLedgerLine.findFirstOrThrow({ where: { unitCode: 'CTS-LK-0001' } });
    expect(agreement).toMatchObject({ section: 'AGREEMENT', house: 'LK' });

    const tn = await ledger('BẢNG TỔNG HỢP CÔNG NỢ DỰ ÁN THỐNG NHẤT', [
      { label: '1. HỢP ĐỒNG CĂN HỘ (1)', houses: [{ label: 'N1', lines: [[1, 'TN_N1_0201', 'Hoàng E', null, [1 * b, 1 * b, 1 * b, 0, 0]]] }] },
      { label: '3. HỢP ĐỒNG THUÊ (1)', houses: [{ label: 'N1', lines: [[1, 'TN_N1_0211', 'Công ty Goertek', null, [0.2 * b, 0.1 * b, 0.1 * b, 0, 0.1 * b]]] }] },
    ], [9 * b, 1.1 * b, 1.1 * b, 0, 0.1 * b]);
    const tnLoaded = (await http().post('/sale/ledger').set('Cookie', head).attach('file', tn, 'cong-no-tn.xlsx').expect(200)).body;
    expect(tnLoaded.mismatched).toEqual(['total']);

    const mixed = await ledger('X', [{ label: '1. HỢP ĐỒNG', houses: [{ label: 'A', lines: [[1, 'CTS-A-1', 'X', null, [1, 1, 1, 0, 0]], [2, 'TN_A_2', 'Y', null, [1, 1, 1, 0, 0]]] }] }]);
    expect((await http().post('/sale/ledger').set('Cookie', head).attach('file', mixed, 'x.xlsx').expect(400)).body.message).toContain('một dự án');

    const list = await stock([
      { name: 'CTS_Ton kho', rows: [[null, 'CHUNG CƯ'], [1, 'CTS-K-0104', 'Căn hộ K-0104', 'Nhà KL'], [2, 'CTS-K-0102', 'Căn hộ K-0102', 'Nhà KL'], [null, 'LIỀN KỀ'], [1, 'CTS-LK-0002', 'Nhà LK-0002', 'Nhà LK']] },
      { name: 'TN - Ton kho', rows: [[1, 'TN_N1_0211', 'Căn hộ TN_N1_0211', 'Tòa nhà N1']] },
    ]);
    const put = (await http().post('/sale/stock').set('Cookie', head).attach('file', list, 'ton-kho.xlsx').expect(200)).body;
    expect(put).toMatchObject({ units: 4, created: 4, updated: 0, leased: 1, kept: [] });
    const leasedUnit = await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'TN_N1_0211' } });
    expect(leasedUnit).toMatchObject({ status: 'LEASED', leasedTo: 'Công ty Goertek' });
    expect(await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'CTS-LK-0002' } })).toMatchObject({ kind: 'Nhà liền kề', block: 'LK', status: 'AVAILABLE' });

    const rec = (await http().get('/sale/receivables').set('Cookie', head).expect(200)).body;
    const cts07 = rec.projects.find((p: { code: string }) => p.code === '07');
    expect(cts07).toMatchObject({ contracts: 4, overdueUnits: 1, overdue: 0.5 * b, remaining: 1.6 * b });
    const flagged = Object.fromEntries(rec.rows.filter((r: { flags: string[] }) => r.flags.length).map((r: { unitCode: string; flags: string[] }) => [r.unitCode, r.flags]));
    expect(flagged).toEqual({ 'CTS-K-0102': ['Vẫn nằm trong bảng hàng tồn'], 'CTS-LK-0001': ['Giá trị hợp đồng bằng 0'] });
    expect(rec.bands.find((x: { band: string }) => x.band === '200 triệu – 1 tỷ')).toEqual({ band: '200 triệu – 1 tỷ', units: 1, amount: 0.6 * b });
    expect(rec.titles[0]).toMatchObject({ status: 'Chưa có thông tin sổ', units: 1, remaining: 0.9 * b });
    expect(rec.checks.find((c: { project: string }) => c.project === '04').stated.total).toBe(9 * b);

    const st = (await http().get('/sale/stock-report?project=07').set('Cookie', head).expect(200)).body;
    const k0104 = st.units.find((u: { code: string }) => u.code === 'CTS-K-0104');
    expect(k0104).toMatchObject({ house: 'K', price: 1.2 * b, basis: 'Trung vị 3 căn cùng nhà (từ 2025)' });
    expect(st.units.find((u: { code: string }) => u.code === 'CTS-K-0102').alsoOwing).toBe(true);
    // No sale in the LK row has a value, so the project's median stands in.
    expect(st.units.find((u: { code: string }) => u.code === 'CTS-LK-0002')).toMatchObject({ price: 1.2 * b, basis: 'Trung vị 3 căn cả dự án' });
    expect(st.projects[0]).toMatchObject({ code: '07', available: 3, leased: 0 });
    expect(st.projects[0].monthly[24 - 1 - new Date().getUTCMonth()]).toBe(3);

    await http().post(`/sale/units/${leasedUnit.id}/release`).set('Cookie', clerk).expect(403);
    await http().post(`/sale/units/${leasedUnit.id}/release`).set('Cookie', head).expect(200);
    await http().post(`/sale/units/${leasedUnit.id}/release`).set('Cookie', head).expect(409);
    expect(await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: leasedUnit.id } })).toMatchObject({ status: 'AVAILABLE', leasedTo: '' });
  });

  it('estimates from the list price, then recent sales of the building, then any sale of it, then the project', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
    expect(median([])).toBeNull();
    expect(estimate(5, [1], [1, 1, 1], [1])).toEqual({ price: 5, basis: 'Giá niêm yết' });
    expect(estimate(null, [9, 9, 9, 1], [1, 2], [7]).basis).toBe('Trung vị 4 căn cùng nhà (mọi năm)');
    expect(estimate(null, [], [], [])).toEqual({ price: null, basis: 'Chưa có giá' });
  });
});
