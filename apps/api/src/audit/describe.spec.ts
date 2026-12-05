import { describe as words } from './describe';

describe('audit log in words', () => {
  it('names the action and the record kind, never the path or an id', () => {
    expect(words('POST', '/finance/spends/0b6f3c2e-1111-4222-8333-944455556666/approve')).toBe('Duyệt · Đề nghị chi');
    expect(words('POST', '/sale/bookings')).toBe('Tạo · Giữ chỗ');
    expect(words('PATCH', '/ops/cycles/2026-Q3/readings/0b6f3c2e-1111-4222-8333-944455556666')).toBe('Sửa · BSC, KPI');
    expect(words('DELETE', '/position-holders/0b6f3c2e-1111-4222-8333-944455556666')).toBe('Xoá · Người giữ vị trí');
    expect(words('POST', '/auth/login')).toBe('Đăng nhập');
    expect(words('GET', '/staff/0b6f3c2e-1111-4222-8333-944455556666')).toBe('Xem · Hồ sơ nhân sự');
  });
});
