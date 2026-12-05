import ExcelJS from 'exceljs';
import { unzipSync } from 'fflate';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// supertest buffers text only; an .xlsx or .zip body has to be collected as bytes.
const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const parts: Buffer[] = [];
  res.on('data', (c: Buffer) => parts.push(c));
  res.on('end', () => cb(null, Buffer.concat(parts)));
};

/** The template as the app hands it out, with these rows typed into «Dữ liệu» over the blank ones. */
async function filled(cookie: string, key: string, rows: (string | number | Date | null)[][]): Promise<Buffer> {
  const blank = (await http().get(`/data-templates/${key}/file`).set('Cookie', cookie).buffer(true).parse(binary as never).expect(200)).body as Buffer;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(blank as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Dữ liệu')!;
  for (let i = 2; i <= ws.rowCount; i++) ws.getRow(i).values = [];
  rows.forEach((r, i) => (ws.getRow(i + 2).values = r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const send = (cookie: string, key: string, action: 'check' | 'load', file: Buffer, query = '') =>
  http().post(`/data-templates/${key}/${action}${query}`).set('Cookie', cookie).attach('file', file, `${key}.xlsx`);

describe('Excel data templates (bộ mẫu nhập liệu Khối Home)', () => {
  it('loads a project chain from the templates, refuses wrong rows, and reloads its own download unchanged', async () => {
    const { cookie } = await signInAs('it', [], { systemAdmin: true });
    await ctx.prisma.legalEntity.create({ data: { code: 'DHP', name: 'Công ty CP Đầu Tư và Xây Dựng Đại Hưng Phát' } });

    const zip = (await http().get('/data-templates/all.zip').set('Cookie', cookie).buffer(true).parse(binary as never).expect(200)).body as Buffer;
    expect(Object.keys(unzipSync(new Uint8Array(zip)))).toHaveLength(20);

    const project = ['08', 'Nhà ở xã hội Yên Phong', 'Yên Phong', 'DHP – Công ty CP Đầu Tư và Xây Dựng Đại Hưng Phát', 'Bắc Ninh', 'NOXH', null, null, null, '5 ha, 1.200 căn', 3_862_032_973_000, '12/QĐ', 'Đang lập 1/500', new Date('2026-01-01'), new Date('2029-12-31'), 'Đang chuẩn bị', null];
    // A wrong row stops the whole file: nothing is written.
    const bad = await filled(cookie, '01', [project, ['8', 'Thiếu mã', 'X', 'Không có', 'A', 'B', null, null, null, 'q', 'mười tỷ', null, 'x', '01/01/2026', '2029-12-31', 'Tạm dừng']]);
    const refused = (await send(cookie, '01', 'load', bad).expect(200)).body;
    expect(refused).toMatchObject({ loaded: false, created: 1 });
    expect(refused.errors.map((e: { row: number }) => e.row)).toEqual([3]);
    expect(refused.errors[0].message).toContain('phải là số tiền');
    expect(await ctx.prisma.project.count()).toBe(0);
    // «Nạp các dòng đúng» writes the good row and leaves the wrong one out.
    expect((await send(cookie, '01', 'load', bad, '?skipErrors=1').expect(200)).body).toMatchObject({ loaded: true, created: 1 });
    expect(await ctx.prisma.project.findUniqueOrThrow({ where: { code: '08' } })).toMatchObject({ displayName: 'Yên Phong', investorCode: 'DHP', stage: 'PREPARING', extra: { 'Số quyết định phê duyệt tổng mức': '12/QĐ' } });

    await send(cookie, '02', 'load', await filled(cookie, '02', [['08.01', 'Nhà NOXH01', '08', 'cc', null, null, null, null]])).expect(200);
    await send(cookie, '03', 'load', await filled(cookie, '03', [['XD', 'Xây dựng', 'Có', null, null]])).expect(200);
    const pkg = (await send(cookie, '04', 'load', await filled(cookie, '04', [['08.01.XD.01', 'Xây lắp NOXH01', '08', '08.01', 'XD', 'XD – Xây lắp', 51_602_763_541.59, null, 'Đấu thầu rộng rãi', 'Trọn gói', null, 540, null, 'Kế hoạch', null, null]])).expect(200)).body;
    expect(pkg).toMatchObject({ loaded: true, created: 1, errors: [] });
    expect((await ctx.prisma.package.findUniqueOrThrow({ where: { code: '08.01.XD.01' } })).budget!.toFixed(0)).toBe('51602763542');

    const contract = ['08', '01/2026/HĐXD', new Date('2026-03-01'), 'Thi công', 'Công ty CP Xây dựng Ví Dụ', '0101234567', 'Thi công NOXH01', '08.01.XD.01', '08.01.XD.01', 'Trọn gói', 1_000_000_000, null, 200_000_000, 190_000_000, 100_000_000, 20_000_000, 170_000_000, 10_000_000, 'Đang thực hiện', 0.1, '20%', 5, null, null, null];
    const signed = (await send(cookie, '06', 'load', await filled(cookie, '06', [contract])).expect(200)).body;
    expect(signed.warnings[0].message).toContain('chưa có trong danh sách đối tác');
    expect(await ctx.prisma.contract.findFirstOrThrow({ where: { number: '01/2026/HĐXD' } })).toMatchObject({ status: 'ACTIVE', priceType: 'LUMP_SUM', extra: { 'Tạm ứng (đồng)': '100000000' } });
    const c = await ctx.prisma.contract.findFirstOrThrow({ where: { number: '01/2026/HĐXD' } });
    expect([c.advanceRate?.toString(), c.recoveryRate?.toString(), c.retentionRate?.toString(), c.paid.toFixed(0)]).toEqual(['10', '20', '5', '170000000']);

    // A budget line already approved cannot be raised from a file: that goes through «Trình điều chỉnh».
    await send(cookie, '07', 'load', await filled(cookie, '07', [['08', '08.01.XD.01', 'XD', 'Xây lắp NOXH01', 250_000_000_000, null, 'G8 lần 1', null]])).expect(200);
    const raise = (await send(cookie, '07', 'check', await filled(cookie, '07', [['08', null, 'XD – Xây lắp', 'Xây lắp NOXH01', 260_000_000_000, null, null, null]])).expect(200)).body;
    expect(raise.errors[0].message).toContain('trình điều chỉnh');

    // A procedure done twice (two result numbers) is two documents; a milestone marked reached with no date is not reached.
    const pccc = (n: string, on: string) => ['08', 'Thẩm duyệt PCCC', 'Công an tỉnh', 'Đã xong', new Date(on), n, null, null, null];
    expect((await send(cookie, '09', 'load', await filled(cookie, '09', [pccc('46/TD', '2025-10-08'), pccc('110/TD', '2025-12-12')])).expect(200)).body).toMatchObject({ created: 2, errors: [] });
    expect((await ctx.prisma.legalDocument.findMany({ where: { projectCode: '08' }, orderBy: { issuedOn: 'asc' } })).map((l) => l.title)).toEqual(['Thẩm duyệt PCCC', 'Thẩm duyệt PCCC (110/TD)']);
    const done = (await send(cookie, '08', 'load', await filled(cookie, '08', [['08', null, 'Đưa vào sử dụng', new Date('2026-12-31'), 'Có', null, null, null]])).expect(200)).body;
    expect(done).toMatchObject({ created: 1, errors: [] });
    expect((await ctx.prisma.scheduleTask.findFirstOrThrow({ where: { name: 'Đưa vào sử dụng' } })).actualFinish).toBeNull();

    // People: a new account per email (once for two seats), then a delegation to it.
    const people = await filled(cookie, '13', [
      ['HOME-PMO-04 – Chuyên viên Hợp đồng – Khối lượng – Chi phí (QS)', 'Trần Văn Q', 'Q.Tran@vidu.vn', null, new Date('2026-12-01'), '08', 'Có', null],
      ['HOME-PMO-05', 'Trần Văn Q', 'q.tran@vidu.vn', null, new Date('2026-12-01'), null, 'Có', null],
      ['HOME-PMO-06 – Kỹ sư Giám sát hiện trường (2)', null, null, null, null, null, null, null],
    ]);
    const hired = (await send(cookie, '13', 'load', people).expect(200)).body;
    expect(hired).toMatchObject({ loaded: true, created: 2, rows: 2 });
    const q = await ctx.prisma.user.findFirstOrThrow({ where: { email: 'q.tran@vidu.vn' }, include: { holdings: true } });
    expect([q.username, q.mustChangePassword, q.holdings.map((h) => `${h.positionCode}/${h.projectCode}`).sort()]).toEqual(['q.tran', true, ['HOME-PMO-04/08', 'HOME-PMO-05/null']]);
    await send(cookie, '14', 'load', await filled(cookie, '14', [['HOME-BOD-01', 'Trần Văn Q', 'q.tran@vidu.vn', new Date('2026-12-01'), new Date('2027-06-30'), 3_000_000_000, 'Duyệt thanh toán, 05/UQ', null]])).expect(200);
    expect(await ctx.prisma.delegation.findFirstOrThrow({ where: { toUserId: q.id } })).toMatchObject({ positionCode: 'HOME-BOD-01', reason: 'Duyệt thanh toán, 05/UQ' });

    // Download what the app holds, load it straight back: every row matches, nothing new, nothing refused.
    for (const key of ['01', '02', '04', '06', '07', '08', '09', '13', '14']) {
      const file = (await http().get(`/data-templates/${key}/file?filled=1`).set('Cookie', cookie).buffer(true).parse(binary as never).expect(200)).body as Buffer;
      const again = (await send(cookie, key, 'load', file).expect(200)).body;
      expect({ key, created: again.created, errors: again.errors }).toEqual({ key, created: 0, errors: [] });
    }
    expect((await ctx.prisma.contract.findFirstOrThrow({ where: { number: '01/2026/HĐXD' } })).retentionRate?.toString()).toBe('5');
    expect(await ctx.prisma.user.count({ where: { email: 'q.tran@vidu.vn' } })).toBe(1);
  });

  it('loads staff files by employee code and reloads its own download unchanged', async () => {
    const { cookie } = await signInAs('hr', ['HOME-ADM-03']);
    const { user } = await signInAs('ks', ['HOME-PMO-05']);
    const row = ['KS', null, 'ks', new Date('1990-05-01'), 'Nam', '001090012345', null, null, 'Hà Nội', null, new Date('2026-01-05'), null, '0123456789', 'Xác định thời hạn', '12/2026/HĐLĐ', null, new Date('2026-03-05'), new Date('2028-03-04')];
    const res = (await send(cookie, '18', 'load', await filled(cookie, '18', [row, ['NV9999', null, 'Không có', null, null, null, null, null, null, null, new Date('2026-01-05')]]), '?skipErrors=1').expect(200)).body;
    expect(res).toMatchObject({ loaded: true, errors: [] });
    // Someone on the staff list with no account yet gets one, with only the name and the start date given.
    const made = await ctx.prisma.user.findFirstOrThrow({ where: { employeeCode: 'NV9999' } });
    expect(made).toMatchObject({ username: 'nv9999', fullName: 'Không có', mustChangePassword: true });
    expect((await ctx.prisma.employeeRecord.findUniqueOrThrow({ where: { userId: made.id } })).joinedOn?.toISOString().slice(0, 10)).toBe('2026-01-05');
    expect(await ctx.prisma.employeeRecord.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({ idNumber: '001090012345', gender: 'Nam' });
    expect(await ctx.prisma.labourContract.findFirstOrThrow({ where: { userId: user.id } })).toMatchObject({ kind: 'FIXED', number: '12/2026/HĐLĐ' });
    expect(await ctx.prisma.employeeRevision.count({ where: { userId: user.id } })).toBe(1);
    const back = (await http().get('/data-templates/18/file?filled=1').set('Cookie', cookie).buffer(true).parse(binary as never).expect(200)).body as Buffer;
    expect((await send(cookie, '18', 'check', back).expect(200)).body).toMatchObject({ created: 0, updated: 0, errors: [] });
  });

  it('loads the asset book, codes new assets and reloads its own download unchanged', async () => {
    const { cookie } = await signInAs('hr', ['HOME-ADM-03']);
    const { user } = await signInAs('ks', ['HOME-PMO-05']);
    const rows = [
      [null, 'IT – Thiết bị CNTT', 'Máy tính xách tay', 'Core i5', 'DL-001', null, new Date('2026-03-15'), 22_500_000, '2113-001', 'ADM', 'KS', 'Tầng 5', null, 365, null],
      [null, 'XE – Phương tiện', 'Ô tô 7 chỗ', null, null, '99A-12345', new Date('2025-01-10'), 900_000_000, null, 'BOD', null, null, '9,5', 180, null],
      ['TS-IT-0099', 'IT – Thiết bị CNTT', 'Không có', null, null, null, null, null, null, null, null, null, null, null, null],
      [null, 'Bàn ghế', 'Bàn họp', null, null, null, null, null, null, null, null, null, null, null, null],
    ];
    const res = (await send(cookie, '19', 'load', await filled(cookie, '19', rows), '?skipErrors=1').expect(200)).body;
    expect(res).toMatchObject({ loaded: true, created: 2 });
    expect(res.errors.map((e: { message: string }) => e.message).join(' ')).toContain('TS-IT-0099');
    const laptop = await ctx.prisma.asset.findFirstOrThrow({ where: { serial: 'DL-001' } });
    expect(laptop).toMatchObject({ code: 'TS-IT-0001', holderId: user.id, state: 'IN_USE', misaCode: '2113-001', serviceEveryDays: 365 });
    expect(Number((await ctx.prisma.asset.findFirstOrThrow({ where: { plate: '99A-12345' } })).fuelNorm)).toBe(9.5);
    expect(await ctx.prisma.assetEvent.count({ where: { assetId: laptop.id, kind: 'RECORD' } })).toBe(1);
    const back = (await http().get('/data-templates/19/file?filled=1').set('Cookie', cookie).buffer(true).parse(binary as never).expect(200)).body as Buffer;
    expect((await send(cookie, '19', 'check', back).expect(200)).body).toMatchObject({ created: 0, updated: 0, errors: [] });
  });

  it('loads the sale units of a project and reloads its own download unchanged', async () => {
    const { cookie } = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const rows = [
      ['08', 'LK01-05', 'Nhà liền kề', 'LK01', null, null, 4, 90, 315, 'Đông Nam', 'Công viên', 6_200_000_000, null],
      ['08', 'LK01-05', 'Nhà liền kề', 'LK01', null, null, 4, 90, 315, null, null, null, null],
      ['99', 'A-1', 'Căn hộ', null, null, 12, 2, null, 68, null, null, null, null],
    ];
    const res = (await send(cookie, '20', 'load', await filled(cookie, '20', rows), '?skipErrors=1').expect(200)).body;
    expect(res).toMatchObject({ loaded: true, created: 1 });
    expect(res.errors.map((e: { message: string }) => e.message).join(' ')).toContain('không có dự án 99');
    expect(await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'LK01-05' } })).toMatchObject({ projectCode: '08', block: 'LK01', bedrooms: 4, status: 'NOT_LAUNCHED' });
    const back = (await http().get('/data-templates/20/file?filled=1').set('Cookie', cookie).buffer(true).parse(binary as never).expect(200)).body as Buffer;
    expect((await send(cookie, '20', 'check', back).expect(200)).body).toMatchObject({ created: 0, updated: 0, errors: [] });
  });

  it('reads a partner whose bank cells hold a request as one with no account yet', async () => {
    const { cookie } = await signInAs('pc', [], { systemAdmin: true });
    const file = await filled(cookie, '05', [['0102776190', 'Công ty CP Công nghệ', null, 'Tư vấn', null, null, null, null, 'Đề nghị bỏ không ghi vì đối tác thay đổi', 'Đề nghị bỏ không ghi vì đối tác thay đổi']]);
    const done = (await send(cookie, '05', 'load', file).expect(200)).body;
    expect(done).toMatchObject({ loaded: true, created: 1, errors: [] });
    expect(done.warnings[0].message).toContain('không phải số tài khoản');
    expect(await ctx.prisma.partner.findUniqueOrThrow({ where: { taxCode: '0102776190' } })).toMatchObject({ bank: '', accountNo: '' });
  });

  it('lets anyone download a blank template but only the table owner load or download data', async () => {
    const { cookie } = await signInAs('kt', ['HOME-FIN-02']);
    const list = (await http().get('/data-templates').set('Cookie', cookie).expect(200)).body as { key: string; canLoad: boolean }[];
    expect(list.filter((t) => t.canLoad).map((t) => t.key)).toEqual(['10', '11', '12', '15', '16', '17']);
    await http().get('/data-templates/06/file').set('Cookie', cookie).expect(200);
    await http().get('/data-templates/06/file?filled=1').set('Cookie', cookie).expect(403);
    await send(cookie, '06', 'check', Buffer.from('x')).expect(403);
    const notTemplate = await send(cookie, '16', 'check', await filled(cookie, '12', [['A', null, null, 'B', new Date('2026-10-05'), 1000, null, null]])).expect(400);
    expect(notTemplate.body.message).toContain('Tệp thiếu cột');
    const twice = await send(cookie, '16', 'check', await filled(cookie, '16', [[new Date('2026-07-01'), '01/HĐ', 'A', 0], [new Date('2026-07-01'), '01/HĐ', 'A', 0]])).expect(200);
    expect(twice.body).toMatchObject({ errors: [], unchanged: 1 });
    const clash = await send(cookie, '16', 'check', await filled(cookie, '16', [[new Date('2026-07-01'), '01/HĐ', 'A', 0], [new Date('2026-07-01'), '01/HĐ', 'A', 5]])).expect(200);
    expect(clash.body.errors).toEqual([expect.objectContaining({ message: expect.stringContaining('khác số tiền') })]);
  });
});
