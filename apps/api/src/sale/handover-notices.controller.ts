import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { AuthService } from '../auth/auth.service';
import type { AuthedRequest } from '../auth/auth.guard';
import { pageArgs, paged, type ListQuery } from '../common/list';
import type { Prisma, SaleHandoverNotice } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { decideOn, mayDecide } from './approval';
import { big, nextCode } from './common';

export const HANDOVER_NOTICE_RULE = 'SALE_HANDOVER_NOTICE';
const LIVE = ['SIGNED', 'LIQUIDATING'] as const;
const STATUS = ['DRAFT', 'PENDING', 'ISSUED', 'REJECTED', 'CANCELLED'] as const;

// Their rules (biz.js BG_RE, GCN_RE, 21/11/2026): the installment tied to the event is found by its wording, and its own
// text may name the days («… 15 ngày kể từ ngày bàn giao») which win over the notice's default.
const EVENT = {
  HANDOVER: { word: /b[àa]n\s*giao|nh[ậa]n\s*nh[àa]|giao\s*nh[àa]/i, days: /(\d+)\s*(?:\([^)]*\)\s*)?ngày[^.;]{0,60}?(?:b[àa]n\s*giao|nh[ậa]n\s*nh[àa]|giao\s*nh[àa])/i },
  GCN: { word: /gi[ấa]y\s*ch[ứu]ng\s*nh[ậa]n|\bGCN\b|s[ổo]\s*h[ồo]ng/i, days: /(\d+)\s*(?:\([^)]*\)\s*)?ngày[^.;]{0,120}?(?:gi[ấa]y\s*ch[ứu]ng\s*nh[ậa]n|\bGCN\b|s[ổo]\s*h[ồo]ng)/i },
} as const;
const isMaint = (t: string) => /bảo trì/i.test(t);

class NoticeDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsOptional() @IsIn(['HANDOVER', 'GCN']) kind?: 'HANDOVER' | 'GCN';
  @IsOptional() @Transform(trim) @IsString() @Length(0, 60) block?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) docNo?: string;
  @IsOptional() @IsDateString({ strict: true }) noticeOn?: string | null;
  @IsDateString({ strict: true }) fromOn!: string;
  @IsOptional() @IsDateString({ strict: true }) toOn?: string;
  @IsOptional() @IsIn(['HANDOVER', 'NOTICE']) payFrom?: 'HANDOVER' | 'NOTICE';
  @IsOptional() @IsInt() @Min(0) @Max(365) payDays?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsUUID('all', { each: true }) unitIds?: string[];
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}
class CancelNoticeDto {
  @Transform(lines) @IsString() @Length(3, 1000) reason!: string;
}
class DecideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

type Applied = { installmentId: string; contractId: string; unit: string; old: string; new: string };

/**
 * BG-00 «Thông báo bàn giao căn hộ» and SH-02 «Thông báo bàn giao Giấy chứng nhận» (dac-ta KD fix 11): a notice names
 * the units of a tòa with a signed HĐMB, is approved by the head of sales, and on issue sets the due date of each
 * contract's handover (or GCN) installment from the event date; cancelling puts back dates nobody changed since.
 */
