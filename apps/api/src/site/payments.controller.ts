import { createHash } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsNumberString, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { PaymentClaim } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { logBlock } from '../cost/blocks';
import { day } from '../schedule/schedule.service';
import { acceptedOf } from './inspections.controller';
import { SIGNER } from './site-logs.controller';
import { amountOf, ceilingState, fromMilli, milli, paymentFigures, percentOf } from './rules';

class ItemFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40) code?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 300) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @IsNumberString() quantity?: string;
  @IsOptional() @IsNumberString() extraQuantity?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) unitPrice?: string;
}

class CreateItem extends ItemFields {
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) declare code: string;
  @Transform(trim) @IsString() @Length(1, 300) declare name: string;
  @Transform(trim) @IsString() @Length(1, 20) declare unit: string;
  @IsNumberString() declare quantity: string;
  @IsNumberString({ no_symbols: true }) declare unitPrice: string;
}

class CreateClaim {
  @IsOptional() @IsDateString({ strict: true }) periodTo?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) penalty?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

class EditClaim extends CreateClaim {}

class NoteDto {
  @Transform(lines) @IsString() @Length(1, 2000) note!: string;
}

const PENDING = ['SUBMITTED', 'CONFIRMED'] as const;
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const money = (c: PaymentClaim) => ({ ...c, periodTo: day(c.periodTo), completed: c.completed.toFixed(0), previous: c.previous.toFixed(0), current: c.current.toFixed(0), recovery: c.recovery.toFixed(0), retention: c.retention.toFixed(0), penalty: c.penalty.toFixed(0), requested: c.requested.toFixed(0) });

/** Spec 8.2 C-05: bonds still valid, no severe nonconformity overdue on the lot, the total under the cap before final account. */
export async function paymentBlockers(prisma: PrismaService, claim: PaymentClaim): Promise<string[]> {
  const today = vnDay(new Date());
  const contract = (await prisma.contract.findUnique({ where: { id: claim.contractId }, include: { bonds: true } }))!;
  const out: string[] = [];
  const expired = contract.bonds.filter((b) => day(b.expiresOn)! < today);
  if (expired.length) out.push(`${expired.length} bảo lãnh, bảo hiểm đã hết hạn`);
  if (contract.lotCode) {
    const severe = await prisma.inspection.count({ where: { projectCode: contract.projectCode, lotCode: contract.lotCode, ncrSevere: true, ncrClosedAt: null, ncrDue: { lt: new Date(today) } } });
    if (severe) out.push(`${severe} phiếu không phù hợp nặng quá hạn ở gói ${contract.lotCode}`);
  }
  if (contract.maxPayRate !== null) {
    const paid = await prisma.paymentClaim.aggregate({ where: { contractId: contract.id, status: 'APPROVED' }, _sum: { requested: true } });
    const total = big(paid._sum.requested) + big(claim.requested) + percentOf(big(contract.value), contract.advanceRate);
    const cap = percentOf(big(contract.value), contract.maxPayRate);
    if (total > cap) out.push(`lũy kế thanh toán ${total.toString()} đ vượt ${contract.maxPayRate.toString()}% giá trị hợp đồng`);
  }
  return out;
}

/** The figures a printed request stands on, in a fixed order, so the same claim always gives the same hash. */
export function claimHash(c: Pick<PaymentClaim, 'id' | 'contractId' | 'number' | 'periodTo' | 'completed' | 'previous' | 'current' | 'recovery' | 'retention' | 'penalty' | 'requested' | 'lines'>) {
  const canon = [c.id, c.contractId, c.number, day(c.periodTo), ...[c.completed, c.previous, c.current, c.recovery, c.retention, c.penalty, c.requested].map((v) => v.toFixed(0)), JSON.stringify(c.lines)];
  return createHash('sha256').update(canon.join('|')).digest('hex');
}

