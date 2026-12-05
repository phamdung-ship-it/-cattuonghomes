import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsOptional, IsString, Length } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { listParam, pageArgs, paged, type ListQuery, textWhere } from '../common/list';
import { moneyOf, remaining } from '../contracts/money';
import type { DebtStatement, StatementStatus } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { writeSheet } from './sheets';

class IssueDto {
  @Transform(trim) @IsString() @Length(1, 300) contractor!: string;
  @IsDateString({ strict: true }) asOf!: string;
}

class AnswerDto {
  @IsBoolean() agree!: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 2000) note?: string;
}

export interface StatementLine {
  contractId: string; projectCode: string; number: string; name: string;
  value: string; accepted: string; paid: string; retention: string; owed: string | null; misa: string | null;
}

const STATUSES: StatementStatus[] = ['PENDING', 'CONFIRMED', 'DISPUTED'];
const vn = (d: string) => d.split('-').reverse().join('/');
const sum = (lines: StatementLine[], k: 'owed' | 'misa') => lines.reduce((s, l) => s + BigInt(l[k] ?? '0'), 0n).toString();
const view = (s: DebtStatement) => {
  const lines = s.lines as unknown as StatementLine[];
  return { id: s.id, contractor: s.contractor, asOf: day(s.asOf)!, status: s.status, partnerNote: s.partnerNote, answeredAt: s.answeredAt, createdAt: s.createdAt, lines, owed: sum(lines, 'owed'), misa: sum(lines, 'misa') };
};