@Controller('sale/handover-notices')
export class SaleHandoverNoticesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {
    approvals.onApproved(HANDOVER_NOTICE_RULE, async (r) => {
      const n = await this.prisma.saleHandoverNotice.findFirst({ where: { approvalRequestId: r.id, status: 'PENDING' } });
      if (n) await this.issue(n);
    });
  }

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery) {
    await this.catchUp();
    const text = q.q?.trim();
    const base: Prisma.SaleHandoverNoticeWhereInput = { kind: q.kind === 'GCN' ? 'GCN' : 'HANDOVER', ...(q.project && { projectCode: q.project }), ...(q.block && { block: q.block }), ...(text && { OR: [{ code: { contains: text, mode: 'insensitive' } }, { docNo: { contains: text, mode: 'insensitive' } }, { block: { contains: text, mode: 'insensitive' } }] }) };
    const where = { ...base, ...(q.status && (STATUS as readonly string[]).includes(q.status) && { status: q.status }) };
    const page = await paged(this.prisma.saleHandoverNotice.findMany({ where, ...pageArgs(q, ['createdAt', 'fromOn'], 'createdAt:desc') }), this.prisma.saleHandoverNotice.count({ where }));
    const tally = await this.prisma.saleHandoverNotice.groupBy({ by: ['status'], where: base, _count: true });
    const signed = await this.prisma.saleContract.findMany({ where: { status: { in: [...LIVE] }, unitId: { in: page.items.flatMap((n) => n.unitIds) } }, select: { unitId: true } });
    const withContract = new Set(signed.map((k) => k.unitId));
    // Their «Tiền đợt bàn giao»: the event installments of the notice's contracts.
    const amounts = await Promise.all(page.items.map(async (n) => (await this.rows(n)).reduce((t, r) => t + r.items.reduce((u, i) => u + BigInt(i.amount), 0n), 0n).toString()));
    // Their «Tòa bàn giao từ ngày»: the first handover date any live notice of the same tòa gives.
    const live = await this.prisma.saleHandoverNotice.findMany({ where: { kind: base.kind, status: { in: ['PENDING', 'ISSUED'] }, projectCode: { in: [...new Set(page.items.map((n) => n.projectCode))] } }, select: { projectCode: true, block: true, fromOn: true } });
    const firstOf = (n: { projectCode: string; block: string }) => live.filter((x) => x.projectCode === n.projectCode && x.block === n.block).map((x) => day(x.fromOn)!).sort()[0] ?? null;
    return {
      ...page, counts: Object.fromEntries(STATUS.map((s) => [s, tally.find((t) => t.status === s)?._count ?? 0])),
      items: page.items.map((n, i) => ({ ...this.view(n), buildingFrom: firstOf(n), units: n.unitIds.length, contracts: n.unitIds.filter((u) => withContract.has(u)).length, amount: amounts[i] })),
    };
  }

  /** The notice with each unit's contract, event installment and its due date before and after: their «xem trước hạn thu mới». */
  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.catchUp();
    const n = await this.find(id);
    const applied = n.applied as Applied[];
    const rows = (await this.rows(n)).map((r) => ({ ...r, items: r.items.map((i) => { const a = applied.find((x) => x.installmentId === i.id); return a ? { ...i, dueOld: a.old, dueNew: a.new } : i; }) }));
    return { ...this.view(n), rows, canDecide: n.status === 'PENDING' && (await mayDecide(this.approvals, this.auth, n.approvalRequestId, req.auth.sub)) };
  }

  /** Units of the tòa with a signed HĐMB, for the form's picker, with the notice already covering each. */
  @Get('units/options')
  @Need('sale.view')
  async options(@Query('project') project: string, @Query('block') block?: string, @Query('kind') kind?: string) {
    if (!project) throw new BadRequestException('Chọn dự án.');
    const ks = await this.prisma.saleContract.findMany({ where: { projectCode: project, status: { in: [...LIVE] }, ...(block && { unit: { block } }) }, select: { unitId: true, unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { unit: { code: 'asc' } } });
    const busy = await this.prisma.saleHandoverNotice.findMany({ where: { kind: kind === 'GCN' ? 'GCN' : 'HANDOVER', status: { in: ['PENDING', 'ISSUED'] }, unitIds: { hasSome: ks.map((k) => k.unitId) } }, select: { code: true, docNo: true, unitIds: true } });
    return ks.map((k) => ({ value: k.unitId, label: `${k.unit.code} · ${k.customer.name}`, hint: busy.find((b) => b.unitIds.includes(k.unitId))?.docNo || busy.find((b) => b.unitIds.includes(k.unitId))?.code }));
  }

  @Post()
  @Need('sale.care')
  async create(@Body(body(NoticeDto)) dto: NoticeDto, @Req() req: AuthedRequest) {
    await this.check(dto);
    const code = await nextCode(this.prisma.saleHandoverNotice, dto.kind === 'GCN' ? 'TBGCN' : 'TBBG');
    return this.view(await this.prisma.saleHandoverNotice.create({ data: { ...this.data(dto), code, kind: dto.kind ?? 'HANDOVER', createdById: req.auth.sub } }));
  }

  @Put(':id')
  @Need('sale.care')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoticeDto)) dto: NoticeDto) {
    const n = await this.find(id);
    // Their lockKeep: once sent or issued only the note changes.
    if (!['DRAFT', 'REJECTED'].includes(n.status)) return this.view(await this.prisma.saleHandoverNotice.update({ where: { id }, data: { note: dto.note ?? '' } }));
    await this.check({ ...dto, kind: n.kind as 'HANDOVER' | 'GCN' }, id);
    return this.view(await this.prisma.saleHandoverNotice.update({ where: { id }, data: this.data(dto) }));
  }

  @Delete(':id')
  @Need('sale.care')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    if (!['DRAFT', 'REJECTED'].includes((await this.find(id)).status)) throw new ConflictException('Chỉ xóa được thông báo đang ở bản nháp / bị từ chối.');
    await this.prisma.saleHandoverNotice.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('sale.care')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const n = await this.find(id);
    if (!['DRAFT', 'REJECTED'].includes(n.status)) throw new ConflictException('Thông báo không ở bước nháp.');
    await this.check({ ...n, kind: n.kind as 'HANDOVER' | 'GCN', fromOn: day(n.fromOn)!, toOn: day(n.toOn)! }, id);
    if (!(await this.rows(n)).some((r) => r.items.length)) throw new ConflictException(`Chưa căn nào trong thông báo có HĐMB đã ký xác định được đợt thu gắn ${n.kind === 'GCN' ? 'Giấy chứng nhận' : 'bàn giao'}.`);
    const request = await this.approvals.submit({
      ruleCode: HANDOVER_NOTICE_RULE, docRef: `SALE_HANDOVER_NOTICE/${n.code}`, title: `${n.kind === 'GCN' ? 'Thông báo bàn giao GCN' : 'Thông báo bàn giao'} ${n.docNo || n.code} · ${n.unitIds.length} căn`.slice(0, 300),
      link: `/${n.kind === 'GCN' ? 'thong-bao-gcn' : 'thong-bao-ban-giao'}?id=${id}`, amount: 0, projectCode: n.projectCode, createdById: req.auth.sub, payload: { noticeId: id },
    });
    return this.view(await this.prisma.saleHandoverNotice.update({ where: { id }, data: { status: 'PENDING', approvalRequestId: request.id } }));
  }

  @Post(':id/decide')
  @Need('sale.view')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const n = await this.find(id);
    if (n.status !== 'PENDING') throw new ConflictException('Thông báo không chờ duyệt.');
    if (dto.decision === 'REJECT' && !dto.note) throw new BadRequestException('Ghi lý do từ chối.');
    await decideOn(this.approvals, n.approvalRequestId, req.auth.sub, dto.decision === 'APPROVE', dto.note);
    await this.catchUp();
    return this.view(await this.find(id));
  }

  /** «Hủy thông báo»: dates the notice set and nobody changed since go back; handover steps it dated and that went no further lose the date. */
  @Post(':id/cancel')
  @Need('sale.care')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body(body(CancelNoticeDto)) dto: CancelNoticeDto) {
    const n = await this.find(id);
    if (n.status !== 'ISSUED') throw new ConflictException('Chỉ hủy thông báo đã phát hành.');
    const applied = n.applied as Applied[];
    const now = await this.prisma.saleInstallment.findMany({ where: { id: { in: applied.map((a) => a.installmentId) } }, select: { id: true, dueOn: true } });
    const back = applied.filter((a) => day(now.find((i) => i.id === a.installmentId)?.dueOn ?? null) === a.new);
    const undone = await this.prisma.$transaction(async (tx) => {
      for (const a of back) await tx.saleInstallment.update({ where: { id: a.installmentId }, data: { dueOn: new Date(a.old) } });
      const r = n.kind === 'GCN' || !n.issuedOn ? { count: 0 } : await tx.saleHandover.updateMany({ where: { contract: { unitId: { in: n.unitIds }, status: { in: [...LIVE] } }, noticeOn: n.issuedOn, debtAt: null, plannedOn: null, handedOn: null }, data: { noticeOn: null } });
      await tx.saleHandoverNotice.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: dto.reason } });
      return r.count;
    });
    return { ok: true, undone, restored: back.length };
  }

  /** On approval: each contract's event installment gets its new due date; the old one is kept for a cancel. */
  private async issue(n: SaleHandoverNotice) {
    const today = vnDay(new Date());
    const applied: Applied[] = [];
    const rows = await this.rows(n, today);
    await this.prisma.$transaction(async (tx) => {
      for (const r of rows) for (const i of r.items) {
        if (!i.dueNew || i.paid) continue;
        if (i.dueOld !== i.dueNew) await tx.saleInstallment.update({ where: { id: i.id }, data: { dueOn: new Date(i.dueNew) } });
        applied.push({ installmentId: i.id, contractId: r.contractId!, unit: r.unit, old: i.dueOld, new: i.dueNew });
      }
      // The handover notice also moves «Quy trình bàn giao» on for the units it names.
      if (n.kind === 'HANDOVER') for (const r of rows.filter((x) => x.contractId)) await tx.saleHandover.upsert({ where: { contractId: r.contractId! }, create: { contractId: r.contractId!, noticeOn: new Date(today) }, update: {} });
      if (n.kind === 'HANDOVER') await tx.saleHandover.updateMany({ where: { contractId: { in: rows.flatMap((r) => (r.contractId ? [r.contractId] : [])) }, noticeOn: null }, data: { noticeOn: new Date(today) } });
      await tx.saleHandoverNotice.update({ where: { id: n.id }, data: { status: 'ISSUED', issuedOn: new Date(today), noticeOn: n.noticeOn ?? new Date(today), applied: applied as unknown as Prisma.InputJsonValue } });
    });
  }

  /** Every unit of the notice with its signed contract and the installments tied to the event, due before and after. */
  private async rows(n: Pick<SaleHandoverNotice, 'kind' | 'unitIds' | 'fromOn' | 'noticeOn' | 'payFrom' | 'payDays'>, today = vnDay(new Date())) {
    const ev = EVENT[n.kind === 'GCN' ? 'GCN' : 'HANDOVER'];
    const base = n.payFrom === 'NOTICE' ? day(n.noticeOn) ?? today : day(n.fromOn)!;
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: n.unitIds } }, select: { id: true, code: true }, orderBy: { code: 'asc' } });
    const ks = await this.prisma.saleContract.findMany({ where: { unitId: { in: n.unitIds }, status: { in: [...LIVE] } }, select: { id: true, unitId: true, code: true, contractNo: true, customer: { select: { name: true } }, installments: { orderBy: { no: 'asc' }, select: { id: true, no: true, title: true, amount: true, paidAmount: true, waived: true, dueOn: true } } } });
    return units.map((u) => {
      const k = ks.find((x) => x.unitId === u.id);
      const items = (k?.installments ?? []).filter((i) => !isMaint(i.title) && ev.word.test(i.title)).map((i) => {
        const own = ev.days.exec(i.title);
        const days = own ? Number(own[1]) : n.payDays;
        return { id: i.id, no: i.no, title: i.title, amount: big(i.amount).toString(), days, dueOld: day(i.dueOn)!, dueNew: addDays(base, days), paid: big(i.paidAmount) + big(i.waived) >= big(i.amount) };
      });
      return { unitId: u.id, unit: u.code, contractId: k?.id ?? null, contract: k ? k.contractNo ?? k.code : null, customer: k?.customer.name ?? null, items };
    });
  }

  /** BR-KD-90/92: units of the project (and tòa) only, at least one, none on another live notice of the same kind. */
  private async check(dto: { projectCode: string; kind?: 'HANDOVER' | 'GCN'; block?: string; fromOn: string; toOn?: string; unitIds?: string[] }, self?: string) {
    if (dto.toOn && dto.toOn < dto.fromOn) throw new BadRequestException('Ngày kết thúc đợt bàn giao không được trước ngày bắt đầu.');
    const ids = [...new Set(dto.unitIds ?? [])];
    if (!ids.length) throw new BadRequestException('Tích chọn ít nhất 1 căn hộ bàn giao.');
    const units = await this.prisma.saleUnit.findMany({ where: { id: { in: ids }, projectCode: dto.projectCode, ...(dto.block && { block: dto.block }) }, select: { id: true, code: true } });
    if (units.length !== ids.length) throw new BadRequestException('Có căn không thuộc dự án / tòa đã chọn.');
    const others = await this.prisma.saleHandoverNotice.findMany({ where: { kind: dto.kind ?? 'HANDOVER', status: { in: ['PENDING', 'ISSUED'] }, unitIds: { hasSome: ids }, ...(self && { id: { not: self } }) }, select: { code: true, docNo: true, unitIds: true } });
    if (others.length) {
      const clash = units.filter((u) => others.some((o) => o.unitIds.includes(u.id))).map((u) => u.code);
      throw new ConflictException(`Căn đã thuộc thông báo còn hiệu lực ${others.map((o) => o.docNo || o.code).join(', ')}: ${clash.slice(0, 10).join(', ')}${clash.length > 10 ? '…' : ''}. Hủy thông báo đó trước.`);
    }
  }

  /** A request rejected or withdrawn in the approval centre sends its notice back to be edited. */
  private async catchUp() {
    const waiting = await this.prisma.saleHandoverNotice.findMany({ where: { status: 'PENDING' }, select: { id: true, approvalRequestId: true } });
    const gone = await lapsed(this.prisma, waiting.map((w) => w.approvalRequestId));
    for (const w of waiting) if (w.approvalRequestId && gone.has(w.approvalRequestId)) await this.prisma.saleHandoverNotice.update({ where: { id: w.id }, data: { status: gone.get(w.approvalRequestId)!, approvalRequestId: null } });
  }

  private async find(id: string) {
    const n = await this.prisma.saleHandoverNotice.findUnique({ where: { id } });
    if (!n) throw new NotFoundException('Không tìm thấy thông báo.');
    return n;
  }

  private data(dto: NoticeDto) {
    return {
      projectCode: dto.projectCode, block: dto.block ?? '', docNo: dto.docNo ?? '', noticeOn: dto.noticeOn ? new Date(dto.noticeOn) : null, fromOn: new Date(dto.fromOn), toOn: new Date(dto.toOn ?? dto.fromOn),
      payFrom: dto.payFrom ?? 'HANDOVER', payDays: dto.payDays ?? 0, unitIds: [...new Set(dto.unitIds ?? [])], note: dto.note ?? '',
    };
  }

  private view(n: SaleHandoverNotice) {
    return { ...n, fromOn: day(n.fromOn), toOn: day(n.toOn), issuedOn: day(n.issuedOn), noticeOn: day(n.noticeOn), applied: n.applied as Applied[] };
  }
}