/** TT-01 / TT-02: a contract's bill of quantities, what signed acceptances used of it, and its payments by spec 7.3. */
@Controller('payments')
export class PaymentsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get(':contractId')
  @Need('pm.contracts.view')
  async one(@Param('contractId', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const contract = await this.prisma.contract.findUnique({ where: { id }, include: { items: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }, payments: { orderBy: { number: 'desc' } }, bonds: true } });
    if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const accepted = await acceptedOf(this.prisma, contract.items.map((i) => i.id));
    const items = contract.items.map((i) => {
      const a = accepted.get(i.id) ?? 0n;
      const c = ceilingState(a, milli(i.quantity), milli(i.extraQuantity));
      return { id: i.id, code: i.code, name: i.name, unit: i.unit, quantity: i.quantity.toString(), extraQuantity: i.extraQuantity.toString(), unitPrice: i.unitPrice.toFixed(0), accepted: fromMilli(a), amount: amountOf(a, big(i.unitPrice)).toString(), used: c.used, state: c.state };
    });
    const ids = [...new Set(contract.payments.flatMap((p) => [p.createdById, p.confirmedById, p.approvedById].filter((x): x is string => !!x)))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const pending = contract.payments.find((p) => (PENDING as readonly string[]).includes(p.status));
    return {
      contract: { id: contract.id, number: contract.number, name: contract.name, contractor: contract.contractor, lotCode: contract.lotCode, status: contract.status, value: contract.value.toFixed(0), advanceRate: contract.advanceRate?.toString() ?? null, recoveryRate: contract.recoveryRate?.toString() ?? null, retentionRate: contract.retentionRate?.toString() ?? null, maxPayRate: contract.maxPayRate?.toString() ?? null },
      items,
      claims: contract.payments.map((p) => ({ ...money(p), createdBy: people.get(p.createdById) ?? '', confirmedBy: p.confirmedById ? people.get(p.confirmedById) ?? '' : null, approvedBy: p.approvedById ? people.get(p.approvedById) ?? '' : null })),
      // Figures a new claim would carry today; none while one is still going through its steps.
      preview: pending ? null : (({ lines, ...f }) => ({ ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.toString()])), lines }))(await this.figures(id, 0n)),
      pendingNumber: pending?.number ?? null,
      canItems: can(req.auth, 'pm.contracts'),
      canDraw: can(req.auth, 'pm.payments'),
      canConfirm: can(req.auth, 'pm.site.sign'),
    };
  }

  @Post(':contractId/items')
  @Need('pm.contracts')
  async addItem(@Param('contractId', ParseUUIDPipe) id: string, @Body(body(CreateItem)) dto: CreateItem) {
    const last = await this.prisma.contractItem.aggregate({ where: { contractId: id }, _max: { sortOrder: true } });
    const sortOrder = (last._max.sortOrder ?? 0) + 1;
    // Left blank, the code is the line's place in the bill (CV-001), skipping any number already typed by hand.
    let code = dto.code;
    if (!code) {
      const taken = new Set((await this.prisma.contractItem.findMany({ where: { contractId: id }, select: { code: true } })).map((i) => i.code));
      for (let n = sortOrder; !code || taken.has(code); n++) code = `CV-${String(n).padStart(3, '0')}`;
    }
    return this.prisma.contractItem.create({ data: { ...dto, code, contractId: id, sortOrder } }).catch((e) => friendlyWriteError(e, { unique: 'Mã công tác này đã có trong hợp đồng.', inUse: 'Không tìm thấy hợp đồng.' }));
  }

  @Patch('items/:id')
  @Need('pm.contracts')
  async updateItem(@Param('id', ParseUUIDPipe) id: string, @Body(body(ItemFields)) dto: ItemFields) {
    if (!(await this.prisma.contractItem.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy công tác.');
    return this.prisma.contractItem.update({ where: { id }, data: dto }).catch((e) => friendlyWriteError(e, { unique: 'Mã công tác này đã có trong hợp đồng.' }));
  }

  @Delete('items/:id')
  @Need('pm.contracts')
  async removeItem(@Param('id', ParseUUIDPipe) id: string) {
    if (await this.prisma.inspection.count({ where: { itemId: id } })) throw new ConflictException('Công tác đã có nghiệm thu, không xoá được.');
    await this.prisma.contractItem.deleteMany({ where: { id } });
    return { ok: true };
  }

  /** TT-02: drawn up from signed acceptances only; one claim at a time goes through its steps. */
  @Post(':contractId/claims')
  @Need('pm.payments')
  async draw(@Param('contractId', ParseUUIDPipe) id: string, @Body(body(CreateClaim)) dto: CreateClaim, @Req() req: AuthedRequest) {
    const contract = await this.prisma.contract.findUnique({ where: { id } });
    if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (contract.status !== 'ACTIVE') {
      await logBlock(this.prisma, req.auth, { project: contract.projectCode, rule: 'BR-319', kind: 'Thanh toán', ref: contract.number ?? contract.id, summary: 'Lập hồ sơ thanh toán cho hợp đồng không ở trạng thái hiệu lực' });
      throw new ConflictException('Chỉ lập hồ sơ thanh toán cho hợp đồng đang hiệu lực.');
    }
    if (await this.prisma.paymentClaim.count({ where: { contractId: id, status: { in: [...PENDING] } } })) throw new ConflictException('Còn hồ sơ thanh toán đang chờ duyệt; xử lý xong mới lập đợt mới.');
    const f = await this.figures(id, BigInt(dto.penalty ?? '0'));
    if (f.current <= 0n) throw new BadRequestException('Chưa có khối lượng nghiệm thu đủ chữ ký mới kể từ đợt trước.');
    const last = await this.prisma.paymentClaim.aggregate({ where: { contractId: id }, _max: { number: true } });
    const created = await this.prisma.paymentClaim.create({
      data: { contractId: id, number: (last._max.number ?? 0) + 1, periodTo: new Date(dto.periodTo ?? vnDay(new Date())), completed: f.completed.toString(), previous: f.previous.toString(), current: f.current.toString(), recovery: f.recovery.toString(), retention: f.retention.toString(), penalty: f.penalty.toString(), requested: f.requested.toString(), lines: f.lines, note: dto.note ?? '', createdById: req.auth.sub },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có đợt khác cùng số; lập lại.' }));
    await this.tell(created, (await this.notifications.holdersOf(SIGNER)).filter((u) => u !== req.auth.sub), 'chờ xác nhận khối lượng');
    return money(created);
  }

  /** The maker fixes a claim nobody has acted on yet: a new date, penalty or note, with the figures taken again. */
  @Patch('claims/:id')
  @Need('pm.payments')
  async edit(@Param('id', ParseUUIDPipe) id: string, @Body(body(EditClaim)) dto: EditClaim) {
    const cur = await this.claim(id);
    if (cur.status !== 'SUBMITTED') throw new ConflictException('Chỉ sửa được hồ sơ chưa ai xác nhận; hồ sơ đã xác nhận thì trả lại rồi lập đợt mới.');
    const f = await this.figures(cur.contractId, dto.penalty === undefined ? big(cur.penalty) : BigInt(dto.penalty));
    if (f.current <= 0n) throw new BadRequestException('Không còn khối lượng nghiệm thu mới để thanh toán.');
    return money(await this.prisma.paymentClaim.update({
      where: { id },
      data: { periodTo: dto.periodTo ? new Date(dto.periodTo) : undefined, note: dto.note ?? undefined, completed: f.completed.toString(), previous: f.previous.toString(), current: f.current.toString(), recovery: f.recovery.toString(), retention: f.retention.toString(), penalty: f.penalty.toString(), requested: f.requested.toString(), lines: f.lines },
    }));
  }

  /** A claim made by mistake, or one sent back, goes away; approved ones stay because money may follow them. */
  @Delete('claims/:id')
  @Need('pm.payments')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.claim(id);
    if (cur.status !== 'SUBMITTED' && cur.status !== 'REJECTED') throw new ConflictException('Hồ sơ đã xác nhận hoặc đã duyệt không xoá được; trả lại hoặc huỷ duyệt trước.');
    await this.prisma.paymentClaim.delete({ where: { id } });
    return { ok: true };
  }

  /** Approved by mistake: back to «chờ duyệt giá trị» while no spend request has been raised on it. */
  @Post('claims/:id/unapprove')
  @Need('pm.payments')
  async unapprove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.claim(id);
    if (cur.status !== 'APPROVED') throw new ConflictException('Hồ sơ này chưa được duyệt.');
    const spend = await this.prisma.spendRequest.findFirst({ where: { paymentClaimId: id }, select: { code: true, status: true } });
    if (spend && spend.status !== 'CANCELLED' && spend.status !== 'REJECTED') throw new ConflictException(`Đã lập đề nghị chi ${spend.code} cho đợt này; huỷ đề nghị chi trước.`);
    const saved = await this.prisma.paymentClaim.update({ where: { id }, data: { status: 'CONFIRMED', approvedById: null, approvedAt: null, contentHash: null } });
    await this.tell(saved, [...(await this.notifications.holdersOf('HOME-FIN-02')), cur.createdById], 'bị huỷ duyệt, chờ duyệt lại');
    return money(saved);
  }

  /** Flow 8.1: the site supervisor confirms the quantities first. */
  @Post('claims/:id/confirm')
  @Need('pm.site.sign')
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.claim(id);
    if (cur.status !== 'SUBMITTED') throw new ConflictException('Hồ sơ này không ở bước xác nhận khối lượng.');
    const saved = await this.prisma.paymentClaim.update({ where: { id }, data: { status: 'CONFIRMED', confirmedById: req.auth.sub, confirmedAt: new Date() } });
    await this.tell(saved, [...(await this.notifications.holdersOf('HOME-PMO-04')), cur.createdById].filter((u) => u !== req.auth.sub), 'chờ duyệt giá trị');
    return money(saved);
  }

  /** «In đề nghị thanh toán»: the claim as printed, with its hash and whether it still matches the approved one. */
  @Get('claims/:id/print')
  @Need('pm.contracts.view')
  async print(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.claim(id);
    const c = await this.prisma.contract.findUniqueOrThrow({ where: { id: cur.contractId }, select: { id: true, number: true, name: true, contractor: true, lotCode: true, value: true, projectCode: true, partyA: true, project: { select: { name: true, displayName: true } } } });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [cur.createdById, cur.confirmedById, cur.approvedById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const hash = claimHash(cur);
    return {
      ...money(cur), contract: { ...c, value: c.value.toFixed(0), project: c.project.displayName ?? c.project.name }, hash, approvedHash: cur.contentHash, matches: cur.contentHash ? cur.contentHash === hash : null,
      createdBy: people.get(cur.createdById) ?? null, confirmedBy: cur.confirmedById ? people.get(cur.confirmedById) ?? null : null, approvedBy: cur.approvedById ? people.get(cur.approvedById) ?? null : null,
      printedAt: new Date().toISOString(),
    };
  }

  /** Gate C-05, then the value is approved; who confirmed the quantities may not approve the value (spec 2). */
  @Post('claims/:id/approve')
  @Need('pm.payments')
  async approve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.claim(id);
    if (cur.status !== 'CONFIRMED') throw new ConflictException('Hồ sơ cần được xác nhận khối lượng trước khi duyệt giá trị.');
    if (cur.confirmedById === req.auth.sub) throw new ForbiddenException('Người xác nhận khối lượng không duyệt giá trị của cùng hồ sơ.');
    const blockers = await paymentBlockers(this.prisma, cur);
    if (blockers.length) {
      const c = await this.prisma.contract.findUniqueOrThrow({ where: { id: cur.contractId }, select: { projectCode: true, number: true } });
      await logBlock(this.prisma, req.auth, { project: c.projectCode, rule: 'C-05', kind: 'Thanh toán', ref: `${c.number ?? ''} đợt ${cur.number}`, summary: blockers.join('; ') });
      const cumulative = blockers.find((b) => b.startsWith('lũy kế thanh toán'));
      if (cumulative) await logBlock(this.prisma, req.auth, { project: c.projectCode, rule: 'BR-322', kind: 'Thanh toán', ref: `${c.number ?? ''} đợt ${cur.number}`, summary: cumulative });
      throw new ConflictException(`Chưa duyệt được: ${blockers.join('; ')}.`);
    }
    const saved = await this.prisma.paymentClaim.update({ where: { id }, data: { status: 'APPROVED', approvedById: req.auth.sub, approvedAt: new Date(), contentHash: claimHash(cur) } });
    await this.tell(saved, [...(await this.notifications.holdersOf('HOME-FIN-02')), cur.createdById].filter((u) => u !== req.auth.sub), 'đã duyệt, lập đề nghị chi');
    return money(saved);
  }

  @Post('claims/:id/reject')
  @Need('pm.payments', 'pm.site.sign')
  async reject(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const cur = await this.claim(id);
    if (!(PENDING as readonly string[]).includes(cur.status)) throw new ConflictException('Hồ sơ đã duyệt hoặc đã trả lại.');
    const saved = await this.prisma.paymentClaim.update({ where: { id }, data: { status: 'REJECTED', note: `${cur.note}${cur.note ? '\n' : ''}Trả lại: ${dto.note}` } });
    await this.tell(saved, [cur.createdById].filter((u) => u !== req.auth.sub), `bị trả lại: ${dto.note}`);
    return money(saved);
  }

  /** The bell names the claim, its amount and what is now asked, and opens that claim. */
  private async tell(claim: PaymentClaim, users: string[], what: string) {
    if (!users.length) return;
    const c = (await this.prisma.contract.findUnique({ where: { id: claim.contractId }, select: { projectCode: true, lotCode: true, number: true, name: true, contractor: true } }))!;
    await this.notifications.notify([...new Set(users)], {
      title: `Thanh toán đợt ${claim.number} · ${c.lotCode ?? c.number ?? c.name} ${what}`,
      body: `${Number(claim.requested).toLocaleString('vi-VN')} đ · ${c.contractor}`,
      link: `/thanh-toan?project=${c.projectCode}&contract=${claim.contractId}&claim=${claim.id}`,
    });
  }

  private async figures(contractId: string, penalty: bigint) {
    const contract = (await this.prisma.contract.findUnique({ where: { id: contractId }, include: { items: true } }))!;
    const [accepted, approved] = await Promise.all([
      acceptedOf(this.prisma, contract.items.map((i) => i.id)),
      this.prisma.paymentClaim.aggregate({ where: { contractId, status: 'APPROVED' }, _sum: { current: true, recovery: true } }),
    ]);
    const lines = contract.items.map((i) => ({ itemId: i.id, code: i.code, name: i.name, unit: i.unit, accepted: fromMilli(accepted.get(i.id) ?? 0n), unitPrice: i.unitPrice.toFixed(0), amount: amountOf(accepted.get(i.id) ?? 0n, big(i.unitPrice)).toString() }));
    const f = paymentFigures({
      lines: contract.items.map((i) => ({ accepted: accepted.get(i.id) ?? 0n, unitPrice: big(i.unitPrice) })),
      previous: big(approved._sum.current), value: big(contract.value),
      advanceRate: contract.advanceRate?.toString() ?? null, recoveryRate: contract.recoveryRate?.toString() ?? null, retentionRate: contract.retentionRate?.toString() ?? null,
      recovered: big(approved._sum.recovery), penalty,
    });
    return { ...f, lines };
  }

  private async claim(id: string) {
    const cur = await this.prisma.paymentClaim.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hồ sơ thanh toán.');
    return cur;
  }
}
