import { Body, Controller, Inject, Post, Req } from '@nestjs/common';
import { holdsAny } from '@home/auth';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';

import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { money } from './deal';
import { phoneKey } from './common';
import { scheduleRows } from './receipts.controller';

class AskDto {
  @Transform(trim) @IsString() @Length(1, 500) text!: string;
}

interface Line { text: string; link?: string }
/** A command is only proposed: the page shows `summary`, and on «Xác nhận» calls the screen's own endpoint, which checks the rights. */
interface Proposal { summary: string; method: 'POST' | 'PATCH'; path: string; body: unknown; done: string }
type Reply = { lines: Line[]; proposal?: Proposal };

const WEEKDAY: Record<string, number> = { 'chủ nhật': 0, cn: 0, 'thứ 2': 1, 'thứ hai': 1, 'thứ 3': 2, 'thứ ba': 2, 'thứ 4': 3, 'thứ tư': 3, 'thứ 5': 4, 'thứ năm': 4, 'thứ 6': 5, 'thứ sáu': 5, 'thứ 7': 6, 'thứ bảy': 6 };

/** «hôm nay», «mai», «thứ 6», «12/12», «12/12/2026» → a day on or after today; null when not understood. */
export function dayOf(text: string, today: string): string | null {
  const t = text.toLowerCase().trim();
  if (/^hôm nay/.test(t)) return today;
  if (/^(ngày )?mai/.test(t)) return addDays(today, 1);
  const w = Object.entries(WEEKDAY).find(([k]) => t.startsWith(k));
  if (w) {
    const now = new Date(`${today}T00:00:00Z`).getUTCDay();
    return addDays(today, ((w[1] - now + 7) % 7) || 7);
  }
  const m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/);
  if (!m) return null;
  const y = m[3] ?? today.slice(0, 4);
  const d = `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return !m[3] && d < today ? `${Number(y) + 1}${d.slice(4)}` : d;
}

/**
 * «Trợ lý AI tra cứu» of the Khối's sales app: it reads the app's own data, nothing is sent out. Sales questions get figures
 * and links; commands («sửa SĐT…», «gia hạn giữ chỗ…», «hẹn gọi lại…») come back as a proposal to confirm.
 */
@Controller('sale/assistant')
export class SaleAssistantController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post()
  @Need('sale.view')
  async ask(@Body(body(AskDto)) dto: AskDto, @Req() req: AuthedRequest): Promise<Reply> {
    const text = dto.text;
    const t = text.toLowerCase();
    const today = vnDay(new Date());

    const phone = text.match(/sửa\s+(?:sđt|số điện thoại)\s+(?:khách\s+|căn\s+)?(\S+)\s+thành\s+([+\d][\d\s.]{7,})/i);
    if (phone) return this.phone(phone[1]!, phone[2]!);
    const extend = text.match(/gia hạn giữ chỗ\s+(?:căn\s+)?(\S+?)(?:\s+thêm)?\s+(\d{1,2})\s*ngày/i);
    if (extend) return this.extend(extend[1]!, Number(extend[2]), req);
    const call = text.match(/hẹn gọi lại\s+(?:khách\s+)?(?:căn\s+)?(\S+)\s+(.+)/i);
    if (call) return this.callBack(call[1]!, call[2]!, today);

    if (/quá hạn|công nợ|chậm (thanh toán|trả)/.test(t)) return this.overdue(today);
    if (/bàn giao/.test(t)) return this.handover(today);
    if (/chỉ tiêu|doanh số/.test(t)) return this.targets(today);
    if (/duyệt|chờ tôi/.test(t)) return { lines: [{ text: 'Hồ sơ chờ bạn duyệt nằm ở «Việc của tôi» › Chờ tôi duyệt; mỗi hồ sơ cần mở ra duyệt từng cái.', link: '/viec-kinh-doanh' }] };
    return this.lookup(text);
  }

  private async unitOrCustomer(key: string) {
    const unit = await this.prisma.saleUnit.findFirst({ where: { code: { equals: key, mode: 'insensitive' } }, select: { id: true, code: true } });
    const customer = unit
      ? (await this.prisma.saleContract.findFirst({ where: { unitId: unit.id, status: { notIn: ['CANCELLED', 'LIQUIDATED'] } }, select: { customer: true } }))?.customer
        ?? (await this.prisma.saleBooking.findFirst({ where: { unitId: unit.id }, orderBy: { createdAt: 'desc' }, select: { customer: true } }))?.customer
      : await this.prisma.saleCustomer.findFirst({ where: { code: { equals: key, mode: 'insensitive' } } });
    return { unit, customer: customer ?? null };
  }

  private async phone(key: string, raw: string): Promise<Reply> {
    const { customer } = await this.unitOrCustomer(key);
    if (!customer) return { lines: [{ text: `Không tìm thấy khách hàng hay căn «${key}».` }] };
    const next = phoneKey(raw);
    if (next.length < 9) return { lines: [{ text: `Số «${raw.trim()}» không phải số điện thoại.` }] };
    const c = customer;
    const fields = {
      kind: c.kind, name: c.name, phone: next, email: c.email || undefined, idNo: c.idNo, idIssuedOn: day(c.idIssuedOn), idIssuedBy: c.idIssuedBy, birthDate: day(c.birthDate), address: c.address, source: c.source,
      phone2: c.phone2, taxCode: c.taxCode, bankAccount: c.bankAccount, consent: c.consent, note: c.note, interestProject: c.interestProject, needs: c.needs, budget: c.budget === null ? null : Number(c.budget),
      noxhGroup: c.noxhGroup || undefined, ownerId: c.ownerId, stage: c.stage,
    };
    return {
      lines: [{ text: `${c.code} · ${c.name}: số điện thoại ${c.phone || '(trống)'} → ${next}.`, link: `/khach-hang/${c.id}` }],
      proposal: { summary: `Sửa số điện thoại của ${c.code} · ${c.name} thành ${next}?`, method: 'PATCH', path: `/api/sale/customers/${c.id}`, body: fields, done: `Đã sửa số điện thoại ${c.code}` },
    };
  }

  private async extend(unitCode: string, days: number, req: AuthedRequest): Promise<Reply> {
    const b = await this.prisma.saleBooking.findFirst({ where: { unit: { code: { equals: unitCode, mode: 'insensitive' } }, status: { in: ['HELD', 'EXPIRED'] } }, orderBy: { createdAt: 'desc' }, include: { unit: true, customer: { select: { name: true } } } });
    if (!b) return { lines: [{ text: `Căn «${unitCode}» không có phiếu đang giữ chỗ hoặc quá hạn giữ chỗ.` }] };
    if (!(req.auth.admin || holdsAny(req.auth, 'HOME-SAL-01', 'HOME-BOD-01'))) return { lines: [{ text: 'Gia hạn giữ chỗ do Trưởng phòng Kinh doanh hoặc lãnh đạo thực hiện.', link: `/booking?id=${b.id}` }] };
    const base = Math.max(b.expiresAt.getTime(), Date.now());
    const to = new Date(base + days * 86_400_000);
    return {
      lines: [{ text: `${b.code} · căn ${b.unit.code} · ${b.customer.name}: hạn giữ chỗ ${b.expiresAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`, link: `/booking?id=${b.id}` }],
      proposal: { summary: `Gia hạn giữ chỗ căn ${b.unit.code} thêm ${days} ngày, đến ${to.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}?`, method: 'POST', path: `/api/sale/bookings/${b.id}/extend`, body: { to: to.toISOString(), reason: `Gia hạn thêm ${days} ngày (trợ lý)` }, done: `Đã gia hạn giữ chỗ căn ${b.unit.code}` },
    };
  }

  private async callBack(key: string, when: string, today: string): Promise<Reply> {
    const { customer, unit } = await this.unitOrCustomer(key);
    if (!customer) return { lines: [{ text: `Không tìm thấy khách hàng của «${key}».` }] };
    const on = dayOf(when, today);
    if (!on) return { lines: [{ text: `Chưa hiểu ngày «${when}». Ghi kiểu «thứ 6», «mai» hoặc «12/12».` }] };
    return {
      lines: [{ text: `${customer.code} · ${customer.name}${unit ? ` · căn ${unit.code}` : ''}`, link: `/khach-hang/${customer.id}` }],
      proposal: { summary: `Hẹn gọi lại ${customer.name} ngày ${on.split('-').reverse().join('/')}?`, method: 'POST', path: `/api/sale/customers/${customer.id}/interactions`, body: { kind: 'NOTE', content: `Hẹn gọi lại${unit ? ` (căn ${unit.code})` : ''}`, nextAt: `${on}T09:00:00+07:00` }, done: 'Đã ghi lịch gọi lại' },
    };
  }

  private async overdue(today: string): Promise<Reply> {
    const by = new Map<string, { label: string; id: string; owed: bigint; late: number }>();
    for (const r of await scheduleRows(this.prisma, today)) {
      if (r.owed <= 0n || r.dueOn >= today) continue;
      const x = by.get(r.contract.id) ?? { label: `${r.contract.unit.code} · ${r.contract.customer.name}`, id: r.contract.id, owed: 0n, late: 0 };
      x.owed += r.owed; x.late = Math.max(x.late, r.late);
      by.set(r.contract.id, x);
    }
    const all = [...by.values()].sort((a, b) => (b.owed > a.owed ? 1 : -1));
    const sum = all.reduce((s, x) => s + x.owed, 0n);
    if (!all.length) return { lines: [{ text: 'Không có khoản quá hạn nào.' }] };
    return { lines: [{ text: `Tổng công nợ quá hạn: ${money(sum)} của ${all.length} hợp đồng. 10 khách nợ nhiều nhất:`, link: '/tien-do-thanh-toan' }, ...all.slice(0, 10).map((x, i) => ({ text: `${i + 1}. ${x.label} — ${money(x.owed)} (${x.late} ngày)`, link: `/hop-dong-ban/${x.id}` }))] };
  }

  private async handover(today: string): Promise<Reply> {
    const owing = new Set((await scheduleRows(this.prisma, today)).filter((r) => r.owed > 0n && r.dueOn <= today).map((r) => r.contract.id));
    const ready = (await this.prisma.saleContract.findMany({ where: { status: 'SIGNED', OR: [{ handover: null }, { handover: { plannedOn: null, handedOn: null } }] }, select: { id: true, unit: { select: { code: true } }, customer: { select: { name: true } } } })).filter((c) => !owing.has(c.id));
    if (!ready.length) return { lines: [{ text: 'Không có căn nào đủ điều kiện mà chưa có lịch hẹn bàn giao.' }] };
    return { lines: [{ text: `${ready.length} căn đã ký, không còn nợ đến hạn, chưa có lịch hẹn bàn giao:`, link: '/ban-giao-so' }, ...ready.slice(0, 15).map((c) => ({ text: `${c.unit.code} · ${c.customer.name}`, link: `/hop-dong-ban/${c.id}` }))] };
  }

  private async targets(today: string): Promise<Reply> {
    const year = today.slice(0, 4);
    const targets = await this.prisma.saleTarget.findMany({ where: { month: { startsWith: year } } });
    const signed = await this.prisma.saleContract.groupBy({ by: ['projectCode'], where: { signedOn: { gte: new Date(`${year}-01-01`), lte: new Date(today) }, status: { in: ['SIGNED', 'LIQUIDATING', 'LIQUIDATED'] }, legacy: false }, _count: true, _sum: { total: true } });
    const projects = [...new Set([...targets.map((x) => x.projectCode ?? 'Toàn phòng'), ...signed.map((s) => s.projectCode)])];
    if (!projects.length) return { lines: [{ text: `Năm ${year} chưa có chỉ tiêu và chưa ký hợp đồng nào.`, link: '/chi-tieu-kinh-doanh' }] };
    return {
      lines: [{ text: `Doanh số ký hợp đồng năm ${year} so với chỉ tiêu:`, link: '/chi-tieu-kinh-doanh' }, ...projects.map((p) => {
        const goal = targets.filter((x) => (x.projectCode ?? 'Toàn phòng') === p).reduce((s, x) => s + Number(x.signedValue), 0);
        const s = signed.find((x) => x.projectCode === p);
        const got = Number(s?._sum.total ?? 0);
        return { text: `${p}: ${s?._count ?? 0} hợp đồng, ${money(BigInt(got))}${goal ? ` / chỉ tiêu ${money(BigInt(goal))} (${Math.round((got / goal) * 100)}%)` : ' · chưa đặt chỉ tiêu'}` };
      })],
    };
  }

  private async lookup(text: string): Promise<Reply> {
    const q = fold(text);
    const [units, customers] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { code: { contains: text, mode: 'insensitive' } }, take: 5, select: { code: true, projectCode: true, block: true, status: true } }),
      this.prisma.saleCustomer.findMany({ where: { search: { contains: q } }, take: 5, select: { id: true, code: true, name: true, phone: true } }),
    ]);
    if (!units.length && !customers.length) return { lines: [{ text: 'Chưa tìm thấy. Hỏi về công nợ quá hạn, căn chờ bàn giao, doanh số so với chỉ tiêu, hoặc gõ mã căn, tên, số điện thoại khách.' }] };
    return { lines: [...units.map((u) => ({ text: `Căn ${u.code} · dự án ${u.projectCode}${u.block ? ` · tòa ${u.block}` : ''}`, link: `/ho-so-360?q=${encodeURIComponent(u.code)}` })), ...customers.map((c) => ({ text: `${c.code} · ${c.name}${c.phone ? ` · ${c.phone}` : ''}`, link: `/khach-hang/${c.id}` }))] };
  }
}
