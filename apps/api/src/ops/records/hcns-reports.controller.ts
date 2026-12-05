import { BadRequestException, Controller, ForbiddenException, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../../auth/auth.guard';
import { vnDay } from '../../positions/positions';
import { PrismaService } from '../../prisma.service';
import { day } from '../../schedule/schedule.service';
import { CONTRACT_KIND } from '../staff.controller';

type Data = Record<string, unknown>;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const OFFICE = ['ops.assets', 'ops.assets.view', 'ops.staff'] as const;
const HR = ['ops.staff', 'ops.payroll', 'ops.payroll.view'] as const;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monthsBack = (m: string, n: number) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 - (n - 1 - i), 1));
  return d.toISOString().slice(0, 7);
});
const num = (v: unknown) => Number(v) || 0;

/** The HCNS reports of the Khối's app drawn from data we already keep: d:HC, DB06, VPP06, HS02, HD13, CC14 and «Chất lượng dữ liệu». */
@Controller('ops-reports')
@UseGuards(AccessTokenGuard)
export class HcnsReportsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** d:HC «Tổng quan Hành chính»: what waits for the office, the month's figures, today's rooms and cars, six months of spend. */
  @Get('admin')
  async admin(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...OFFICE)) throw new ForbiddenException('Bạn không xem được tổng quan hành chính.');
    const today = vnDay(new Date());
    const m = month && MONTH.test(month) ? month : today.slice(0, 7);
    const months = monthsBack(m, 6);
    const from = new Date(`${months[0]}-01`);
    const [records, rooms, trips, mails, assets, meals, mailFees, tripCosts, todayRooms, todayTrips, book] = await Promise.all([
      this.prisma.opsRecord.groupBy({ by: ['kind', 'status'], where: { kind: { in: ['stationery_order', 'asset_request', 'event'] } }, _count: true }),
      this.prisma.roomBooking.count({ where: { status: 'REQUESTED' } }),
      this.prisma.vehicleTrip.count({ where: { state: 'REQUESTED' } }),
      this.prisma.mailItem.count({ where: { status: { in: ['WAITING', 'SENT'] } } }),
      this.prisma.asset.groupBy({ by: ['state'], _count: true }),
      this.prisma.mealDay.findMany({ where: { day: { gte: from } } }),
      this.prisma.mailItem.findMany({ where: { sentOn: { gte: from }, fee: { not: null } }, select: { sentOn: true, fee: true } }),
      this.prisma.vehicleTrip.findMany({ where: { startsAt: { gte: from }, state: 'DONE' }, select: { startsAt: true, fuelCost: true, otherCost: true } }),
      this.prisma.roomBooking.findMany({ where: { startsAt: { gte: new Date(`${today}T00:00:00+07:00`), lt: new Date(`${addDays(today, 1)}T00:00:00+07:00`) }, status: { in: ['REQUESTED', 'APPROVED', 'DONE'] } }, include: { room: { select: { name: true } } }, orderBy: { startsAt: 'asc' } }),
      this.prisma.vehicleTrip.findMany({ where: { startsAt: { lt: new Date(`${addDays(today, 1)}T00:00:00+07:00`) }, endsAt: { gte: new Date(`${today}T00:00:00+07:00`) }, state: { in: ['REQUESTED', 'ASSIGNED'] } }, include: { asset: { select: { plate: true, name: true } } }, orderBy: { startsAt: 'asc' } }),
      this.stationeryRows(today.slice(0, 4)),
    ]);
    const rec = (kind: string, status: string) => records.find((r) => r.kind === kind && r.status === status)?._count ?? 0;
    const asset = (s: string) => assets.find((a) => a.state === s)?._count ?? 0;
    const events = await this.prisma.opsRecord.findMany({ where: { kind: { in: ['event', 'event_cost'] } }, select: { kind: true, data: true, createdAt: true } });
    const people = await this.prisma.user.findMany({ where: { id: { in: [...todayRooms.map((b) => b.requesterId), ...todayTrips.map((t) => t.requesterId)] } }, select: { id: true, fullName: true } });
    const who = new Map(people.map((u) => [u.id, u.fullName]));
    const inMonth = (d: Date, mm: string) => vnDay(d).startsWith(mm);
    return {
      month: m,
      todo: [
        { label: 'Đơn đặt VPP chờ cấp phát', count: rec('stationery_order', 'APPROVED'), href: '/hcns/dat-vpp-thang' },
        { label: 'Đơn xin cấp tài sản chờ cấp', count: rec('asset_request', 'APPROVED'), href: '/hcns/xin-cap-tai-san' },
        { label: 'Phòng họp chờ duyệt', count: rooms, href: '/phong-hop' },
        { label: 'Lịch xe chờ duyệt', count: trips, href: '/tai-san?tab=trips' },
        { label: 'Thư chờ gửi / đang chuyển', count: mails, href: '/chuyen-phat-nhanh' },
        { label: 'Tài sản đang sửa chữa', count: asset('REPAIR'), href: '/tai-san' },
      ],
      kpis: [
        { label: 'Tài sản đang sử dụng', value: asset('IN_USE'), unit: `/ ${assets.filter((a) => a.state !== 'DISPOSED').reduce((s, a) => s + a._count, 0)} tài sản`, href: '/tai-san' },
        { label: 'VPP vượt định mức', value: book.filter((r) => r.over).length, unit: 'mặt hàng', href: '/so-kho-vpp' },
        { label: 'Suất ăn thực tế tháng', value: meals.filter((d) => inMonth(d.day, m)).reduce((s, d) => s + d.served, 0), unit: 'suất', href: '/suat-an?tab=thu-chi' },
        { label: 'Sự kiện trong năm', value: events.filter((e) => e.kind === 'event' && String((e.data as Data).at ?? '').startsWith(m.slice(0, 4))).length, unit: 'sự kiện', href: '/hcns/su-kien' },
      ],
      today: [
        ...todayRooms.map((b) => ({ at: b.startsAt, end: b.endsAt, kind: 'Phòng họp', what: b.purpose, where: b.room.name, who: who.get(b.requesterId) ?? '', status: b.status })),
        ...todayTrips.map((t) => ({ at: t.startsAt, end: t.endsAt, kind: 'Xe', what: `${t.purpose} · ${t.destination}`, where: t.asset?.plate || t.asset?.name || '', who: who.get(t.requesterId) ?? '', status: t.state })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime()),
      costs: months.map((mm) => ({
        month: mm,
        meals: meals.filter((d) => inMonth(d.day, mm)).reduce((s, d) => s + d.served * num(d.unitPrice), 0),
        mail: mailFees.filter((x) => inMonth(x.sentOn, mm)).reduce((s, x) => s + num(x.fee), 0),
        vehicles: tripCosts.filter((x) => inMonth(x.startsAt, mm)).reduce((s, x) => s + num(x.fuelCost) + num(x.otherCost), 0),
        events: events.filter((e) => e.kind === 'event_cost' && inMonth(e.createdAt, mm)).reduce((s, e) => s + num((e.data as Data).actualTotal), 0),
      })),
    };
  }

  /** DB06, the office side: requests waiting on a step, cars due for service, events past their day still open. */
  @Get('alerts')
  async alerts(@Req() req: AuthedRequest) {
    if (!can(req.auth, ...OFFICE, ...HR)) throw new ForbiddenException('Bạn không xem được cảnh báo.');
    const today = vnDay(new Date());
    const soon = addDays(today, 30);
    const out: { group: string; title: string; detail: string; due: string | null; href: string }[] = [];
    if (can(req.auth, ...OFFICE)) {
      const [docs, cars] = await Promise.all([
        this.prisma.opsRecord.findMany({ where: { OR: [{ kind: { in: ['stationery_order', 'asset_request', 'event'] }, status: 'APPROVED' }, { kind: 'decision', status: 'PENDING' }] } }),
        this.prisma.asset.findMany({ where: { nextServiceOn: { lte: new Date(soon) }, state: { notIn: ['DISPOSED', 'LOST'] } }, select: { code: true, name: true, plate: true, nextServiceOn: true } }),
      ]);
      for (const d of docs) {
        const data = d.data as Data;
        if (d.kind === 'stationery_order') out.push({ group: 'Khác', title: `Đơn đặt VPP ${d.code} chờ cấp phát`, detail: `Tháng ${String(data.month ?? '')}`, due: null, href: `/hcns/dat-vpp-thang?q=${d.code}` });
        if (d.kind === 'asset_request') out.push({ group: 'Xe – tài sản', title: `Đơn xin cấp tài sản ${d.code} chờ cấp`, detail: String(data.reason ?? ''), due: (data.needOn as string) ?? null, href: `/hcns/xin-cap-tai-san?q=${d.code}` });
        if (d.kind === 'event' && String(data.at ?? '').slice(0, 10) < today) out.push({ group: 'Khác', title: `Sự kiện ${d.code} đã qua, chưa đóng`, detail: String(data.name ?? ''), due: String(data.at ?? '').slice(0, 10), href: `/hcns/su-kien?q=${d.code}` });
        if (d.kind === 'decision') out.push({ group: 'Nhân sự', title: `Quyết định ${d.code} đang chờ duyệt`, detail: String(data.kind ?? ''), due: (data.fromOn as string) ?? null, href: `/hcns/quyet-dinh?q=${d.code}` });
      }
      for (const c of cars) out.push({ group: 'Xe – tài sản', title: `${c.plate || c.name}: đến hạn đăng kiểm / bảo dưỡng`, detail: c.code, due: day(c.nextServiceOn), href: '/tai-san?loc=bao-duong' });
    }
    return { today, items: out };
  }

  /** VPP06 «Sổ kho & định mức VPP»: each item's year norm against what the departments ordered and were issued. */
  @Get('stationery')
  async stationery(@Query('year') year: string | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...OFFICE)) throw new ForbiddenException('Bạn không xem được sổ kho văn phòng phẩm.');
    const y = /^\d{4}$/.test(year ?? '') ? year! : vnDay(new Date()).slice(0, 4);
    return { year: y, rows: await this.stationeryRows(y) };
  }

  /** HS02 «Sổ quản lý lao động»: one line per person with the details the labour book asks for. Personal data: HR only. */
  @Get('labour-book')
  async labourBook(@Req() req: AuthedRequest) {
    if (!can(req.auth, 'ops.staff', 'ops.staff.view')) throw new ForbiddenException('Sổ quản lý lao động chỉ phòng nhân sự xem.');
    const today = vnDay(new Date());
    const [records, contracts, holders] = await Promise.all([
      this.prisma.employeeRecord.findMany(),
      this.prisma.labourContract.findMany({ orderBy: { startsOn: 'desc' } }),
      this.prisma.positionHolder.findMany({ include: { position: { select: { title: true, unit: { select: { name: true } } } } }, orderBy: { startsOn: 'desc' } }),
    ]);
    const ids = [...new Set([...records.map((r) => r.userId), ...holders.map((h) => h.userId)])];
    // The role test accounts («qa.…») hold seats but are nobody on the payroll.
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, NOT: { username: { startsWith: 'qa.' } } }, select: { id: true, fullName: true, employeeCode: true } });
    const rec = new Map(records.map((r) => [r.userId, r]));
    return users.map((u) => {
      const r = rec.get(u.id);
      const c = contracts.find((x) => x.userId === u.id);
      const h = holders.find((x) => x.userId === u.id && day(x.startsOn)! <= today && (!x.endsOn || day(x.endsOn)! >= today)) ?? holders.find((x) => x.userId === u.id);
      const leftOn = day(r?.leftOn ?? null);
      return {
        userId: u.id, code: u.employeeCode ?? '', name: u.fullName, gender: r?.gender ?? '', birthDate: day(r?.birthDate ?? null), idNumber: r?.idNumber ?? '', address: r?.address ?? '',
        education: r?.education ?? '', joinedOn: day(r?.joinedOn ?? null), position: h?.position.title ?? c?.position ?? '', department: h?.position.unit.name ?? '',
        contractKind: c ? CONTRACT_KIND[c.kind] : '', contractNo: c?.number ?? '', contractFrom: day(c?.startsOn ?? null), contractTo: day(c?.endsOn ?? null),
        insuranceNo: r?.socialInsuranceNo ?? '', leftOn, leaveReason: r?.leaveReason ?? '', state: leftOn && leftOn < today ? 'Đã nghỉ' : 'Đang làm',
      };
    }).sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name, 'vi'));
  }

  /** HD13 «Lịch sử làm việc của NLĐ»: seats held, contracts, grade changes, approved decisions and leaving, by date. */
  @Get('work-history')
  async workHistory(@Req() req: AuthedRequest) {
    if (!can(req.auth, 'ops.staff', 'ops.staff.view', 'ops.payroll.view')) throw new ForbiddenException('Bạn không xem được lịch sử làm việc.');
    const [holders, contracts, grades, decisions, records] = await Promise.all([
      this.prisma.positionHolder.findMany({ include: { position: { select: { title: true, unit: { select: { name: true } } } } } }),
      this.prisma.labourContract.findMany(),
      this.prisma.gradeChange.findMany(),
      this.prisma.opsRecord.findMany({ where: { kind: 'decision', status: 'APPROVED' } }),
      this.prisma.employeeRecord.findMany({ select: { userId: true, joinedOn: true, leftOn: true, leaveReason: true } }),
    ]);
    const rows: { userId: string; on: string; until: string | null; kind: string; detail: string; ref: string }[] = [
      ...records.flatMap((r) => [
        ...(r.joinedOn ? [{ userId: r.userId, on: day(r.joinedOn)!, until: null, kind: 'Vào làm', detail: '', ref: '' }] : []),
        ...(r.leftOn ? [{ userId: r.userId, on: day(r.leftOn)!, until: null, kind: 'Nghỉ việc', detail: r.leaveReason, ref: '' }] : []),
      ]),
      ...holders.map((h) => ({ userId: h.userId, on: day(h.startsOn)!, until: day(h.endsOn), kind: 'Vị trí', detail: `${h.position.title} · ${h.position.unit.name}`, ref: h.positionCode })),
      ...contracts.map((c) => ({ userId: c.userId, on: day(c.startsOn)!, until: day(c.endsOn), kind: 'Hợp đồng', detail: `${CONTRACT_KIND[c.kind]}${c.position ? ` · ${c.position}` : ''}`, ref: c.number })),
      ...grades.map((g) => ({ userId: g.userId, on: day(g.effectiveOn)!, until: null, kind: 'Bậc lương', detail: `${g.grade} bậc ${g.step}${g.reason ? ` · ${g.reason}` : ''}`, ref: g.decision })),
      ...decisions.map((d) => { const x = d.data as Data; return { userId: String(x.person), on: String(x.fromOn), until: null, kind: 'Quyết định', detail: String(x.kind ?? ''), ref: d.code }; }),
    ];
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, fullName: true, employeeCode: true } });
    const u = new Map(users.map((x) => [x.id, x]));
    return rows.filter((r) => u.has(r.userId)).map((r) => ({ ...r, name: u.get(r.userId)!.fullName, code: u.get(r.userId)!.employeeCode ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.on.localeCompare(b.on));
  }

  /** CC14 «Báo cáo tuân thủ tháng»: days with no punch and no request, unpaid leave, and the culture roll (absent, 5S breaches). */
  @Get('compliance')
  async compliance(@Query('month') month: string | undefined, @Req() req: AuthedRequest) {
    if (!can(req.auth, ...HR)) throw new ForbiddenException('Bạn không xem được báo cáo tuân thủ.');
    const m = month ?? vnDay(new Date()).slice(0, 7);
    if (!MONTH.test(m)) throw new BadRequestException('Tháng không hợp lệ.');
    const [sheets, cultures, shiftRows, punches] = await Promise.all([
      this.prisma.timesheet.findMany({ where: { month: m }, select: { userId: true, missing: true, unpaidLeave: true, worked: true } }),
      this.prisma.opsRecord.findMany({ where: { kind: 'culture' } }),
      this.prisma.opsRecord.findMany({ where: { kind: 'shift' } }),
      this.prisma.attendancePunch.findMany({ where: { day: { gte: new Date(`${m}-01`), lt: new Date(nextMonth(m)) } }, select: { userId: true, day: true, at: true, kind: true } }),
    ]);
    const timing = lateEarly(shiftRows.map((r) => r.data as Data), punches);
    const roll = new Map<string, { present: number; absent: number; breach: number }>();
    for (const c of cultures) {
      const d = c.data as Data;
      for (const l of (d.log as Data[] | undefined) ?? []) {
        if (!String(l.day ?? '').startsWith(m)) continue;
        const r = roll.get(String(l.person)) ?? { present: 0, absent: 0, breach: 0 };
        if (l.result === 'co_mat') r.present++;
        else if (l.result === 'vang' && d.required !== false) r.absent++;
        else if (l.result === 'vi_pham') r.breach++;
        roll.set(String(l.person), r);
      }
    }
    const ids = [...new Set([...sheets.map((s) => s.userId), ...roll.keys(), ...timing.keys()])];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, employeeCode: true } });
    return {
      month: m,
      rows: users.map((u) => {
        const s = sheets.find((x) => x.userId === u.id);
        const r = roll.get(u.id) ?? { present: 0, absent: 0, breach: 0 };
        const missing = num(s?.missing);
        const t = timing.get(u.id) ?? { lateDays: 0, lateMinutes: 0, earlyDays: 0, earlyMinutes: 0 };
        return { userId: u.id, code: u.employeeCode ?? '', name: u.fullName, worked: num(s?.worked), missing, unpaid: num(s?.unpaidLeave), ...r, ...t, ok: !missing && !r.absent && !r.breach && !t.lateDays && !t.earlyDays };
      }).sort((a, b) => Number(a.ok) - Number(b.ok) || a.name.localeCompare(b.name, 'vi')),
    };
  }

  /** «Chất lượng dữ liệu» of HR: each person's file against the fields the labour book, payroll and insurance need. */
  @Get('data-quality')
  async dataQuality(@Req() req: AuthedRequest) {
    if (!can(req.auth, 'ops.staff', 'ops.staff.view')) throw new ForbiddenException('Chỉ phòng nhân sự xem chất lượng dữ liệu hồ sơ.');
    const today = vnDay(new Date());
    const [users, records, contracts, profiles] = await Promise.all([
      this.prisma.user.findMany({ where: { status: 'ACTIVE', holdings: { some: { OR: [{ endsOn: null }, { endsOn: { gte: new Date(today) } }] } } }, select: { id: true, fullName: true, employeeCode: true, phone: true, email: true, holdings: { select: { position: { select: { unit: { select: { name: true } } } } }, take: 1 } } }),
      this.prisma.employeeRecord.findMany(),
      this.prisma.labourContract.findMany({ select: { userId: true } }),
      this.prisma.payProfile.findMany({ select: { userId: true, taxCode: true, bankAccount: true } }),
    ]);
    const rec = new Map(records.map((r) => [r.userId, r]));
    const pay = new Map(profiles.map((p) => [p.userId, p]));
    const hasContract = new Set(contracts.map((c) => c.userId));
    const CHECKS: [string, (u: (typeof users)[number]) => boolean][] = [
      ['Mã nhân viên', (u) => !!u.employeeCode], ['Số điện thoại', (u) => !!u.phone], ['Email', (u) => !!u.email],
      ['Ngày sinh', (u) => !!rec.get(u.id)?.birthDate], ['Giới tính', (u) => !!rec.get(u.id)?.gender], ['CCCD', (u) => !!rec.get(u.id)?.idNumber],
      ['Địa chỉ', (u) => !!rec.get(u.id)?.address], ['Ngày vào làm', (u) => !!rec.get(u.id)?.joinedOn], ['Số sổ BHXH', (u) => !!rec.get(u.id)?.socialInsuranceNo],
      ['Hợp đồng lao động', (u) => hasContract.has(u.id)], ['Hồ sơ lương', (u) => pay.has(u.id)], ['Mã số thuế', (u) => !!pay.get(u.id)?.taxCode], ['Tài khoản ngân hàng', (u) => !!pay.get(u.id)?.bankAccount],
    ];
    const rows = users.map((u) => {
      const missing = CHECKS.filter(([, ok]) => !ok(u)).map(([l]) => l);
      return { userId: u.id, code: u.employeeCode ?? '', name: u.fullName, department: u.holdings[0]?.position.unit.name ?? '', missing, score: Math.round(((CHECKS.length - missing.length) / CHECKS.length) * 100) };
    }).sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, 'vi'));
    return { fields: CHECKS.map(([l]) => ({ label: l, missing: rows.filter((r) => r.missing.includes(l)).length })), rows };
  }

  private async stationeryRows(year: string) {
    const [items, orders] = await Promise.all([
      this.prisma.opsRecord.findMany({ where: { kind: 'stationery_item' }, orderBy: { code: 'asc' } }),
      this.prisma.opsRecord.findMany({ where: { kind: 'stationery_order', status: { in: ['PENDING', 'APPROVED', 'ISSUED'] }, data: { path: ['month'], string_starts_with: `${year}-` } } }),
    ]);
    const qty = (status: string[]) => {
      const t = new Map<string, number>();
      for (const o of orders.filter((x) => status.includes(x.status))) for (const l of ((o.data as Data).lines as Data[]) ?? []) t.set(String(l.item), (t.get(String(l.item)) ?? 0) + num(l.qty));
      return t;
    };
    const ordered = qty(['PENDING', 'APPROVED', 'ISSUED']);
    const issued = qty(['ISSUED']);
    return items.map((i) => {
      const d = i.data as Data;
      const norm = d.yearQty === undefined ? null : num(d.yearQty);
      const out = issued.get(i.id) ?? 0;
      return {
        id: i.id, code: i.code, name: String(d.name ?? ''), unit: String(d.unit ?? ''), grp: String(d.grp ?? ''), norm, price: num(d.price), minQty: d.minQty === undefined ? null : num(d.minQty),
        ordered: ordered.get(i.id) ?? 0, issued: out, waiting: (ordered.get(i.id) ?? 0) - out, left: norm === null ? null : norm - out, amount: out * num(d.price), over: norm !== null && out > norm,
      };
    });
  }
}

const nextMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y! + 1}-01-01` : `${y}-${String(mo! + 1).padStart(2, '0')}-01`; };
const HHMM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });
const hhmm = (at: Date) => HHMM.format(at);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * CC02 against the punches: per person, days whose first IN came after the shift's start or whose last OUT came before its
 * end, with the minutes. Only fixed-hour shifts count; the shift in force on a day is the member line with the latest «Từ
 * ngày» on or before it.
 */
export function lateEarly(shifts: Data[], punches: { userId: string; day: Date; at: Date; kind: 'IN' | 'OUT' }[]) {
  const lines = shifts.filter((s) => s.kind !== 'linh_hoat' && s.state !== 'off' && typeof s.fromT === 'string' && typeof s.toT === 'string')
    .flatMap((s) => ((s.members as Data[] | undefined) ?? []).map((l) => ({ person: String(l.person), from: String(l.from ?? ''), start: minutes(String(s.fromT)), end: minutes(String(s.toT)) })));
  const byDay = new Map<string, { userId: string; day: string; first?: number; last?: number }>();
  for (const p of punches) {
    const day = p.day.toISOString().slice(0, 10), k = `${p.userId}|${day}`, t = minutes(hhmm(p.at));
    const d = byDay.get(k) ?? { userId: p.userId, day };
    if (p.kind === 'IN') d.first = Math.min(d.first ?? t, t);
    else d.last = Math.max(d.last ?? t, t);
    byDay.set(k, d);
  }
  const out = new Map<string, { lateDays: number; lateMinutes: number; earlyDays: number; earlyMinutes: number }>();
  for (const d of byDay.values()) {
    const shift = lines.filter((l) => l.person === d.userId && (!l.from || l.from <= d.day)).sort((a, b) => b.from.localeCompare(a.from))[0];
    if (!shift) continue;
    const r = out.get(d.userId) ?? { lateDays: 0, lateMinutes: 0, earlyDays: 0, earlyMinutes: 0 };
    if (d.first !== undefined && d.first > shift.start) { r.lateDays++; r.lateMinutes += d.first - shift.start; }
    if (d.last !== undefined && d.last < shift.end) { r.earlyDays++; r.earlyMinutes += shift.end - d.last; }
    out.set(d.userId, r);
  }
  return out;
}
