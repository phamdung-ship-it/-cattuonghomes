import { Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import type { ControlAction, Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { namesOf } from '../sale/leads';
import { actionLate, daysLate, IC_SEAT, seatTitles } from './common';
import { checkLink } from './checks.controller';

const STATUSES = ['OPEN', 'DONE', 'VERIFIED'] as const;

class NoteDto {
  @Transform(lines) @IsString() @Length(2, 3000) text!: string;
}
class OptionalNoteDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 3000) text?: string;
}

/** On-time share of the recommendations due in a window: verified or reported done by the due day, over those due. */
export function onTime(rows: Pick<ControlAction, 'dueOn' | 'doneAt'>[]) {
  const closed = rows.filter((a) => a.doneAt && vnDay(a.doneAt) <= a.dueOn.toISOString().slice(0, 10)).length;
  return { due: rows.length, closed, rate: rows.length ? Math.round((closed / rows.length) * 1000) / 10 : null };
}

/**
 * IC-03 «Theo dõi sau kiểm soát»: every person sees the recommendations owned by the seats they hold, reports progress
 * and marks them done; IC-01 verifies the fix or reopens it. Internal control and BOD-01 see all.
 */
@Controller('control/actions')
@UseGuards(AccessTokenGuard)
export class ControlActionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const today = vnDay(new Date());
    const base = this.visible(req);
    const status = listParam(q.status, STATUSES);
    const text = q.q?.trim();
    const late: Prisma.ControlActionWhereInput = { status: 'OPEN', dueOn: { lt: new Date(today) } };
    const where: Prisma.ControlActionWhereInput = {
      AND: [
        base,
        status ? { status: { in: status } } : {},
        q.late === 'true' ? late : {},
        q.mine === 'true' ? { ownerSeat: { in: req.auth.positions } } : {},
        text ? { OR: [{ content: { contains: text, mode: 'insensitive' } }, { check: { code: { contains: text, mode: 'insensitive' } } }, { check: { title: { contains: text, mode: 'insensitive' } } }] } : {},
      ],
    };
    const monthStart = new Date(`${today.slice(0, 8)}01`);
    const [page, titles, open, lateCount, due, toVerify] = await Promise.all([
      paged(this.prisma.controlAction.findMany({ where, include: { check: { select: { id: true, code: true, title: true } } }, ...pageArgs(q, ['dueOn', 'createdAt'], 'dueOn:asc', 'createdAt') }), this.prisma.controlAction.count({ where })),
      seatTitles(this.prisma),
      this.prisma.controlAction.count({ where: { AND: [base, { status: 'OPEN' }] } }),
      this.prisma.controlAction.count({ where: { AND: [base, late] } }),
      this.prisma.controlAction.findMany({ where: { AND: [base, { dueOn: { gte: monthStart, lte: new Date(today) } }] }, select: { dueOn: true, doneAt: true } }),
      this.prisma.controlAction.count({ where: { AND: [base, { status: 'DONE' }] } }),
    ]);
    const findings = await this.prisma.controlFinding.findMany({ where: { id: { in: page.items.flatMap((a) => (a.findingId ? [a.findingId] : [])) } }, select: { id: true, title: true, severity: true } });
    return {
      ...page,
      items: page.items.map((a) => this.view(a, titles, today, req, findings.find((f) => f.id === a.findingId) ?? null)),
      kpi: { open, late: lateCount, toVerify, ...onTime(due) },
      canWork: can(req.auth, 'ic.work'),
    };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.find(id, req);
    const full = await this.prisma.controlAction.findUniqueOrThrow({ where: { id }, include: { check: { select: { id: true, code: true, title: true } } } });
    const finding = a.findingId ? await this.prisma.controlFinding.findUnique({ where: { id: a.findingId }, select: { id: true, title: true, severity: true } }) : null;
    const updates = full.updates as { at: string; by: string; text: string }[];
    const names = await namesOf(this.prisma, [...updates.map((u) => u.by), full.verifiedById]);
    return { ...this.view(full, await seatTitles(this.prisma), vnDay(new Date()), req, finding), updates: updates.map((u) => ({ ...u, name: names.get(u.by) ?? '' })), verifiedBy: full.verifiedById ? names.get(full.verifiedById) ?? null : null };
  }

  @Post(':id/update')
  @HttpCode(200)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const a = await this.owned(id, req);
    if (a.status === 'VERIFIED') throw new ConflictException('Kiến nghị đã đóng.');
    return this.prisma.controlAction.update({ where: { id }, data: { updates: [...(a.updates as object[]), { at: new Date().toISOString(), by: req.auth.sub, text: dto.text }] } });
  }

  @Post(':id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const a = await this.find(id, req);
    // Internal control verifies the fix, so it never reports one done itself.
    if (!req.auth.positions.includes(a.ownerSeat)) throw new ForbiddenException('Chỉ vị trí chịu trách nhiệm báo hoàn thành kiến nghị này.');
    if (a.status !== 'OPEN') throw new ConflictException('Kiến nghị đã báo hoàn thành.');
    const saved = await this.prisma.controlAction.update({ where: { id }, data: { status: 'DONE', doneAt: new Date(), updates: [...(a.updates as object[]), { at: new Date().toISOString(), by: req.auth.sub, text: dto.text }] } });
    await this.notifications.notify(await this.notifications.holdersOf(IC_SEAT), { title: `Đã khắc phục, chờ xác minh: ${a.content}`.slice(0, 300), link: `/theo-doi-kien-nghi?id=${id}` });
    return saved;
  }

  @Post(':id/verify')
  @HttpCode(200)
  @Need('ic.work')
  async verify(@Param('id', ParseUUIDPipe) id: string, @Body(body(OptionalNoteDto)) dto: OptionalNoteDto, @Req() req: AuthedRequest) {
    const a = await this.find(id, req);
    if (a.status !== 'DONE') throw new ConflictException('Chỉ xác minh kiến nghị đã báo hoàn thành.');
    return this.prisma.controlAction.update({ where: { id }, data: { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: req.auth.sub, updates: this.note(a, req, dto.text) } });
  }

  /** Internal control nudges the owner; the reminder stays in the history so a late fix shows it was chased. */
  @Post(':id/remind')
  @HttpCode(200)
  @Need('ic.work')
  async remind(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const a = await this.find(id, req);
    if (a.status !== 'OPEN') throw new ConflictException('Chỉ nhắc kiến nghị đang khắc phục.');
    await this.notifications.notify(await this.notifications.holdersOf(a.ownerSeat), { title: `Nhắc khắc phục kiến nghị: ${a.content}`.slice(0, 300), link: `/theo-doi-kien-nghi?id=${id}` });
    return this.prisma.controlAction.update({ where: { id }, data: { updates: this.note(a, req, 'Đã nhắc người chịu trách nhiệm') } });
  }

  /** The fix does not hold: back to the owner, the due day unchanged. */
  @Post(':id/reopen')
  @HttpCode(200)
  @Need('ic.work')
  async reopen(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto, @Req() req: AuthedRequest) {
    const a = await this.find(id, req);
    if (a.status !== 'DONE') throw new ConflictException('Chỉ trả lại kiến nghị đã báo hoàn thành.');
    const saved = await this.prisma.controlAction.update({ where: { id }, data: { status: 'OPEN', doneAt: null, updates: this.note(a, req, dto.text) } });
    await this.notifications.notify(await this.notifications.holdersOf(a.ownerSeat), { title: `Kiến nghị chưa đạt, cần khắc phục tiếp: ${a.content}`.slice(0, 300), body: dto.text, link: `/theo-doi-kien-nghi?id=${id}` });
    return saved;
  }

  private note(a: ControlAction, req: AuthedRequest, text?: string) {
    return text?.trim() ? [...(a.updates as object[]), { at: new Date().toISOString(), by: req.auth.sub, text: text.trim() }] : (a.updates as object[]);
  }

  private view(a: ControlAction & { check: { id: string; code: string; title: string } }, titles: Map<string, string>, today: string, req: AuthedRequest, finding: { id: string; title: string; severity: string } | null) {
    const late = actionLate(a, today);
    return { ...a, finding, checkLink: checkLink(a.check.id), ownerTitle: titles.get(a.ownerSeat) ?? a.ownerSeat, late, daysLate: late ? daysLate(a.dueOn, today) : 0, mine: req.auth.positions.includes(a.ownerSeat) };
  }

  /** Owners see their recommendations only once the check is concluded; drafts stay with internal control. */
  private visible(req: AuthedRequest): Prisma.ControlActionWhereInput {
    return can(req.auth, 'ic.view') ? {} : { ownerSeat: { in: req.auth.positions }, check: { status: 'CONCLUDED' } };
  }

  private async find(id: string, req: AuthedRequest) {
    const a = await this.prisma.controlAction.findFirst({ where: { AND: [{ id }, this.visible(req)] } });
    if (!a) throw new NotFoundException('Không tìm thấy kiến nghị.');
    return a;
  }

  private async owned(id: string, req: AuthedRequest) {
    const a = await this.find(id, req);
    if (!req.auth.positions.includes(a.ownerSeat) && !can(req.auth, 'ic.work')) throw new ForbiddenException('Chỉ vị trí chịu trách nhiệm cập nhật kiến nghị này.');
    return a;
  }
}
