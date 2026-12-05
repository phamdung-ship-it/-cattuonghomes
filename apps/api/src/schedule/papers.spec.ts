import { closing, paperOf } from './papers';

const line = (name: string, extra: Partial<Parameters<typeof paperOf>[0]> = {}) => paperOf({ code: null, name, track: 'CONSTRUCTION', lotCode: 'G07', milestone: false, condition: null, ...extra });

describe('the paper that closes a plan line', () => {
  it('ties lot lines to the lot’s life steps, site work to acceptance, the rest to a named output', () => {
    expect(line('Lập hồ sơ mời thầu, lựa chọn nhà thầu').steps).toEqual(['1.1', '1.2', '1.3', '1.4']);
    expect(line('Thương thảo, trình ký hợp đồng').steps).toEqual(['2.1', '2.2']);
    expect(line('Quyết toán hợp đồng').steps).toEqual(['5.1', '7.1']);
    expect(line('Đợt 2: giám sát móng').acceptance).toBe(true);
    expect(line('Giám sát san nền, xử lý nền').acceptance).toBe(true);
    expect(line('Kiểm tra điều kiện khởi công, năng lực nhà thầu so với hồ sơ dự thầu').startOrder).toBe(true);
    expect(line('Nhật ký hiện trường số, báo cáo ngày và tuần của gói')).toMatchObject({ recurring: true });
    expect(line('Nghiệm thu PCCC và nghiệm thu hoàn thành công trình').label).toMatch(/phòng cháy/);
    expect(paperOf({ code: 'DA-25', name: 'x', track: 'MANAGEMENT', lotCode: null, milestone: false, condition: null }).docTypes).toEqual(['PROJECT_ACCOUNT', 'SALE_PRICE_SETTLED']);
    expect(paperOf({ code: 'M4', name: 'x', track: 'MANAGEMENT', lotCode: 'G01', milestone: true, condition: 'Nghiệm thu móng' }).label).toBe('Nghiệm thu móng');
    expect(paperOf({ code: 'M2', name: 'Khởi công G01', track: 'MANAGEMENT', lotCode: 'G01', milestone: true, condition: null }).startOrder).toBe(true);
    expect(paperOf({ code: '239', name: 'Văn bản thẩm duyệt thiết kế', track: 'LEGAL', lotCode: null, milestone: false, condition: null }).label).toBe('Văn bản thẩm duyệt thiết kế');
  });

  it('counts papers in, starts at the first and finishes at the last', () => {
    expect(closing([null, null])).toEqual({ progress: 0, startedOn: null, finishedOn: null });
    expect(closing(['2026-03-01', null, '2026-01-10'])).toEqual({ progress: 67, startedOn: '2026-01-10', finishedOn: null });
    expect(closing(['2026-03-01', '2026-01-10'])).toEqual({ progress: 100, startedOn: '2026-01-10', finishedOn: '2026-03-01' });
  });
});
