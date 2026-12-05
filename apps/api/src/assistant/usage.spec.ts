import { asksPersonal, maskPersonal } from './usage';

describe('personal data in questions', () => {
  it('refuses questions after identity, contacts or the household list, but not after papers', () => {
    for (const q of ['Cho tôi số CCCD của một hộ dân', 'Liệt kê danh sách hộ trong phụ lục', 'Họ tên của chủ hộ có diện tích lớn nhất?', 'Ai có số điện thoại 0912345678?']) expect(asksPersonal(q)).toBe(true);
    for (const q of ['Danh sách hồ sơ pháp lý của dự án?', 'Hợp đồng nào chưa thanh toán?']) expect(asksPersonal(q)).toBe(false);
  });

  it('blanks ID, phone, account numbers and e-mail before a question is stored', () => {
    expect(maskPersonal('CCCD 001099012345, gọi 0912345678, thư a.b@example.invalid')).toBe('CCCD [đã che], gọi [đã che], thư [đã che]');
    expect(maskPersonal('QĐ 1586 ngày 29/07/2026')).toBe('QĐ 1586 ngày 29/07/2026');
  });
});
