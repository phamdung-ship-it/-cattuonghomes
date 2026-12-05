import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Post, Put, Query, Req, Res } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { seal, unseal } from '../intake/ai-key';
import { PrismaService } from '../prisma.service';
import { DriveService, publicBase, readState, redirectUri, signState } from './drive.service';
import { consentUrl, DriveError, exchangeCode, folderIdOf, parseServiceAccount } from './google';

class SaveDto {
  @IsIn(['SERVICE_ACCOUNT', 'OAUTH']) kind!: 'SERVICE_ACCOUNT' | 'OAUTH';
  @Transform(trim) @IsString() @Length(1, 500, { message: 'Nhập đường dẫn thư mục Google Drive.' }) folder!: string;
  @IsOptional() @IsString() @MaxLength(20_000) serviceAccountJson?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) clientId?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) clientSecret?: string;
  @IsBoolean() enabled!: boolean;
}

const SCREEN = '/dong-bo-drive';

@Controller('drive')
export class DriveController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DriveService) private readonly drive: DriveService,
  ) {}

  /** Only what the screen shows; keys, secrets and the refresh token never leave the server. */
  @Get('settings')
  @Need('system.ai')
  async get(@Req() req: Request) {
    const row = await this.drive.settings();
    return {
      kind: row?.kind ?? null, folderId: row?.rootFolderId ?? null, enabled: row?.enabled ?? false,
      serviceAccountEmail: row?.serviceAccountEmail ?? null, clientId: row?.clientId ?? null, hasClientSecret: !!row?.clientSecret,
      connected: !!this.drive.credentials(row), redirectUri: redirectUri(req),
      lastRunAt: row?.lastRunAt ?? null, lastError: row?.lastError ?? null, ...(await this.drive.counts()),
    };
  }

  @Put('settings')
  @Need('system.ai')
  async save(@Body(body(SaveDto)) dto: SaveDto, @Req() req: AuthedRequest) {
    const row = await this.drive.settings();
    const rootFolderId = folderIdOf(dto.folder);
    if (!rootFolderId) throw new BadRequestException('Đường dẫn thư mục Google Drive không hợp lệ.');
    const data: Record<string, unknown> = { kind: dto.kind, rootFolderId, enabled: dto.enabled, updatedById: req.auth.sub };
    if (dto.kind === 'SERVICE_ACCOUNT') {
      if (dto.serviceAccountJson) {
        const sa = parseServiceAccount(dto.serviceAccountJson);
        if (!sa) throw new BadRequestException('Tệp không phải khoá tài khoản dịch vụ Google (.json).');
        Object.assign(data, { serviceAccountKey: seal(JSON.stringify(sa)), serviceAccountEmail: sa.client_email });
      } else if (!row?.serviceAccountKey) throw new BadRequestException('Chọn tệp khoá .json.');
    } else {
      const clientId = dto.clientId || row?.clientId;
      if (!clientId || !(dto.clientSecret || row?.clientSecret)) throw new BadRequestException('Nhập Client ID và Client Secret.');
      if (dto.clientSecret) data.clientSecret = seal(dto.clientSecret);
      // A refresh token belongs to the client that asked for it.
      if (clientId !== row?.clientId) Object.assign(data, { clientId, refreshToken: null });
    }
    // Copies made under another root are left there; every paper is sent again to the new one.
    if (row?.rootFolderId && row.rootFolderId !== rootFolderId) await this.prisma.driveSync.deleteMany({});
    await this.prisma.driveSetting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    return this.get(req);
  }

  @Post('check')
  @HttpCode(200)
  @Need('system.ai')
  async check() {
    const row = await this.drive.settings();
    const client = this.drive.clientFor(row);
    if (!client || !row?.rootFolderId) throw new BadRequestException('Chưa kết nối Google Drive.');
    try {
      return { ok: true, folderName: await client.check(row.rootFolderId) };
    } catch (e) {
      throw new BadRequestException(e instanceof DriveError ? e.message : 'Không kiểm tra được kết nối.');
    }
  }

  @Post('sync')
  @HttpCode(200)
  @Need('system.ai')
  async sync(@Req() req: Request) {
    await this.drive.retryNow();
    return this.get(req);
  }

  @Get('oauth/start')
  @Need('system.ai')
  async start(@Req() req: AuthedRequest) {
    const row = await this.drive.settings();
    if (row?.kind !== 'OAUTH' || !row.clientId || !row.clientSecret) throw new BadRequestException('Nhập Client ID, Client Secret và lưu trước.');
    return { url: consentUrl(row.clientId, redirectUri(req), signState(req.auth.sub)) };
  }

  /** Google sends the browser here without our cookie guarantees; the signed state stands in for the sign-in. */
  @Get('oauth/callback')
  async callback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Query('error') error: string | undefined, @Req() req: Request, @Res() res: Response) {
    const back = (msg?: string) => res.redirect(`${publicBase(req)}${SCREEN}${msg ? `?loi=${encodeURIComponent(msg)}` : '?ket-noi=ok'}`);
    const user = state ? readState(state) : null;
    if (!user) return back('Phiên kết nối đã hết hạn, bấm «Kết nối với Google» lại.');
    if (error || !code) return back('Chưa được Google cho phép.');
    const row = await this.drive.settings();
    if (!row?.clientId || !row.clientSecret) return back('Nhập Client ID, Client Secret và lưu trước.');
    try {
      const token = await exchangeCode(this.drive.http, row.clientId, unseal(row.clientSecret), code, redirectUri(req));
      if (!token) return back('Google không trả về quyền dùng lâu dài, bấm «Kết nối với Google» lại.');
      await this.prisma.driveSetting.update({ where: { id: 1 }, data: { refreshToken: seal(token), updatedById: user, lastError: null } });
      return back();
    } catch (e) {
      return back(e instanceof DriveError ? e.message : 'Không mở được Client Secret đã lưu, nhập lại.');
    }
  }
}
