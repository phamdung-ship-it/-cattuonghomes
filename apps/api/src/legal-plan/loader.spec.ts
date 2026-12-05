import { cleanAgency, cleanBasis, NAMES_PERSON } from '../../scripts/load-khach-legal';

describe('customer legal loader', () => {
  it('prints agency and law codes the way the customer screens do', () => {
    expect(cleanAgency('Thẩm định CQ-TPBN-SXD; CQ-X-Y', new Map([['CQ-TPBN-SXD', 'Sở Xây dựng']]))).toBe('Thẩm định Sở Xây dựng; cơ quan có thẩm quyền');
    expect(cleanBasis('VBPL-ND-192-2025 Đ10, k5; VBPL-LUAT-31-2024 (sđ VBPL-NQ-201-2025-QH15)')).toBe('Nghị định 192/2025/NĐ-CP Điều 10, khoản 5; Luật số 31/2024 (sửa đổi bởi Nghị quyết 201/2025/QH15)');
  });

  it('spots a person named in the text', () => {
    expect(NAMES_PERSON.test('Biên bản kiểm đếm hộ ông Nguyễn Văn A')).toBe(true);
    expect(NAMES_PERSON.test('Bà Trần Thị B ký nhận')).toBe(true);
    expect(NAMES_PERSON.test('Không có ông bà nào; thông báo thu hồi đất')).toBe(false);
  });
});
