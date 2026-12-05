import { Body, Controller, ForbiddenException, HttpCode, HttpException, HttpStatus, Inject, Post } from '@nestjs/common';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, ValidateIf } from 'class-validator';
import type { SaleLeadSource } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { GROUPS } from './ban';
import { banRules } from './ban-rules';
import { banLead } from './leads';

const FORM_SOURCES: SaleLeadSource[] = ['WEBSITE', 'FACEBOOK', 'ZALO', 'ADS', 'EVENT'];

class IntakeDto {
  @Transform(trim) @IsString() @Length(16, 100) key!: string;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @Transform(trim) @IsString() @Length(9, 20, { message: 'Số điện thoại không hợp lệ.' }) phone!: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: IntakeDto) => !!o.email) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @IsIn(FORM_SOURCES) source?: SaleLeadSource;
  @IsOptional() @IsIn(GROUPS) group?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) interest?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) message?: string;
  /** Nghị định 13/2023: the form must ask for consent before it may send. */
  @IsBoolean() @Equals(true, { message: 'Cần khách đồng ý được tư vấn.' }) consent!: boolean;
}

/**
 * QT-03 step 4: a Ban project's web forms post here, unauthenticated, with the project's key. The lead lands with the form's
 * source, fixed, and waits for marketing to screen it. Out-of-hours auto-replies are not sent (no Zalo or SMS account).
 */
@Controller('sale/intake')
export class SaleLeadIntakeController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Post()
  @HttpCode(202)
  async intake(@Body(body(IntakeDto)) dto: IntakeDto) {
    const s = await this.prisma.saleSetting.findUnique({ where: { intakeKey: dto.key }, select: { projectCode: true, owner: true } });
    if (!s || s.owner !== 'BAN') throw new ForbiddenException('Biểu mẫu không hợp lệ.');
    const { crm } = await banRules(this.prisma, s.projectCode);
    const now = new Date();
    const recent = await this.prisma.saleLead.count({ where: { projectCode: s.projectCode, viaForm: true, createdAt: { gte: new Date(now.getTime() - 3_600_000) } } });
    if (recent >= crm.intakePerHour) throw new HttpException('Biểu mẫu đang nhận quá nhiều yêu cầu, vui lòng thử lại sau.', HttpStatus.TOO_MANY_REQUESTS);
    await banLead(this.prisma, this.notifications, {
      name: dto.name, phone: dto.phone, email: dto.email ?? '', source: dto.source ?? 'WEBSITE', projectCode: s.projectCode, group: dto.group ?? null, campaignId: null, agentId: null,
      assignedToId: null, budget: null, interest: dto.interest ?? '', note: dto.message ?? '', consent: true,
    }, { userId: null, agent: null, viaForm: true }, now);
    // The same answer whether the lead was new or merged, so the form cannot be used to learn who is a customer.
    return { ok: true };
  }
}
