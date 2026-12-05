import { importPrices, labourCode, parseCsv } from './csv';

describe('Bắc Ninh price import', () => {
  it('reads quoted commas and names labour the G8 way', () => {
    expect(parseCsv('a,"b, c",d\n1,2,3')).toEqual([['a', 'b, c', 'd'], ['1', '2', '3']]);
    expect(labourCode('II', '3.5/7')).toBe('N2.35');
  });

  it('keeps one zone, reports bad rows and gives unmatched materials their own code', () => {
    const nc = importPrices('stt_pdf,ten_goc,nhom,bac,vung,don_vi,don_gia,trang_pdf\n1,"Nhân công 1,0/7 nhóm I",I,1.0/7,II,công,170000,3\n1,"Nhân công 1,0/7 nhóm I",I,1.0/7,III,công,170000,3\n2,Lái xe,Lái xe,1/4,III,công,295000,4\n', 'NC', { region: 'III' });
    expect(nc.rows).toEqual([expect.objectContaining({ code: 'N1.10', basePrice: 170000 })]);
    expect(nc.errors).toHaveLength(1);
    expect(nc.skipped).toBe(1);
    const vl = importPrices('stt_pdf,ten_vat_tu,quy_cach,don_vi,gia_chua_vat,ben_bai_hoac_nsx,khu_vuc_tieu_de,ma_g8_de_xuat,do_chac_chan\nI.1#1,Đá dăm,(1x2)cm,m3,590000,Sông Cầu,x,A24.0008,cao\nI.1#2,Cát,Loại 1,m3,355000,Sông Cầu,x,,trung bình\n', 'VL', { period: '2026-09' });
    expect(vl.rows.map((r) => r.code)).toEqual(['A24.0008', 'BN2609-1']);
  });
});
