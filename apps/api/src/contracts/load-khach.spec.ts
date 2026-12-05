import { normNumber, partyText, safeNote } from '../../scripts/load-khach-contracts';

describe('loading the Khối project app contracts', () => {
  it('matches contract numbers regardless of case, accents and punctuation', () => {
    expect(normNumber('25/2025/HĐTV/ĐHP-Homes')).toBe(normNumber('25/2025/HĐTV/ĐHP-HOMES'));
    expect(normNumber('2608/HĐ-TT')).not.toBe(normNumber('2608/2022/HĐ-TT'));
  });

  it('keeps a free-text party only when it names an organisation', () => {
    expect(partyText('CÔNG TY TNHH XÂY LẮP CÁT TƯỜNG')).toBe('CÔNG TY TNHH XÂY LẮP CÁT TƯỜNG');
    expect(partyText('Liên danh Đại Hưng Phát – Thành Đông')).not.toBe('');
    expect(partyText('NGUYỄN VĂN AN')).toBe('');
    expect(partyText(null)).toBe('');
  });

  it('drops notes that carry an ID, phone or e-mail', () => {
    expect(safeNote('theo hóa đơn GTGT trang 1 của hồ sơ')).toBe('theo hóa đơn GTGT trang 1 của hồ sơ');
    expect(safeNote('liên hệ 0912345678')).toBe('');
    expect(safeNote('CCCD 001203004005')).toBe('');
  });
});
