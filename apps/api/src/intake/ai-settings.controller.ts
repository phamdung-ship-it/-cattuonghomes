import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, type OnModuleDestroy, type OnModuleInit, Put, Req, ServiceUnavailableException } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { aiBase, aiKey, aiKeySource, loadAiKey, seal, useAiKey } from './ai-key';
import { DEFAULT_MONTHLY_TOKENS, readTokensThisMonth } from './intake.service';

class CapDto {
  @IsInt() @Min(0) @Max(2_000_000_000) monthlyTokens!: number;
}
class KeyDto {
  @Transform(trim) @IsString() @Length(20, 300, { message: 'Key không hợp lệ.' }) apiKey!: string;
}

/** Seconds between re-reads of the saved key, so every api process picks up a change made on another. */
const REFRESH_MS = 60_000;

@Controller('ai-settings')
export class AiSettingsController implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit() {
    await loadAiKey(this.prisma);
    this.timer = setInterval(() => void loadAiKey(this.prisma), REFRESH_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  @Get()
  @Need('system.ai')
  async get() {
    const row = await this.prisma.aiSetting.findUnique({ where: { id: 1 } });
    const key = aiKey();
    return {
      source: aiKeySource(), hint: key ? `…${key.slice(-4)}` : null, updatedAt: row?.apiKey ? row.updatedAt : null, envKey: !!process.env.OPENAI_API_KEY,
      monthlyTokens: row?.monthlyTokens ?? DEFAULT_MONTHLY_TOKENS, usedTokens: await readTokensThisMonth(this.prisma),
    };
  }

  @Put('cap')
  @Need('system.ai')
  async cap(@Body(body(CapDto)) dto: CapDto, @Req() req: AuthedRequest) {
    await this.prisma.aiSetting.upsert({ where: { id: 1 }, create: { id: 1, monthlyTokens: dto.monthlyTokens, updatedById: req.auth.sub }, update: { monthlyTokens: dto.monthlyTokens, updatedById: req.auth.sub } });
    return this.get();
  }

  /** The key is tried against the provider before it is kept, so a typo never switches the AI off. */
  @Put()
  @Need('system.ai')
  async save(@Body(body(KeyDto)) dto: KeyDto, @Req() req: AuthedRequest) {
    const res = await fetch(`${aiBase()}/v1/models`, { headers: { authorization: `Bearer ${dto.apiKey}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res) throw new ServiceUnavailableException('Không kết nối được dịch vụ AI để kiểm tra key, thử lại sau.');
    if (res.status === 401 || res.status === 403) throw new BadRequestException('Key không đúng hoặc đã bị thu hồi.');
    if (!res.ok) throw new ServiceUnavailableException('Dịch vụ AI không xác nhận được key, thử lại sau.');
    const data = { apiKey: seal(dto.apiKey), updatedById: req.auth.sub };
    await this.prisma.aiSetting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    useAiKey(dto.apiKey);
    return this.get();
  }

  @Delete()
  @HttpCode(200)
  @Need('system.ai')
  async clear() {
    await this.prisma.aiSetting.updateMany({ where: { id: 1 }, data: { apiKey: null } });
    useAiKey('');
    return this.get();
  }
}
