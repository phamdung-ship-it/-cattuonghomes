import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { IntercompanyMove, IntercompanyTransfer } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { nextCode } from '../sale/common';
import { day } from '../schedule/schedule.service';
import { bankAccountsOf } from './cash.controller';
import { transferStatus } from './management';

const STATUSES = ['PLANNED', 'IN_PROGRESS', 'DONE'] as const;
/** «Loại giao dịch» of the Khối's app, plus a move between two accounts of the same company. */
const SCOPES = ['BLOCK', 'GROUP', 'ACCOUNT'] as const;
type Status = (typeof STATUSES)[number];

class TransferFields {
  @IsOptional() @IsString() @Length(1, 20) fromEntityCode?: string;
  @IsOptional() @IsString() @Length(1, 20) toEntityCode?: string;
  @IsOptional() @IsUUID() fromAccountId?: string | null;
  @IsOptional() @IsUUID() toAccountId?: string | null;
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsNumberString({ no_symbols: true }) amount?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) content?: string;
  @IsOptional() @IsIn(STATUSES) status?: Status;
  @IsOptional() @IsIn(SCOPES) scope?: (typeof SCOPES)[number];
  /** Both given: one more actual move, as «Thêm lần thực hiện» does. */
  @IsOptional() @IsDateString({ strict: true }) actualOn?: string | null;
  @IsOptional() @IsNumberString({ no_symbols: true }) actualAmount?: string | null;
}

