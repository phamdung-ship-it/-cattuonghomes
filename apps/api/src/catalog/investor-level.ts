/** «Công ty CP TM và ĐTPT Thống Nhất» and «CÔNG TY CỔ PHẦN THƯƠNG MẠI VÀ ĐẦU TƯ PHÁT TRIỂN THỐNG NHẤT» are one company. */
const SHORT: Record<string, string> = { cp: 'co phan', ctcp: 'cong ty co phan', tm: 'thuong mai', dtpt: 'dau tu phat trien', dt: 'dau tu', xd: 'xay dung', tv: 'tu van', cty: 'cong ty' };

export const companyKey = (name: string) =>
  name.replace(/\(.*?\)/g, ' ').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => SHORT[w] ?? w).join(' ');

/**
 * The group register's contracts at investor level, as the Khối's own app counts them: party A is the project's investor.
 * A contract is handed down from the one above it, so only this level adds up to the project. Where no party A in the register
 * is the investor (not recorded, or written another way) the register's own tier A-B stands in.
 */
export function investorLevel<T extends { tier: string; partyA: string }>(contracts: T[], investors: (string | null | undefined)[]): { own: T[]; named: boolean } {
  const keys = new Set(investors.flatMap((n) => (n ? [companyKey(n)] : [])));
  const own = contracts.filter((c) => c.partyA && keys.has(companyKey(c.partyA)));
  return own.length ? { own, named: true } : { own: contracts.filter((c) => c.tier === 'A_B'), named: false };
}
