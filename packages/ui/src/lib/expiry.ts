const VN = { timeZone: 'Asia/Ho_Chi_Minh' } as const;

/** «yyyy-mm-dd» of today in Vietnam, whatever the browser's own zone. */
export const vnToday = () => new Date().toLocaleDateString('en-CA', VN);

/**
 * The Vietnam day a cell's end date falls on, or '' when it holds none («Không thời hạn», blank): a record without an
 * end date is valid. Reads a Date, an ISO day or moment, and the «dd/mm/yyyy» lists already show.
 */
export function dayOf(v: unknown): string {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toLocaleDateString('en-CA', VN);
  const s = typeof v === 'string' ? v.trim() : '';
  // A moment («2026-12-01T17:00:00Z») is midnight of the next day in Vietnam.
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return dayOf(new Date(s));
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(s);
  if (iso) return iso[0];
  const vn = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  return vn ? `${vn[3]}-${vn[2]}-${vn[1]}` : '';
}

/** Past its end date: the end date itself is still a valid day. */
export const isExpired = (v: unknown, today = vnToday()) => {
  const day = dayOf(v);
  return day !== '' && day < today;
};
