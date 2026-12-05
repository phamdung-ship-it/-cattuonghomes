import { strFromU8, unzipSync } from 'fflate';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const parts: Buffer[] = [];
  res.on('data', (c: Buffer) => parts.push(c));
  res.on('end', () => cb(null, Buffer.concat(parts)));
};

describe('sale dossier printing from the building templates', () => {
  beforeEach(async () => {
    await ctx.prisma.salePrintTemplate.deleteMany();
  });

  async function setUp() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.createMany({ data: [{ code: '07', name: 'Khu nhà ở xã hội Mẫu' }, { code: '06', name: 'Dự án Mẫu B' }] });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '07', block: 'K', code: 'CTS-K-0205', floor: 2, bedrooms: 2, floorArea: 61.6, landArea: 66.4, kind: 'Căn hộ', status: 'CONTRACTED' } });
    const bare = await ctx.prisma.saleUnit.create({ data: { projectCode: '07', block: 'K', code: 'CTS-K-0301', floor: 3, kind: 'Căn hộ', status: 'AVAILABLE' } });
    const other = await ctx.prisma.saleUnit.create({ data: { projectCode: '06', block: 'D', code: 'TNS-D-0101', floor: 1, kind: 'Căn hộ', status: 'AVAILABLE' } });
    const buyer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-1', name: 'Trần Thị Bình', phone: '0912000111', idNo: '001190012345', idIssuedOn: new Date('2021-04-10'), idIssuedBy: 'Cục Cảnh sát QLHC về TTXH', address: 'Số 1 Phố Mẫu, Hà Nội' } });
    const contract = await ctx.prisma.saleContract.create({
      data: {
        code: 'HDMB-2026-0001', contractNo: '0205/HĐMB-CTS', projectCode: '07', unitId: unit.id, customerId: buyer.id, salesUserId: head.user.id, createdById: head.user.id,
        price: 1_000_000_000, discount: 0, vatAmount: 50_000_000, total: 1_050_000_000, status: 'SIGNED', signedOn: new Date('2026-11-12'),
        terms: { coName: 'Lê Văn Cường', coIdNo: '001088000999', maintFee: 20_000_000, jointDocNo: '0205/VBTT' },
        installments: { create: [
          { no: 1, title: 'Ký hợp đồng', percent: 30, amount: 315_000_000, dueOn: new Date('2026-11-12'), paidAmount: 315_000_000 },
          { no: 2, title: 'Đợt 2', percent: 40, amount: 420_000_000, dueOn: new Date('2027-01-12'), paidAmount: 100_000_000 },
          { no: 3, title: 'Bàn giao', percent: 25, amount: 262_500_000, dueOn: new Date('2027-03-12') },
          { no: 4, title: 'Nhận sổ hồng', percent: 5, amount: 52_500_000, dueOn: new Date('2027-09-12') },
        ] },
      },
    });
    const tpl = (code: string, bo: string | null, scope: string, content: string, extra: Record<string, unknown> = {}) => ({ code, name: code, kind: bo ? 'hop_dong' : 'ban_ve', bo, scope, content, ...extra });
    await ctx.prisma.salePrintTemplate.createMany({ data: [
      tpl('CTS-K-MB-02', 'hdmb', 'CTS-K,CTS-L', '<div class="xlx" data-pg="20,15,20,30,1,450"><p>Bên mua: {ten_kh_hoa} · CCCD {cccd} · HĐ {so_hdmb} · VBTT {so_vbtt}</p><p>Tổng {tong_gia_tri} ({tong_gia_tri_chu}) · Đã thu {da_thu} · Đợt {dot} · Đợt 1 {tt4_dot1} · 8% {=round(gia_ban*0.08)} · Vay {so_hdv}</p></div>', { name: 'Hợp đồng mua bán căn hộ' }),
      tpl('CTS-K-MB-02-PLK', 'hdmb', 'CTS-K', '<p>Phụ lục bản vẽ</p>{ban_ve_can}', { name: 'Phụ lục HĐMB – bản vẽ' }),
      tpl('CTS-K-BV-05', null, '', '<img class="bv-img" alt="BV05">'),
      tpl('CTS-MB-04', 'hdmb', 'CTS', '<p>Thông báo chung</p>', { name: 'Thông báo thu tiền (chung)' }),
      tpl('CTS-K-MB-04', 'hdmb', 'CTS-K', '<p>Thông báo đợt {dot}: còn phải nộp {con_nop} đến {den_ngay_nop}</p>', { name: 'Thông báo thu tiền theo đợt' }),
      tpl('CTS-K-THUE-01', 'thue', 'CTS-K', '<p>HĐ thuê {so_hdt}</p>', { name: 'Hợp đồng thuê nhà ở xã hội' }),
      tpl('CTS-K-SH-901', 'so_hong', 'CTS-K', '<p>01 người</p>', { name: 'Đơn đăng ký biến động (01 người)' }),
      tpl('CTS-K-SH-902', 'so_hong', 'CTS-K', '<p>vợ chồng {sh_vc_ten}</p>', { name: 'Đơn đăng ký biến động (vợ chồng cùng khẩu)' }),
      tpl('TNS-D-MB-02', 'hdmb', 'TNS-D', '<p>HĐMB tòa D {ten_kh}</p>', { name: 'Hợp đồng mua bán căn hộ' }),
    ] });
    return { head, unit, bare, other, contract };
  }

  it('offers the building set of the unit, its stage ticked, and fills the fields from buyer, contract and payments', async () => {
    const { head, unit, contract } = await setUp();
    const info = (await http().get(`/sale/dossier/units/${unit.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect(info).toMatchObject({ stage: 'hdmb', stageLabel: 'HĐ mua bán', contractId: contract.id, customer: 'Trần Thị Bình' });
    // The building's notice beats the project's; the drawing appendix rides with the HĐMB; tòa D's contract never shows.
    expect(info.templates.map((t: { code: string }) => t.code).sort()).toEqual(['CTS-K-MB-02', 'CTS-K-MB-04', 'CTS-K-SH-902', 'CTS-K-THUE-01']);
    expect(info.templates.find((t: { code: string }) => t.code === 'CTS-K-MB-02')).toMatchObject({ suggested: true, missing: [{ key: 'so_hdv', label: 'Số HĐ vay' }] });
    expect(info.templates.find((t: { code: string }) => t.code === 'CTS-K-THUE-01')).toMatchObject({ suggested: false });

    const html = (await http().get(`/sale/dossier/units/${unit.id}/print?codes=CTS-K-MB-02`).set('Cookie', head.cookie).expect(200).expect('Content-Type', /text\/html/).expect('Content-Security-Policy', /default-src 'none'/)).text;
    expect(html).toContain('Bên mua: TRẦN THỊ BÌNH · CCCD 001190012345 · HĐ 0205/HĐMB-CTS · VBTT 0205/VBTT');
    expect(html).toContain('Tổng 1,070,000,000 (Một tỷ không trăm bảy mươi triệu đồng) · Đã thu 415,000,000 · Đợt 2 · Đợt 1 315,000,000 · 8% 84,000,000 · Vay …………………');
    expect(html.indexOf('Phụ lục bản vẽ')).toBeGreaterThan(html.indexOf('Bên mua'));
    expect(html).toContain('alt="BV05"');
    expect(html).toContain('@page xl0{size:595.28pt 841.89pt;margin:20pt 15pt 20pt 30pt}');

    const notice = (await http().get(`/sale/dossier/units/${unit.id}/print?codes=CTS-K-MB-04`).set('Cookie', head.cookie).expect(200)).text;
    expect(notice).toContain('Thông báo đợt 2: còn phải nộp 320,000,000 đến 22/01/2027');
  });

  it('downloads the same set as Word, masks the CCCD for a seat without the right, and refuses a seat without sale rights', async () => {
    const { unit } = await setUp();
    const seller = await signInAs('nvkd', ['HOME-SAL-02']);
    const res = await http().get(`/sale/dossier/units/${unit.id}/word`).set('Cookie', seller.cookie).buffer(true).parse(binary as never).expect(200);
    expect(res.headers['content-type']).toContain('wordprocessingml');
    const files = unzipSync(new Uint8Array(res.body as Buffer));
    const pages = Object.keys(files).filter((f) => f.endsWith('.htm')).map((f) => strFromU8(files[f]!)).join('');
    expect(pages).toContain('TRẦN THỊ BÌNH');
    expect(pages).toContain('Thông báo đợt 2');
    expect(pages).not.toContain('001190012345');
    expect(pages).toContain('•••••••••345');

    const outsider = await signInAs('admin4', ['HOME-ADM-04']);
    await http().get(`/sale/dossier/units/${unit.id}`).set('Cookie', outsider.cookie).expect(403);
  });

  it('reports what a unit with no buyer lacks, picks templates by building, and prints many units as one file', async () => {
    const { head, unit, bare, other } = await setUp();
    const info = (await http().get(`/sale/dossier/units/${bare.id}`).set('Cookie', head.cookie).expect(200)).body;
    const mb02 = info.templates.find((t: { code: string }) => t.code === 'CTS-K-MB-02');
    expect(mb02.missing.map((m: { label: string }) => m.label)).toEqual(expect.arrayContaining(['Họ tên khách hàng', 'Số CCCD', 'Số HĐ mua bán', 'Tổng giá trị hợp đồng', 'Bản vẽ căn hộ']));
    expect(info.templates.find((t: { code: string }) => t.code.startsWith('CTS-K-SH-')).code).toBe('CTS-K-SH-901');

    const d = (await http().get(`/sale/dossier/units/${other.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect(d.templates.map((t: { code: string }) => t.code)).toEqual(['TNS-D-MB-02']);

    const plan = (await http().get(`/sale/dossier/batch?units=${unit.id},${other.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect(plan.kinds.map((k: { key: string }) => k.key).sort()).toEqual(['MB-02', 'MB-04']);
    expect(plan.units.map((u: { code: string; documents: number }) => [u.code, u.documents])).toEqual([['CTS-K-0205', 3], ['TNS-D-0101', 1]]);

    const html = (await http().get(`/sale/dossier/batch/print?units=${unit.id},${other.id}&keys=MB-02`).set('Cookie', head.cookie).expect(200)).text;
    expect(html).toContain('Căn CTS-K-0205 · Hợp đồng mua bán căn hộ');
    expect(html).toContain('Căn TNS-D-0101 · Hợp đồng mua bán căn hộ');
    expect(html).not.toContain('Thông báo đợt');

    const word = await http().get(`/sale/dossier/batch/word?units=${unit.id},${other.id}&keys=MB-02`).set('Cookie', head.cookie).buffer(true).parse(binary as never).expect(200);
    const doc = strFromU8(unzipSync(new Uint8Array(word.body as Buffer))['word/document.xml']!);
    // One Word section per unit: page numbers restart for each.
    expect(doc.match(/<w:pgNumType w:start="1"\/>/g)).toHaveLength(2);
    await http().get(`/sale/dossier/batch?units=not-a-unit`).set('Cookie', head.cookie).expect(400);
  });
});
