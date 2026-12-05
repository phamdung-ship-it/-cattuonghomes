import { companyKey, investorLevel } from './investor-level';

describe('investor-level contracts of the group register', () => {
  it('knows a company by its short and its full name', () => {
    expect(companyKey('Công ty CP TM và ĐTPT Thống Nhất')).toBe(companyKey('CÔNG TY CỔ PHẦN THƯƠNG MẠI VÀ ĐẦU TƯ PHÁT TRIỂN THỐNG NHẤT'));
    expect(companyKey('Công ty CP Cát Tường (trước là Công ty TNHH Cát Tường)')).toBe(companyKey('Công ty CP Cát Tường'));
    expect(companyKey('Công ty TNHH Xây lắp Cát Tường')).not.toBe(companyKey('Công ty CP Cát Tường'));
  });

  it('goes by party A, whatever tier the register wrote, and by the tier when party A says nothing', () => {
    const c = (id: number, tier: string, partyA: string) => ({ id, tier, partyA });
    const list = [c(1, 'A_B', 'CÔNG TY CP CÁT TƯỜNG'), c(2, 'B1_B2', 'Công ty cổ phần Cát Tường'), c(3, 'B1_B2', 'Công ty TNHH Xây lắp Cát Tường'), c(4, 'A_B', '')];
    const at = (names: (string | null)[]) => { const r = investorLevel(list, names); return [r.named, r.own.map((x) => x.id)]; };
    expect(at(['Công ty CP Cát Tường', null])).toEqual([true, [1, 2]]);
    expect(at([null])).toEqual([false, [1, 4]]);
  });
});
