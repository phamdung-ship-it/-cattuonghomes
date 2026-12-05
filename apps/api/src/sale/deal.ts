import { addDays, daysBetween } from '../schedule/plan';

/** Whole đồng, rounded half up. */
const pct = (base: bigint, percent: number) => (base * BigInt(Math.round(percent * 1000)) + 50_000n) / 100_000n;

export interface PolicyLike { id: string; kind: string; percent: number | null; amount: number | null }

/** Price of a deal before VAT: list price less the policy discounts and the extra discount asked for. */
export function dealPrice(base: bigint, policies: PolicyLike[], extra: bigint) {
  const policy = policies.filter((p) => p.kind === 'DISCOUNT').reduce((s, p) => s + (p.amount !== null ? BigInt(p.amount) : pct(base, p.percent ?? 0)), 0n);
  const net = base - policy - extra;
  if (net <= 0n) throw new Error('Chiết khấu vượt giá bán.');
  return { policy, net, extraPercent: base > 0n ? Number((extra * 100_000n) / base) / 1000 : 0 };
}

export const withVat = (net: bigint, vatRate: number) => net + pct(net, vatRate);

/**
 * After VAT of a deal: the price list's own rounded figure while nothing is discounted (the Khối's table rounds it to
 * the thousand, so net + VAT would differ by a few hundred đồng), else net + VAT.
 */
export const afterVat = (net: bigint, base: bigint, vatRate: number, listTotal: bigint | null) => (listTotal !== null && net === base ? listTotal : withVat(net, vatRate));

/**
 * `dueOn` pins a step to a date (their steps tied to an event: hand-over, the certificate); otherwise `days` after signing.
 * A `maint` step is the Khối's own row for the maintenance fee, outside the total and due with the step before it.
 */
export interface PlanStep { title: string; percent: number; days: number | null; dueOn?: string | null; maint?: boolean; amount?: number | null; event?: string | null }

/**
 * The installments of a contract from its payment plan: each step a share of the total with VAT, due `days` after
 * signing. The deposit already paid counts toward the first steps, and the last share step takes the rounding.
 */
export function schedule(total: bigint, plan: PlanStep[], signedOn: string, maintFee = 0n) {
  let left = total;
  // A row by amount (their policy) is taken first; the percent rows share what is left of the total.
  const base = total - plan.reduce((t, s) => t + (s.maint || !s.amount ? 0n : BigInt(s.amount)), 0n);
  const last = plan.findLastIndex((s) => !s.maint && !s.amount);
  const rows: { no: number; title: string; percent: number | null; amount: bigint; dueOn: string }[] = [];
  plan.forEach((s, i) => {
    if (s.maint) {
      if (maintFee > 0n) rows.push({ no: rows.length + 1, title: s.title, percent: null, amount: maintFee, dueOn: s.dueOn ?? rows.at(-1)?.dueOn ?? addDays(signedOn, s.days ?? 0) });
      return;
    }
    const amount = s.amount ? BigInt(s.amount) : i === last ? left - plan.slice(i + 1).reduce((t, x) => t + (x.maint || !x.amount ? 0n : BigInt(x.amount)), 0n) : pct(base, s.percent);
    left -= amount;
    rows.push({ no: rows.length + 1, title: s.title, percent: s.amount ? null : s.percent, amount, dueOn: s.dueOn ?? addDays(signedOn, s.days ?? 0) });
  });
  return rows;
}

export interface Paid { amount: bigint; paidOn: string }

/**
 * Điều 13: a buyer late more than `grace` days is fined at `rate` % a day on what was late, counted from the due day.
 * Each payment made late carries the fine for its own days; what is still owed runs to `today`.
 */
export function lateFee(amount: bigint, dueOn: string, paid: Paid[], today: string, rate: number, grace: number) {
  let fee = 0n;
  let owed = amount;
  const r = BigInt(Math.round(rate * 1000));
  for (const p of [...paid].sort((a, b) => a.paidOn.localeCompare(b.paidOn))) {
    const late = daysBetween(dueOn, p.paidOn);
    if (late > grace) fee += (p.amount * r * BigInt(late)) / 100_000n;
    owed -= p.amount;
  }
  const late = daysBetween(dueOn, today);
  if (owed > 0n && late > grace) fee += (owed * r * BigInt(late)) / 100_000n;
  return fee;
}

/** BR-KD-79: the first 90 days late of the whole contract carry no interest. */
export const LATE_FREE_DAYS = 90;

export interface LateRow { id: string; amount: bigint; dueOn: string; paid: Paid[] }

/**
 * BR-KD-79, Khối HĐMB: time is cut at every past due date and every late payment; in each span the late balance is what
 * all rows already due still owe, counted once a day. The contract's first 90 late days are free, then each span pays
 * ROUND(balance × days × rate / 100 / 365), booked on the latest row due before it. No rate gives `total: null`
 * («Chưa đủ thông tin tính lãi»), never 0; the days still run so the free days can be followed.
 */
