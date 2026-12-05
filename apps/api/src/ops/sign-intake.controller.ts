import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { body, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { SignIntake, SignStep } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { numberLetter } from './office.controller';
import { signSlot } from './sign-slot';

const OFFICE = 'ops.letters' as const;
export const SIGN_KINDS = ['LETTER_OUT', 'REPORT', 'EXTERNAL', 'INTERNAL', 'CONTRACT', 'OTHER'] as const;
export const SIGNERS: Record<string, string> = { KSNB: 'Kiểm soát nội bộ', PC: 'Pháp chế', GD: 'Giám đốc' };
const STEPS: SignStep[] = ['RECEIVED', 'CLASSIFIED', 'SUBMITTED', 'NUMBERED', 'SEALED', 'RETURNED'];
const STAMP: Record<Exclude<SignStep, 'RECEIVED'>, 'classified' | 'submitted' | 'numbered' | 'sealed' | 'returned'> = {
  CLASSIFIED: 'classified', SUBMITTED: 'submitted', NUMBERED: 'numbered', SEALED: 'sealed', RETURNED: 'returned',
};

class IntakeDto {
  @IsIn(SIGN_KINDS) kind!: string;
  @Transform(trim) @IsString() @Length(1, 200) department!: string;
  @Transform(trim) @IsString() @Length(2, 500) title!: string;
  @IsDateString() receivedAt!: string;
  @IsBoolean() urgent!: boolean;
  @IsBoolean() keepOriginal!: boolean;
  @IsOptional() @IsUUID() letterId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) note?: string;
}

class NextDto {
  @IsOptional() @IsIn(Object.keys(SIGNERS)) signer?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 100) number?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) copies?: number;
}

/**
 * L19 «Sổ tiếp nhận trình ký»: Tiếp nhận → Phân loại → Trình → Lấy số → Đóng dấu vào sổ → Trả, each with who and when, so a
 * paper waiting at KSNB, Pháp chế or the Director is never lost. «Lấy số» numbers the linked letter out; «Đóng dấu» writes
 * the seal book.
 */
@Controller('office/sign-intake')
@UseGuards(AccessTokenGuard)
export class SignIntakeController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need(OFFICE, 'ops.letters.view')
  async list() {
    const rows = await this.prisma.signIntake.findMany({ orderBy: [{ receivedAt: 'desc' }], take: 2000 });
    const ids = rows.flatMap((r) => [r.receivedById, r.classifiedById, r.submittedById, r.numberedById, r.sealedById, r.returnedById]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const today = vnDay(new Date());
    return rows.map((r) => this.view(r, today, names));
  }

  @Post()
  @Need(OFFICE)
  async register(@Body(body(IntakeDto)) dto: IntakeDto, @Req() req: AuthedRequest) {
    if (dto.letterId) {
      const l = await this.prisma.letter.findUnique({ where: { id: dto.letterId }, select: { direction: true } });
      if (l?.direction !== 'OUT') throw new BadRequestException('Chỉ gắn với văn bản đi.');
    }
    const receivedAt = new Date(dto.receivedAt);
    const { slotAt, dueBack } = signSlot(receivedAt, await this.holidays());
    const r = await this.prisma.signIntake.create({
      data: { kind: dto.kind, department: dto.department, title: dto.title, receivedAt, urgent: dto.urgent, keepOriginal: dto.keepOriginal, letterId: dto.letterId || null, note: dto.note ?? '', slotAt, dueBack: new Date(dueBack), receivedById: req.auth.sub },
    });
    return { id: r.id, slotAt: r.slotAt, dueBack };
  }

  /** Moves the paper one step on; a step is never skipped, and a second click from another tab gets a conflict. */
  @Post(':id/next')
  @HttpCode(200)
  @Need(OFFICE)
  async next(@Param('id', ParseUUIDPipe) id: string, @Body(body(NextDto)) dto: NextDto, @Req() req: AuthedRequest) {
    const cur = await this.prisma.signIntake.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy hồ sơ trình ký.');
    const step = STEPS[STEPS.indexOf(cur.step) + 1];
    if (!step || step === 'RECEIVED') throw new ConflictException('Hồ sơ đã trả.');
    const me = req.auth.sub;
    const data: Record<string, unknown> = { step, [`${STAMP[step]}At`]: new Date(), [`${STAMP[step]}ById`]: me };
    if (step === 'CLASSIFIED') {
      if (!dto.signer) throw new BadRequestException('Chọn nơi trình ký: Kiểm soát nội bộ, Pháp chế hoặc Giám đốc.');
      data.signer = dto.signer;
    }
    if (step === 'NUMBERED') {
      const l = cur.letterId ? await this.prisma.letter.findUnique({ where: { id: cur.letterId }, select: { number: true } }) : null;
      const number = l ? l.number || (await numberLetter(this.prisma, cur.letterId!, me)) : dto.number;
      if (!number) throw new BadRequestException('Nhập số văn bản.');
      data.number = number;
    }
    return this.prisma.$transaction(async (tx) => {
      if (step === 'SEALED') {
        const seal = await tx.sealUse.create({ data: { usedOn: new Date(vnDay(new Date())), letterId: cur.letterId, document: [cur.number, cur.title].filter(Boolean).join(' '), signer: SIGNERS[cur.signer] ?? '—', copies: dto.copies ?? 1, byId: me } });
        data.sealUseId = seal.id;
      }
      const done = await tx.signIntake.updateMany({ where: { id, step: cur.step }, data });
      if (!done.count) throw new ConflictException('Hồ sơ vừa được chuyển bước.');
      return { ok: true, step, number: data.number ?? cur.number, sealUseId: data.sealUseId ?? cur.sealUseId };
    });
  }

  private async holidays() {
    return new Set((await this.prisma.holiday.findMany({ select: { day: true } })).map((h) => day(h.day)!));
  }

  private view(r: SignIntake, today: string, names: Map<string, string>) {
    const who = (u: string | null, at: Date | null) => (at ? { by: u ? names.get(u) ?? '—' : '—', at } : null);
    return {
      id: r.id, kind: r.kind, department: r.department, title: r.title, receivedAt: r.receivedAt, urgent: r.urgent, keepOriginal: r.keepOriginal, slotAt: r.slotAt, dueBack: day(r.dueBack),
      step: r.step, signer: r.signer, letterId: r.letterId, number: r.number, sealUseId: r.sealUseId, note: r.note,
      overdue: r.step !== 'RETURNED' && day(r.dueBack)! < today,
      steps: {
        RECEIVED: who(r.receivedById, r.receivedAt), CLASSIFIED: who(r.classifiedById, r.classifiedAt), SUBMITTED: who(r.submittedById, r.submittedAt),
        NUMBERED: who(r.numberedById, r.numberedAt), SEALED: who(r.sealedById, r.sealedAt), RETURNED: who(r.returnedById, r.returnedAt),
      },
    };
  }
}
