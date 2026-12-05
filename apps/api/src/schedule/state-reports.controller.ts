import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { StateReport } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from './schedule.service';

/** NK-06: drafted on this day of the month the report is due in. */
export const STATE_REPORT_DAY = 20;
export const STATE_REPORT_OWNER = 'state-report';

/**
 * MD-14 as we read the rules until the Khối's own list replaces it: what goes to whom, and in which months
 * (calendar months, 1 = January).
 */
export const STATE_REPORTS: Record<string, { name: string; to: string; basis: string; months: number[] }> = {
  INVESTMENT: { name: 'Tình hình thực hiện dự án đầu tư', to: 'Sở Tài chính', basis: 'Luật Đầu tư 2020, Điều 72', months: [3, 6, 9, 12] },
  HOUSING: { name: 'Tình hình triển khai dự án nhà ở', to: 'Sở Xây dựng', basis: 'Luật Nhà ở 2023', months: [3, 6, 9, 12] },
  SUPERVISION: { name: 'Giám sát, đánh giá đầu tư', to: 'Sở Tài chính', basis: 'Nghị định 29/2021/NĐ-CP', months: [6, 12] },
  STATISTICS: { name: 'Thống kê thực hiện vốn đầu tư', to: 'Thống kê tỉnh', basis: 'Chế độ báo cáo thống kê', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
};
const KINDS = Object.keys(STATE_REPORTS);

class DraftDto {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsIn(KINDS) kind!: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) period!: string;
}
class NoteDto {
  @Transform(lines) @IsString() @Length(0, 8000) note!: string;
}
class SentDto {
  @IsDateString({ strict: true }) sentOn!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) sentRef?: string;
}

export interface Figure { label: string; value: string }
const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const money = (v: bigint) => `${v.toLocaleString('vi-VN')} đ`;
/** «12,5%»; a share too small to show at one decimal reads «dưới 0,1%» rather than a false «0,0%». */
const share = (r: number) => (r > 0 && r < 0.001 ? 'dưới 0,1%' : `${(r * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`);
const view = (r: StateReport) => ({ ...r, dueOn: day(r.dueOn)!, sentOn: day(r.sentOn), ...STATE_REPORTS[r.kind]! });

/** The figures every report draws on: money committed and paid, lots started, milestones reached, legal steps done. */
export async function stateFigures(prisma: PrismaService, project: string, until: string): Promise<Figure[]> {
  const end = new Date(Date.parse(until) + 86_400_000);
  const [p, contracts, spends, lots, started, milestones, reached, legal, legalDone, ncr] = await Promise.all([
    prisma.project.findUnique({ where: { code: project }, select: { totalInvestment: true } }),
    prisma.contract.findMany({ where: { projectCode: project, number: { not: null }, signedOn: { lt: end } }, select: { value: true, appendixValue: true, settledValue: true, paid: true } }),
    prisma.spendRequest.aggregate({ where: { budgetLine: { projectCode: project }, kind: { not: 'CONTRACT_PAYMENT' } }, _sum: { paidAmount: true } }),
    prisma.lot.count({ where: { projectCode: project } }),
    prisma.lot.count({ where: { projectCode: project, startOrderedOn: { lt: end } } }),
    prisma.scheduleTask.count({ where: { projectCode: project, milestone: true } }),
    prisma.scheduleTask.count({ where: { projectCode: project, milestone: true, actualFinish: { lt: end } } }),
    prisma.legalDocument.count({ where: { projectCode: project } }),
    prisma.legalDocument.count({ where: { projectCode: project, status: 'Đã xong' } }),
    prisma.inspection.count({ where: { projectCode: project, ncrNumber: { not: null }, ncrClosedAt: null } }),
  ]);
  const signed = contracts.reduce((s, c) => s + (c.settledValue ? big(c.settledValue) : big(c.value) + big(c.appendixValue)), 0n);
  const paid = contracts.reduce((s, c) => s + big(c.paid), 0n) + big(spends._sum.paidAmount);
  const total = big(p?.totalInvestment);
  return [
    { label: 'Tổng mức đầu tư', value: total ? money(total) : 'Chưa ghi' },
    { label: 'Giá trị hợp đồng đã ký', value: money(signed) },
    { label: 'Vốn đã giải ngân', value: `${money(paid)}${total ? ` (${share(Number(paid) / Number(total))} tổng mức)` : ''}` },
    { label: 'Gói thầu đã khởi công', value: `${started}/${lots}` },
    { label: 'Mốc tiến độ đã đạt', value: `${reached}/${milestones}` },
    { label: 'Thủ tục pháp lý đã xong', value: `${legalDone}/${legal}` },
    { label: 'Phiếu không phù hợp đang mở', value: String(ncr) },
  ];
}