export function lateInterest(rows: LateRow[], ratePerYear: number | null, today: string) {
  const dues = rows.filter((r) => r.dueOn < today);
  const owe = (r: LateRow, d: string) => r.amount - r.paid.filter((p) => p.paidOn <= d).reduce((t, p) => t + p.amount, 0n);
  const points = [...new Set([...dues.map((r) => r.dueOn), ...dues.flatMap((r) => r.paid.filter((p) => p.paidOn > r.dueOn && p.paidOn < today).map((p) => p.paidOn))])].sort();
  const perRow = new Map<string, bigint>();
  let used = 0, lateDays = 0, paidDays = 0, total = 0n;
  points.forEach((d, n) => {
    const end = points[n + 1] ?? today;
    const open = dues.filter((r) => r.dueOn <= d);
    const balance = open.reduce((t, r) => t + (owe(r, d) > 0n ? owe(r, d) : 0n), 0n);
    if (balance <= 0n || end <= d) return;
    const days = daysBetween(d, end), free = Math.min(days, LATE_FREE_DAYS - used), charged = days - free;
    used += free; lateDays += days; paidDays += charged;
    if (ratePerYear === null) return;
    // ROUND half up on whole đồng; the rate is kept to 3 decimals.
    const late = (balance * BigInt(charged) * BigInt(Math.round(ratePerYear * 1000)) * 2n + 100n * 1000n * 365n) / (2n * 100n * 1000n * 365n);
    const owner = open.reduce((a, r) => (r.dueOn >= a.dueOn ? r : a)).id;
    perRow.set(owner, (perRow.get(owner) ?? 0n) + late);
    total += late;
  });
  return { perRow, total: ratePerYear === null ? null : total, rate: ratePerYear, lateDays, freeUsed: used, freeLeft: LATE_FREE_DAYS - used, paidDays };
}

/** Days past due of what is still owed, 0 when nothing is owed or not yet due. */
export const daysLate = (dueOn: string, owed: bigint, today: string) => (owed > 0n ? Math.max(0, daysBetween(dueOn, today)) : 0);

/** QT-KD-03 step 3 and BC-M-02 «tuổi nợ»: the band a late installment sits in. */
export function agingBand(days: number): '' | '1-10' | '11-30' | '31-90' | '>90' {
  if (days <= 0) return '';
  if (days <= 10) return '1-10';
  if (days <= 30) return '11-30';
  if (days <= 90) return '31-90';
  return '>90';
}

export const money = (v: bigint | number) => `${BigInt(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đồng`;

/** Fills `{{key}}` from the values; an unknown key stays visible so nobody signs a contract with a hole in it. */
export const render = (body: string, values: Record<string, string>) => body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (all, key: string) => values[key] ?? all);

export const PLACEHOLDERS: [key: string, label: string][] = [
  ['so_hop_dong', 'Số hợp đồng'], ['ngay_ky', 'Ngày ký'], ['ten_khach', 'Tên khách hàng'], ['cccd', 'CCCD / mã số thuế'], ['ngay_cap', 'Ngày cấp'], ['noi_cap', 'Nơi cấp'],
  ['dia_chi', 'Địa chỉ'], ['dien_thoai', 'Điện thoại'], ['du_an', 'Dự án'], ['ma_can', 'Mã căn / lô'], ['loai', 'Loại sản phẩm'], ['dien_tich', 'Diện tích'],
  ['gia_ban', 'Giá bán trước thuế'], ['chiet_khau', 'Chiết khấu'], ['thue_vat', 'Thuế GTGT'], ['tong_gia', 'Tổng giá trị'], ['tien_coc', 'Tiền đặt cọc'],
  ['tien_do_thanh_toan', 'Tiến độ thanh toán'], ['phat_cham', 'Phạt chậm thanh toán'], ['qua_tang', 'Quà tặng'],
];

/** First install only: Pháp chế replaces these with the Khối's issued templates. */
export const DEFAULT_TEMPLATES: { kind: 'DEPOSIT' | 'SPA' | 'APPENDIX'; name: string; body: string }[] = [
  {
    kind: 'DEPOSIT', name: 'Thỏa thuận đặt cọc',
    body: `THỎA THUẬN ĐẶT CỌC\n\nBên nhận đặt cọc: Chủ đầu tư dự án {{du_an}}.\nBên đặt cọc: {{ten_khach}}, CCCD/MST {{cccd}} cấp ngày {{ngay_cap}} tại {{noi_cap}}; địa chỉ {{dia_chi}}; điện thoại {{dien_thoai}}.\n\nĐiều 1. Sản phẩm: {{loai}} mã {{ma_can}}, diện tích {{dien_tich}}.\nĐiều 2. Giá bán trước thuế {{gia_ban}}; chiết khấu {{chiet_khau}}; thuế GTGT {{thue_vat}}; tổng giá trị {{tong_gia}}.\nĐiều 3. Tiền đặt cọc {{tien_coc}}, được trừ vào đợt thanh toán đầu tiên khi ký hợp đồng mua bán.\nĐiều 4. Quà tặng: {{qua_tang}}.\n`,
  },
  {
    kind: 'SPA', name: 'Hợp đồng mua bán',
    body: `HỢP ĐỒNG MUA BÁN\nSố: {{so_hop_dong}}\nNgày ký: {{ngay_ky}}\n\nBên bán: Chủ đầu tư dự án {{du_an}}.\nBên mua: {{ten_khach}}, CCCD/MST {{cccd}} cấp ngày {{ngay_cap}} tại {{noi_cap}}; địa chỉ {{dia_chi}}; điện thoại {{dien_thoai}}.\n\nĐiều 1. Sản phẩm: {{loai}} mã {{ma_can}}, diện tích {{dien_tich}}.\nĐiều 2. Giá bán trước thuế {{gia_ban}}; chiết khấu {{chiet_khau}}; thuế GTGT {{thue_vat}}; tổng giá trị hợp đồng {{tong_gia}}.\nĐiều 3. Tiến độ thanh toán:\n{{tien_do_thanh_toan}}\nĐiều 4. Chậm thanh toán: {{phat_cham}}.\nĐiều 5. Quà tặng: {{qua_tang}}.\n`,
  },
  { kind: 'APPENDIX', name: 'Phụ lục hợp đồng', body: `PHỤ LỤC HỢP ĐỒNG MUA BÁN SỐ {{so_hop_dong}}\n\nBên mua: {{ten_khach}}. Sản phẩm: {{ma_can}}.\n\nNội dung sửa đổi, bổ sung:\n` },
];

export const vnDate = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