async function sendSheet(res: Response, s: DebtStatement) {
  const v = view(s);
  const rows = v.lines.map((l) => ({ project: l.projectCode, number: l.number, name: l.name, value: Number(l.value), accepted: Number(l.accepted), paid: Number(l.paid), retention: Number(l.retention), owed: l.owed === null ? null : Number(l.owed), misa: l.misa === null ? null : Number(l.misa) }));
  rows.push({ project: '', number: '', name: 'Tổng cộng', value: 0, accepted: 0, paid: 0, retention: 0, owed: Number(v.owed), misa: Number(v.misa) });
  const buffer = await writeSheet(`Đối chiếu ${vn(v.asOf).replaceAll('/', '-')}`, [
    { header: 'Dự án', key: 'project', width: 10 }, { header: 'Số hợp đồng', key: 'number', width: 22 }, { header: 'Tên hợp đồng', key: 'name', width: 40 },
    { header: 'Giá trị hợp đồng', key: 'value' }, { header: 'Khối lượng nghiệm thu', key: 'accepted' }, { header: 'Đã thanh toán', key: 'paid' },
    { header: 'Giữ lại bảo hành', key: 'retention' }, { header: 'Còn phải trả theo sổ', key: 'owed' }, { header: 'Số kế toán (MISA)', key: 'misa' },
  ], rows);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="bien-ban-doi-chieu-${day(s.asOf)}.xlsx"`);
  res.end(buffer);
}

/** FI-04 «Biên bản đối chiếu công nợ điện tử»: FIN-02 issues one per contractor and day; the contractor answers it through its own account. */
@Controller('finance/debt-statements')
export class DebtStatementsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('fin.view', 'fin.pay')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const status = listParam(q.status, STATUSES);
    const where = { ...(status && { status: { in: status } }), ...textWhere(q.q, ['contractor', 'partnerNote']) };
    const page = await paged(this.prisma.debtStatement.findMany({ where, ...pageArgs(q, ['asOf', 'contractor', 'status', 'createdAt'], 'createdAt:desc') }), this.prisma.debtStatement.count({ where }));
    const counts = Object.fromEntries((await this.prisma.debtStatement.groupBy({ by: ['status'], _count: true })).map((g) => [g.status, g._count]));
    return { ...page, items: page.items.map(view), counts, canIssue: can(req.auth, 'fin.pay') };
  }

  /** The contractors with a signed contract, to pick from. */
  @Get('contractors')
  @Need('fin.pay')
  async contractors() {
    const rows = await this.prisma.contract.findMany({ where: { number: { not: null }, status: { not: 'DRAFT' } }, select: { contractor: true }, distinct: ['contractor'], orderBy: { contractor: 'asc' } });
    return rows.map((r) => r.contractor);
  }

  @Post()
  @Need('fin.pay')
  async issue(@Body(body(IssueDto)) dto: IssueDto, @Req() req: AuthedRequest) {
    const name = fold(dto.contractor);
    const contracts = (await this.prisma.contract.findMany({
      where: { number: { not: null }, status: { not: 'DRAFT' } },
      include: { payments: { where: { status: 'APPROVED', periodTo: { lte: new Date(dto.asOf) } }, select: { number: true, completed: true, retention: true } } },
      orderBy: [{ projectCode: 'asc' }, { number: 'asc' }],
    })).filter((c) => fold(c.contractor) === name);
    if (!contracts.length) throw new BadRequestException('Đối tác này chưa có hợp đồng đã ký để đối chiếu.');
    const ledger = await this.prisma.ledgerDebt.findMany({ where: { contractNumber: { in: contracts.map((c) => c.number!) }, asOf: { lte: new Date(dto.asOf) } }, orderBy: { asOf: 'desc' } });
    const lines: StatementLine[] = contracts.map((c) => {
      const last = [...c.payments].sort((a, b) => b.number - a.number)[0];
      return {
        contractId: c.id, projectCode: c.projectCode, number: c.number!, name: c.name,
        value: (BigInt(c.value.toFixed(0)) + BigInt(c.appendixValue?.toFixed(0) ?? '0')).toString(),
        accepted: last?.completed.toFixed(0) ?? '0',
        // shortcut: paid is the book's figure today, not as of the statement day; replay SpendPayment by date if partners ask for back-dated statements.
        paid: c.paid.toFixed(0),
        retention: c.payments.reduce((s, p) => s + BigInt(p.retention.toFixed(0)), 0n).toString(),
        owed: remaining(moneyOf(c))?.toString() ?? null,
        misa: ledger.find((l) => l.contractNumber === c.number)?.amount.toFixed(0) ?? null,
      };
    });
    const saved = await this.prisma.debtStatement.create({ data: { contractor: contracts[0]!.contractor, asOf: new Date(dto.asOf), lines: lines as never, createdById: req.auth.sub } });
    const partners = (await this.prisma.user.findMany({ where: { contractor: { not: null }, status: 'ACTIVE' }, select: { id: true, contractor: true } })).filter((u) => fold(u.contractor!) === name);
    await this.notifications.notify(partners.map((u) => u.id), { title: `Biên bản đối chiếu công nợ đến ngày ${vn(dto.asOf)} chờ xác nhận`, link: '/doi-chieu-cong-no' });
    return view(saved);
  }

  @Get(':id/xlsx')
  @Need('fin.view', 'fin.pay')
  async file(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const s = await this.prisma.debtStatement.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy biên bản đối chiếu.');
    await sendSheet(res, s);
  }

  /** Withdrawn only while the contractor has not answered: an answered statement is the record. */
  @Delete(':id')
  @Need('fin.pay')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.prisma.debtStatement.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy biên bản đối chiếu.');
    if (s.status !== 'PENDING') throw new ConflictException('Đối tác đã trả lời biên bản này, không xoá được.');
    await this.prisma.debtStatement.delete({ where: { id } });
    return { ok: true };
  }
}

/** The contractor's side: only statements issued to the company named on its own account. */
@Controller('partner/debt-statements')
export class PartnerStatementsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @Need('fin.partner')
  async list(@Req() req: AuthedRequest) {
    // An account holding every right (the administrator) but tied to no contractor simply has no statements.
    const contractor = (await this.prisma.user.findUnique({ where: { id: req.auth.sub }, select: { contractor: true } }))?.contractor;
    if (!contractor) return [];
    const name = fold(contractor);
    const rows = await this.prisma.debtStatement.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.filter((s) => fold(s.contractor) === name).map(view);
  }

  @Get(':id/xlsx')
  @Need('fin.partner')
  async file(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    await sendSheet(res, await this.own(id, req.auth.sub));
  }

  @Post(':id/answer')
  @Need('fin.partner')
  async answer(@Param('id', ParseUUIDPipe) id: string, @Body(body(AnswerDto)) dto: AnswerDto, @Req() req: AuthedRequest) {
    const s = await this.own(id, req.auth.sub);
    if (s.status !== 'PENDING') throw new ConflictException('Biên bản này đã được trả lời.');
    if (!dto.agree && !dto.note) throw new BadRequestException('Ghi rõ số liệu chưa đúng để kế toán đối chiếu lại.');
    const saved = await this.prisma.debtStatement.update({ where: { id }, data: { status: dto.agree ? 'CONFIRMED' : 'DISPUTED', partnerNote: dto.note ?? '', answeredAt: new Date(), answeredById: req.auth.sub } });
    const finance = await this.notifications.holdersOf('HOME-FIN-02');
    await this.notifications.notify([...finance, s.createdById], {
      title: `${s.contractor} ${dto.agree ? 'đã xác nhận' : 'có ý kiến về'} biên bản đối chiếu công nợ đến ngày ${vn(day(s.asOf)!)}`,
      body: dto.note || undefined,
      link: '/cong-no?tab=statements',
    });
    return view(saved);
  }

  private async company(userId: string) {
    const name = (await this.prisma.user.findUnique({ where: { id: userId }, select: { contractor: true } }))?.contractor;
    if (!name) throw new ForbiddenException('Chỉ tài khoản nhà thầu mới xem được biên bản đối chiếu công nợ.');
    return fold(name);
  }

  private async own(id: string, userId: string) {
    const name = await this.company(userId);
    const s = await this.prisma.debtStatement.findUnique({ where: { id } });
    // Another company's statement answers as missing, so ids cannot be probed.
    if (!s || fold(s.contractor) !== name) throw new NotFoundException('Không tìm thấy biên bản đối chiếu.');
    return s;
  }
}
