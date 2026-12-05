import { describe, expect, it } from 'vitest';
import { leavesOf, ownerOf } from './assignments';

const F = (id: string, parentId: string | null, code: string | null, name: string, adds: string | null = null) => ({ id, parentId, code, name, adds });
const folders = [
  F('in', null, '00', 'Hộp nạp'),
  F('01', null, '01', 'Pháp lý dự án'), F('013', '01', '01.3', 'Kết thúc'), F('01304', '013', '01.3.04', 'Giấy chứng nhận'), F('01303', '013', '01.3.03', 'Quyết toán'),
  F('04', null, '04', 'Xây dựng', 'work'), F('w', '04', '04.1', 'CT-01'), F('cx', 'w', null, 'Chi phí xây dựng', 'lot'), F('g', 'cx', null, 'G01'),
  F('g1', 'g', '01', 'Pháp lý nội bộ'), F('g5', 'g', '05', 'Hợp đồng và phụ lục'),
  F('05', null, '05', 'Tư vấn', null), F('051', '05', '05.1', 'Chi phí tư vấn', 'job'),
];

describe('dossier assignments', () => {
  const leaves = leavesOf(folders, new Map([['01303', 2]]));
  const by = (id: string) => leaves.find((l) => l.id === id)!;

  it('lists the folders papers go into, inbox left out, lot sub-folders under the coded folder above', () => {
    expect(leaves.map((l) => l.id).sort()).toEqual(['01303', '01304', '051', 'g1', 'g5']);
    expect(by('g1')).toMatchObject({ code: '04.1', inside: true, files: 0 });
    expect(by('01303').files).toBe(2);
    expect(by('051').container).toBe(true);
  });

  it('gives each folder to the assignment naming it most closely', () => {
    const plan = [{ codes: ['01'], names: [] }, { codes: ['01.3.04'], names: [] }, { codes: [], names: ['Pháp lý nội bộ'] }, { codes: ['04'], names: [] }];
    expect(ownerOf(by('01303'), plan)).toBe(0);
    expect(ownerOf(by('01304'), plan)).toBe(1);
    expect(ownerOf(by('g1'), plan)).toBe(2);
    expect(ownerOf(by('g5'), plan)).toBe(3);
    expect(ownerOf(by('051'), plan)).toBe(-1);
  });
});