class MoveDto {
  @IsDateString({ strict: true }) on!: string;
  @IsNumberString({ no_symbols: true }) amount!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
/** Closed by hand as done while less than planned moved; otherwise the status follows the moves. */
const closedShort = (t: IntercompanyTransfer) => t.status === 'DONE' && big(t.actualAmount) < big(t.amount);

class CreateTransfer extends TransferFields {
  @IsString() @Length(1, 20) declare fromEntityCode: string;
  @IsString() @Length(1, 20) declare toEntityCode: string;
  @Matches(/^\d{4}-\d{2}$/) declare month: string;
  @IsNumberString({ no_symbols: true }) declare amount: string;
}

/** FIN-10 «Giao dịch nội bộ»: money planned to move between two legal entities of the Khối in a month, and what moved. */
@Controller('finance/intercompany')
export class IntercompanyController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('fin.view', 'fin.cash')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const status = listParam(q.status, STATUSES);
    const where = { ...searchWhere(q.q), ...(q.month && /^\d{4}-\d{2}$/.test(q.month) && { month: q.month }), ...(status && { status: { in: status } }), ...(q.entity && { OR: [{ fromEntityCode: q.entity }, { toEntityCode: q.entity }] }) };
    const [page, sums, byStatus] = await Promise.all([
      paged(this.prisma.intercompanyTransfer.findMany({ where, include: { moves: { orderBy: { on: 'asc' } } }, ...pageArgs(q, ['code', 'month', 'amount', 'status', 'actualOn'], 'month:desc', 'code') }), this.prisma.intercompanyTransfer.count({ where })),
      this.prisma.intercompanyTransfer.aggregate({ where, _sum: { amount: true, actualAmount: true } }),
      this.prisma.intercompanyTransfer.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: true }),
    ]);
    return {
      ...page, items: await this.decorate(page.items),
      counts: Object.fromEntries(STATUSES.map((s) => [s, byStatus.find((b) => b.status === s)?._count ?? 0])),
      totals: { amount: sums._sum.amount?.toFixed(0) ?? '0', actualAmount: sums._sum.actualAmount?.toFixed(0) ?? '0' },
      canEdit: can(req.auth, 'fin.cash'),
    };
  }

  @Post()
  @Need('fin.cash')
  async create(@Body(body(CreateTransfer)) dto: CreateTransfer, @Req() req: AuthedRequest) {
    const { move, closed, ...data } = await this.check(dto);
    const t = await this.prisma.intercompanyTransfer.create({ data: { ...data, code: await nextCode(this.prisma.intercompanyTransfer, 'GDNB'), createdById: req.auth.sub } as never })
      .catch((e) => friendlyWriteError(e));
    if (move) await this.prisma.intercompanyMove.create({ data: { ...move, transferId: t.id, createdById: req.auth.sub } });
    return this.roll(t.id, closed);
  }

  @Patch(':id')
  @Need('fin.cash')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(TransferFields)) dto: TransferFields, @Req() req: AuthedRequest) {
    const cur = await this.transfer(id);
    const { move, closed, ...data } = await this.check(dto, cur);
    await this.prisma.intercompanyTransfer.update({ where: { id }, data: data as never }).catch((e) => friendlyWriteError(e));
    if (move) await this.prisma.intercompanyMove.create({ data: { ...move, transferId: id, createdById: req.auth.sub } });
    return this.roll(id, closed);
  }

  /** «Thêm lần thực hiện»: each actual move is its own row; done, left and status roll up from them. */
  @Post(':id/moves')
  @Need('fin.cash')
  async addMove(@Param('id', ParseUUIDPipe) id: string, @Body(body(MoveDto)) dto: MoveDto, @Req() req: AuthedRequest) {
    const cur = await this.transfer(id);
    if (BigInt(dto.amount) <= 0n) throw new BadRequestException('Số tiền thực hiện phải lớn hơn 0.');
    await this.prisma.intercompanyMove.create({ data: { transferId: id, on: new Date(dto.on), amount: dto.amount, note: dto.note ?? '', createdById: req.auth.sub } });
    return this.roll(id, closedShort(cur));
  }

  @Delete(':id/moves/:moveId')
  @Need('fin.cash')
  async removeMove(@Param('id', ParseUUIDPipe) id: string, @Param('moveId', ParseUUIDPipe) moveId: string) {
    const cur = await this.transfer(id);
    const { count } = await this.prisma.intercompanyMove.deleteMany({ where: { id: moveId, transferId: id } });
    if (!count) throw new NotFoundException('Không tìm thấy lần thực hiện.');
    return this.roll(id, closedShort(cur));
  }

  @Delete(':id')
  @Need('fin.cash')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.transfer(id);
    await this.prisma.intercompanyTransfer.delete({ where: { id } });
    return { ok: true };
  }

  private async transfer(id: string) {
    const t = await this.prisma.intercompanyTransfer.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy giao dịch nội bộ.');
    return t;
  }

  /** Rolls the moves up into what the transfer shows and the reports read: total done, last day, status. */
  private async roll(id: string, closed: boolean) {
    const moves = await this.prisma.intercompanyMove.findMany({ where: { transferId: id }, orderBy: { on: 'asc' } });
    const t = await this.transfer(id);
    const actual = moves.reduce((s, m) => s + big(m.amount), 0n);
    const saved = await this.prisma.intercompanyTransfer.update({
      where: { id },
      data: { actualAmount: actual ? actual.toString() : null, actualOn: moves.at(-1)?.on ?? null, status: transferStatus(closed && actual > 0n ? 'DONE' : 'PLANNED', big(t.amount), actual) },
    });
    return (await this.decorate([{ ...saved, moves }]))[0]!;
  }

  /** The Khối's rules: two different entities, each account its own entity's, an actual date and amount once it moves. */
  private async check(dto: TransferFields, cur?: IntercompanyTransfer) {
    const v = {
      fromEntityCode: dto.fromEntityCode ?? cur!.fromEntityCode, toEntityCode: dto.toEntityCode ?? cur!.toEntityCode,
      fromAccountId: dto.fromAccountId !== undefined ? dto.fromAccountId : cur?.fromAccountId ?? null, toAccountId: dto.toAccountId !== undefined ? dto.toAccountId : cur?.toAccountId ?? null,
      month: dto.month ?? cur!.month, amount: dto.amount ?? cur!.amount.toFixed(0), content: dto.content ?? cur?.content ?? '',
      scope: dto.scope ?? cur?.scope ?? 'BLOCK',
    };
    const move = dto.actualOn && dto.actualAmount ? { on: new Date(dto.actualOn), amount: dto.actualAmount } : null;
    const actual = big(cur?.actualAmount) + BigInt(move?.amount ?? 0);
    const same = v.scope === 'ACCOUNT';
    if (same !== (v.fromEntityCode === v.toEntityCode)) throw new BadRequestException(same ? 'Luân chuyển giữa các tài khoản chỉ trong cùng một pháp nhân.' : 'Pháp nhân chuyển và pháp nhân nhận phải khác nhau.');
    const found = await this.prisma.legalEntity.count({ where: { code: { in: [v.fromEntityCode, v.toEntityCode] }, active: true } });
    if (found !== (same ? 1 : 2)) throw new BadRequestException('Pháp nhân chuyển hoặc nhận không có hoặc đã ngừng dùng.');
    if (BigInt(v.amount) <= 0n) throw new BadRequestException('Số tiền kế hoạch phải lớn hơn 0.');
    if (move && BigInt(move.amount) <= 0n) throw new BadRequestException('Số tiền thực hiện phải lớn hơn 0.');
    if (dto.status && dto.status !== 'PLANNED' && actual <= 0n) throw new BadRequestException('Đang thực hiện hoặc đã hoàn thành cần ít nhất một lần thực hiện.');
    if (v.fromAccountId && v.fromAccountId === v.toAccountId) throw new BadRequestException('Tài khoản chuyển và tài khoản nhận không được trùng nhau.');
    const list = await bankAccountsOf(this.prisma);
    const accounts = new Map(list.map((a) => [a.id, a]));
    for (const [id, entity, what] of [[v.fromAccountId, v.fromEntityCode, 'tài khoản chuyển'], [v.toAccountId, v.toEntityCode, 'tài khoản nhận']] as const) {
      // A company of the Group outside the Khối has no account registered here, so only such a side may go without one.
      if (!id && (v.scope !== 'GROUP' || list.some((a) => a.entity?.code === entity))) throw new BadRequestException(`Chọn ${what}.`);
      if (id && accounts.get(id)?.entity?.code !== entity) throw new BadRequestException(`${what[0]!.toUpperCase()}${what.slice(1)} không thuộc pháp nhân đã chọn.`);
    }
    const closed = dto.status === 'DONE' || (!dto.status && !!cur && closedShort(cur));
    return { ...v, move, closed, search: searchText(v.fromEntityCode, v.toEntityCode, v.content, v.month) };
  }

  private async decorate(rows: (IntercompanyTransfer & { moves: IntercompanyMove[] })[]) {
    const [entities, accounts] = await Promise.all([this.prisma.legalEntity.findMany({ select: { code: true, name: true } }), bankAccountsOf(this.prisma)]);
    const name = new Map(entities.map((e) => [e.code, e.name]));
    const account = new Map(accounts.map((a) => [a.id, `${a.bank} ${a.number}`]));
    return rows.map((t) => ({
      ...t, amount: t.amount.toFixed(0), actualAmount: t.actualAmount?.toFixed(0) ?? null, actualOn: day(t.actualOn),
      remaining: (big(t.amount) > big(t.actualAmount) ? big(t.amount) - big(t.actualAmount) : 0n).toString(),
      moves: t.moves.map((m) => ({ id: m.id, on: day(m.on), amount: m.amount.toFixed(0), note: m.note })),
      fromName: name.get(t.fromEntityCode) ?? t.fromEntityCode, toName: name.get(t.toEntityCode) ?? t.toEntityCode,
      fromAccount: t.fromAccountId ? account.get(t.fromAccountId) ?? null : null, toAccount: t.toAccountId ? account.get(t.toAccountId) ?? null : null,
    }));
  }
}
