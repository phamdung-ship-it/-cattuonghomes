export const EMPTY = '—';

const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** Whole VND with dot thousands: 1.250.000 đ. */
export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return EMPTY;
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? `${money.format(Math.round(n))} đ` : EMPTY;
}

// Only ISO strings are parsed: `new Date('10/11/2026')` reads month first and swaps day and month.
const ISO = /^\d{4}-\d{2}-\d{2}/;

/** dd/MM/yyyy in Vietnam time, whatever zone the server or browser runs in. */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return EMPTY;
  if (typeof value === 'string' && !ISO.test(value)) return value;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EMPTY;
  return d.toLocaleDateString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
}

const short = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

/** For stat cards, where a full amount does not fit: 105,97 tỷ · 13,8 triệu · 950.000 đ. */
export function formatMoneyShort(value: number | null | undefined): string {
  if (value === null || value === undefined) return EMPTY;
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${short.format(value / 1e9)} tỷ`;
  if (abs >= 1e6) return `${short.format(value / 1e6)} triệu`;
  return formatMoney(value);
}

/** «m3», «M2» as imported from Excel shown as m³, m², the way every screen writes area and volume. */
export function formatUnit(unit: string | null | undefined): string {
  return (unit ?? '').replace(/\b([mM])([23])\b/g, (_, _m: string, p: string) => `m${p === '2' ? '²' : '³'}`);
}

/** dd/MM/yyyy HH:mm in Vietnam time. */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return EMPTY;
  if (typeof value === 'string' && !ISO.test(value)) return value;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EMPTY;
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
}

const vnDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const dayGap = (a: Date, b: Date) => Math.round((Date.parse(vnDay(a)) - Date.parse(vnDay(b))) / 86_400_000);

/** How long ago something happened: «vừa xong», «25 phút trước», «hôm qua 14:05», «3 ngày trước», then the date. */
export function formatAgo(value: Date | string | null | undefined, now = new Date()): string {
  if (!value) return EMPTY;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EMPTY;
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  const days = dayGap(now, d);
  if (minutes < 1) return 'vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  if (days === 0) return `${Math.floor(minutes / 60)} giờ trước`;
  if (days === 1) return `hôm qua ${d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}`;
  if (days < 7) return `${days} ngày trước`;
  return formatDate(d);
}

/** A due day against today: «hôm nay», «ngày mai», «còn 5 ngày», «quá 2 ngày», then the date beyond a month. */
export function formatDue(value: Date | string | null | undefined, now = new Date()): string {
  if (!value) return EMPTY;
  const d = typeof value === 'string' ? new Date(ISO.test(value) && value.length === 10 ? `${value}T00:00:00+07:00` : value) : value;
  if (Number.isNaN(d.getTime())) return EMPTY;
  const days = dayGap(d, now);
  if (days === 0) return 'hôm nay';
  if (days === 1) return 'ngày mai';
  if (days === -1) return 'hôm qua';
  if (days < 0) return days >= -30 ? `quá ${-days} ngày` : formatDate(d);
  return days <= 30 ? `còn ${days} ngày` : formatDate(d);
}