/** The reports due in a month, for every active project; drafted once, on the 20th. */
export async function draftDue(prisma: PrismaService, today: string): Promise<StateReport[]> {
  if (Number(today.slice(8, 10)) < STATE_REPORT_DAY) return [];
  const period = today.slice(0, 7);
  const kinds = KINDS.filter((k) => STATE_REPORTS[k]!.months.includes(Number(today.slice(5, 7))));
  const projects = await prisma.project.findMany({ where: { active: true }, select: { code: true } });
  const out: StateReport[] = [];
  for (const { code } of projects) {
    for (const kind of kinds) {
      if (await prisma.stateReport.findUnique({ where: { projectCode_kind_period: { projectCode: code, kind, period } } })) continue;
      const figures = await stateFigures(prisma, code, today);
      const made = await prisma.stateReport.createMany({ data: [{ projectCode: code, kind, period, dueOn: new Date(`${period}-${STATE_REPORT_DAY}`), figures: figures as never }], skipDuplicates: true });
      if (made.count) out.push((await prisma.stateReport.findUnique({ where: { projectCode_kind_period: { projectCode: code, kind, period } } }))!);
    }
  }
  return out;
}

/** NK-06: reports to the authorities, drafted from the app's figures, signed by the approver, then sent. */
@Controller('state-reports')
export class StateReportsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.progress.update', 'pm.report.approve', 'pm.progress.view', 'pm.report.view')
  async list(@Query('project') project: string) {
    const rows = await this.prisma.stateReport.findMany({ where: { projectCode: project ?? '' }, orderBy: [{ period: 'desc' }, { kind: 'asc' }] });
    const today = vnDay(new Date());
    return { kinds: Object.entries(STATE_REPORTS).map(([key, k]) => ({ key, ...k })), rows: rows.map((r) => ({ ...view(r), overdue: r.status !== 'SENT' && day(r.dueOn)! < today })) };
  }

  /** A report drawn up by hand, for a month the schedule has not reached or a kind not due that month. */
  @Post()
  @Need('pm.progress.update')
  async draft(@Body(body(DraftDto)) dto: DraftDto) {
    if (await this.prisma.stateReport.findUnique({ where: { projectCode_kind_period: { projectCode: dto.projectCode, kind: dto.kind, period: dto.period } } })) throw new ConflictException('Báo cáo này đã có cho tháng đã chọn.');
    const figures = await stateFigures(this.prisma, dto.projectCode, vnDay(new Date()));
    return view(await this.prisma.stateReport.create({ data: { ...dto, dueOn: new Date(`${dto.period}-${STATE_REPORT_DAY}`), figures: figures as never } }));
  }

  @Patch(':id')
  @Need('pm.progress.update')
  async note(@Param('id', ParseUUIDPipe) id: string, @Body(body(NoteDto)) dto: NoteDto) {
    await this.draftOnly(id);
    return view(await this.prisma.stateReport.update({ where: { id }, data: { note: dto.note } }));
  }

  @Post(':id/refresh')
  @Need('pm.progress.update')
  async refresh(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.draftOnly(id);
    return view(await this.prisma.stateReport.update({ where: { id }, data: { figures: (await stateFigures(this.prisma, cur.projectCode, vnDay(new Date()))) as never } }));
  }

  @Post(':id/sign')
  @Need('pm.report.approve')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.draftOnly(id);
    const figures = await stateFigures(this.prisma, cur.projectCode, vnDay(new Date()));
    return view(await this.prisma.stateReport.update({ where: { id }, data: { status: 'SIGNED', figures: figures as never, signedById: req.auth.sub, signedAt: new Date() } }));
  }

  /** Signed by mistake, or the authority sent it back: a draft again. */
  @Post(':id/unsign')
  @Need('pm.report.approve')
  async unsign(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'SIGNED') throw new ConflictException('Chỉ huỷ ký được báo cáo đã ký, chưa gửi.');
    return view(await this.prisma.stateReport.update({ where: { id }, data: { status: 'DRAFT', signedById: null, signedAt: null } }));
  }

  /** Sent once the signed copy is attached, with the reference the authority's system gave it. */
  @Post(':id/sent')
  @Need('pm.progress.update')
  async sent(@Param('id', ParseUUIDPipe) id: string, @Body(body(SentDto)) dto: SentDto) {
    const cur = await this.find(id);
    if (cur.status !== 'SIGNED') throw new ConflictException('Báo cáo cần được ký trước khi gửi.');
    if (!(await this.prisma.storedFile.count({ where: { ownerType: STATE_REPORT_OWNER, ownerId: id, deletedAt: null } }))) throw new BadRequestException('Tải bản đã ký lên trước.');
    return view(await this.prisma.stateReport.update({ where: { id }, data: { status: 'SENT', sentOn: new Date(dto.sentOn), sentRef: dto.sentRef || null } }));
  }

  private async draftOnly(id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT') throw new ConflictException('Báo cáo đã ký không sửa được; huỷ ký trước.');
    return cur;
  }

  private async find(id: string) {
    const r = await this.prisma.stateReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy báo cáo.');
    return r;
  }
}
