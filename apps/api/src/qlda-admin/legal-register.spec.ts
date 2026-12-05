import { draw, lawNumbers, sampleSize } from './legal-register.controller';

describe('contract sample and law citations', () => {
  it('draws the same sample from the same seed and sizes it by the population', () => {
    const rows = Array.from({ length: 40 }, (_, i) => i);
    expect(draw(rows, 7, 42)).toEqual(draw(rows, 7, 42));
    expect(new Set(draw(rows, 7, 42)).size).toBe(7);
    expect([sampleSize(3), sampleSize(10), sampleSize(40), sampleSize(400)]).toEqual([3, 5, 7, 20]);
  });
  it('reads law numbers out of a basis text', () => {
    expect(lawNumbers('Điều 5 Nghị định 217/2026/NĐ-CP; Thông tư 05/2024/TT-BXD và Luật 24/2026/QH16')).toEqual(['217/2026/NĐ-CP', '05/2024/TT-BXD', '24/2026/QH16']);
  });
});
