import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { holdsAny } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DIGITAL_STAFF, type DigitalStaff } from '../catalog/digital-staff';
import { PrismaService } from '../prisma.service';
import { STAFF_JOBS } from './jobs';
import { staffActive } from './state';
import { StaffWorker } from './worker';

class ReviewDto {
  @IsOptional() @IsString() @Length(0, 1000) @Transform(trim) note?: string;
}

/** The owner, the seats named beside it in Phụ lục I («giám sát», «phê duyệt», «báo cáo»), the Giám đốc Khối. */
export const seatsOf = (s: DigitalStaff) => [s.owner, ...[...s.ownerNote.matchAll(/\b([A-Z]{2,3}-\d{2})\b/g)].map((m) => `HOME-${m[1]}`), 'HOME-BOD-01'];
const mayRead = (auth: AuthedRequest['auth'], s: DigitalStaff) => auth.admin || holdsAny(auth, ...seatsOf(s));
const mayReview = (auth: AuthedRequest['auth'], s: DigitalStaff) => auth.admin || holdsAny(auth, s.owner, 'HOME-BOD-01');
const staffOf = (code: string) => DIGITAL_STAFF.find((s) => s.code === code);

/** What the digital staff drafted, for the seats that answer for it (QC-14: a person accepts or sends it back). */
@Controller('digital-staff-work')
@UseGuards(AccessTokenGuard)
export class DigitalStaffWorkController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(StaffWorker) private readonly worker: StaffWorker) {}

  /** The duties of each staff with their schedule, for the management screen. */
  @Get('jobs')
  jobs() {
    return STAFF_JOBS.map(({ staff, key, name, hour, weekday }) => ({ staff, key, name, hour, weekday: weekday ?? null }));
  }

  @Get()
  async list(@Query('staff') staff: string | undefined, @Query('status') status: string | undefined, @Req() req: AuthedRequest) {
    const visible = DIGITAL_STAFF.filter((s) => mayRead(req.auth, s)).map((s) => s.code);
    const codes = staff ? visible.filter((c) => c === staff) : visible;
    const rows = await this.prisma.digitalStaffWork.findMany({
      where: { staffCode: { in: codes }, ...(status && { status: { in: status.split(',') } }) },
      omit: { body: true }, orderBy: { createdAt: 'desc' }, take: 300,
    });
    return rows.map((r) => ({ ...r, staffName: staffOf(r.staffCode)?.name ?? r.staffCode, canReview: mayReview(req.auth, staffOf(r.staffCode)!) }));
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const w = await this.prisma.digitalStaffWork.findUnique({ where: { id } });
    const s = w && staffOf(w.staffCode);
    if (!w || !s) throw new NotFoundException('Không tìm thấy việc này.');
    if (!mayRead(req.auth, s)) throw new ForbiddenException('Việc này thuộc vị trí khác phụ trách.');
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [w.triggeredBy, w.reviewedBy].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return { ...w, staffName: s.name, owner: s.owner, canReview: mayReview(req.auth, s), triggeredByName: w.triggeredBy ? names.get(w.triggeredBy) ?? '' : '', reviewedByName: w.reviewedBy ? names.get(w.reviewedBy) ?? '' : '' };
  }

  /** «Chạy ngay»: the owner tries the staff now, as for the trial run (§2.3 «thử việc»). */
  @Post('run/:staff')
  async run(@Param('staff') staffCode: string, @Req() req: AuthedRequest) {
    const s = staffOf(staffCode);
    if (!s) throw new NotFoundException('Không có nhân sự số này.');
    if (!mayReview(req.auth, s)) throw new ForbiddenException('Chỉ vị trí phụ trách hoặc Giám đốc Khối cho nhân sự số chạy.');
    if (!(await staffActive(this.prisma, s.code))) throw new ConflictException(`${s.name} đang tạm dừng; cho hoạt động lại rồi chạy.`);
    if (!STAFF_JOBS.some((j) => j.staff === s.code)) throw new BadRequestException(`${s.name} chưa có việc chạy tự động.`);
    const works = await this.worker.runNow(s.code, req.auth.sub);
    return works.map(({ body: _, ...w }) => w);
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReviewDto)) dto: ReviewDto, @Req() req: AuthedRequest) {
    return this.review(id, 'ACCEPTED', dto.note ?? '', req);
  }

  @Post(':id/return')
  @HttpCode(200)
  back(@Param('id', ParseUUIDPipe) id: string, @Body(body(ReviewDto)) dto: ReviewDto, @Req() req: AuthedRequest) {
    if (!dto.note?.trim()) throw new BadRequestException('Ghi lý do trả lại để nhân sự số làm đúng hơn lần sau.');
    return this.review(id, 'RETURNED', dto.note, req);
  }

  private async review(id: string, status: 'ACCEPTED' | 'RETURNED', note: string, req: AuthedRequest) {
    const w = await this.prisma.digitalStaffWork.findUnique({ where: { id }, select: { staffCode: true, status: true } });
    const s = w && staffOf(w.staffCode);
    if (!w || !s) throw new NotFoundException('Không tìm thấy việc này.');
    if (!mayReview(req.auth, s)) throw new ForbiddenException('Chỉ vị trí phụ trách xem xét việc của nhân sự số này.');
    if (w.status !== 'NEW') throw new ConflictException('Việc này đã được xem xét.');
    const { body: _, ...saved } = await this.prisma.digitalStaffWork.update({ where: { id }, data: { status, note, reviewedBy: req.auth.sub, reviewedAt: new Date() } });
    return saved;
  }
}
