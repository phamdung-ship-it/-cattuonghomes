import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import { body, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { publicBase, readState, signState } from '../drive/drive.service';
import { seal, unseal } from '../intake/ai-key';
import { PrismaService } from '../prisma.service';
import { nextCode, phoneKey } from '../sale/common';
import { vnDay } from '../positions/positions';
import type { ZaloOa } from '../generated/prisma/client';
import { esmsBalance, type Http, oaInfo, permissionUrl, profile, readEvent, signatureOk, tokenCall, verifierOf, ZaloError } from './zalo';

class OaDto {
  @Transform(trim) @IsString() @MaxLength(120) label!: string;
  @Transform(trim) @IsString() @Length(1, 40, { message: 'Nhập App ID.' }) appId!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) appSecret?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) oaSecret?: string;
}

class ZnsDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) apiKey?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) secretKey?: string;
  @Transform(trim) @IsString() @MaxLength(40) oaId!: string;
  @IsBoolean() sandbox!: boolean;
}

const SCREEN = '/ket-noi-zalo';
const callbackUrl = (req?: Request) => `${publicBase(req)}/api/zalo/oauth/callback`;
const webhookUrl = (req?: Request) => `${publicBase(req)}/api/zalo/webhook`;
const log = new Logger('Zalo');

/** «Kết nối Zalo»: the Khối's OA keys and eSMS keys typed on the web, the OA login, and messages Zalo sends in. */
@Controller('zalo')
export class ZaloController {
  http: Http = (url, init) => fetch(url, init);
  // shortcut: events are handled one after another in this process so a burst from one person makes one customer; one API pod today.
  private chain: Promise<unknown> = Promise.resolve();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** What the screen shows; secrets and tokens never leave the server. */
  @Get('settings')
  @Need('system.ai')
  async settings(@Req() req: Request) {
    const [oas, zns, counts] = await Promise.all([
      this.prisma.zaloOa.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.znsSetting.findUnique({ where: { id: 1 } }),
      this.prisma.zaloFollower.groupBy({ by: ['zaloOaId'], _count: true }),
    ]);
    const followers = new Map(counts.map((c) => [c.zaloOaId, c._count]));
    return {
      callbackUrl: callbackUrl(req), webhookUrl: webhookUrl(req),
      oas: oas.map((o) => ({
        id: o.id, label: o.label, appId: o.appId, hasAppSecret: !!o.appSecret, hasOaSecret: !!o.oaSecret, oaId: o.oaId, oaName: o.oaName,
        connected: !!o.refreshToken, connectedAt: o.connectedAt, lastEventAt: o.lastEventAt, lastError: o.lastError, followers: followers.get(o.id) ?? 0,
      })),
      zns: { hasApiKey: !!zns?.apiKey, hasSecretKey: !!zns?.secretKey, oaId: zns?.oaId ?? '', sandbox: zns?.sandbox ?? true },
    };
  }

  @Post('oas')
  @Need('system.ai')
  async add(@Body(body(OaDto)) dto: OaDto, @Req() req: AuthedRequest) {
    if (!dto.appSecret) throw new BadRequestException('Nhập Khóa bí mật của ứng dụng.');
    await this.prisma.zaloOa.create({ data: { label: dto.label, appId: dto.appId, appSecret: seal(dto.appSecret), oaSecret: dto.oaSecret ? seal(dto.oaSecret) : '', updatedById: req.auth.sub } });
    return this.settings(req);
  }

  @Put('oas/:id')
  @Need('system.ai')
  async save(@Param('id', ParseUUIDPipe) id: string, @Body(body(OaDto)) dto: OaDto, @Req() req: AuthedRequest) {
    const row = await this.oa(id);
    const data: Record<string, unknown> = { label: dto.label, appId: dto.appId, updatedById: req.auth.sub };
    if (dto.appSecret) data.appSecret = seal(dto.appSecret);
    if (dto.oaSecret) data.oaSecret = seal(dto.oaSecret);
    // Tokens belong to the app that asked for them.
    if (dto.appId !== row.appId) Object.assign(data, { accessToken: null, refreshToken: null, expiresAt: null, connectedAt: null, oaId: null, oaName: '' });
    await this.prisma.zaloOa.update({ where: { id }, data });
    return this.settings(req);
  }

  @Delete('oas/:id')
  @Need('system.ai')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.oa(id);
    await this.prisma.zaloOa.delete({ where: { id } });
    return this.settings(req);
  }

  @Get('oas/:id/connect')
  @Need('system.ai')
  async connect(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const row = await this.oa(id);
    return { url: permissionUrl(row.appId, callbackUrl(req), signState(`${req.auth.sub}~${id}`)) };
  }

  /** Zalo sends the browser here after «Cho phép»; the signed state stands in for the sign-in. */
  @Get('oauth/callback')
  async callback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Req() req: Request, @Res() res: Response) {
    const back = (msg?: string) => res.redirect(`${publicBase(req)}${SCREEN}${msg ? `?loi=${encodeURIComponent(msg)}` : '?ket-noi=ok'}`);
    const [user, id] = (state ? readState(state) ?? '' : '').split('~');
    if (!user || !id) return back('Phiên kết nối đã hết hạn, bấm «Kết nối Zalo OA» lại.');
    if (!code) return back('Chưa được Zalo cho phép.');
    const row = await this.prisma.zaloOa.findUnique({ where: { id } });
    if (!row) return back('OA này đã bị xóa.');
    try {
      const t = await tokenCall(this.http, row.appId, unseal(row.appSecret), { code, grant_type: 'authorization_code', code_verifier: verifierOf(state!) });
      const info = await oaInfo(this.http, t.accessToken).catch(() => null);
      await this.prisma.zaloOa.update({
        where: { id },
        data: { accessToken: seal(t.accessToken), refreshToken: seal(t.refreshToken), expiresAt: t.expiresAt, connectedAt: new Date(), connectedById: user, oaId: info?.oa_id ?? row.oaId, oaName: info?.name ?? row.oaName, lastError: null },
      });
      return back();
    } catch (e) {
      return back(e instanceof ZaloError ? e.message : 'Không mở được khóa đã lưu, nhập lại Khóa bí mật của ứng dụng.');
    }
  }

  @Post('oas/:id/check')
  @HttpCode(200)
  @Need('system.ai')
  async check(@Param('id', ParseUUIDPipe) id: string) {
    const row = await this.oa(id);
    try {
      const info = await oaInfo(this.http, await this.token(row));
      await this.prisma.zaloOa.update({ where: { id }, data: { oaId: info.oa_id, oaName: info.name, lastError: null } });
      return { oaId: info.oa_id, name: info.name };
    } catch (e) {
      throw new BadRequestException(e instanceof ZaloError ? e.message : 'Không kiểm tra được kết nối.');
    }
  }

  @Put('zns')
  @Need('system.ai')
  async saveZns(@Body(body(ZnsDto)) dto: ZnsDto, @Req() req: AuthedRequest) {
    const data = { oaId: dto.oaId, sandbox: dto.sandbox, updatedById: req.auth.sub, ...(dto.apiKey && { apiKey: seal(dto.apiKey) }), ...(dto.secretKey && { secretKey: seal(dto.secretKey) }) };
    await this.prisma.znsSetting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    return this.settings(req);
  }

  @Post('zns/check')
  @HttpCode(200)
  @Need('system.ai')
  async checkZns() {
    const row = await this.prisma.znsSetting.findUnique({ where: { id: 1 } });
    if (!row?.apiKey || !row.secretKey) throw new BadRequestException('Nhập API Key và Secret Key của eSMS rồi lưu trước.');
    try {
      return { balance: await esmsBalance(this.http, unseal(row.apiKey), unseal(row.secretKey)) };
    } catch (e) {
      throw new BadRequestException(e instanceof ZaloError ? e.message : 'Không kiểm tra được eSMS.');
    }
  }

  /** Zalo's webhook. Answered at once: Zalo retries slow answers, and the work runs after the reply. */
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() req: Request) {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body ?? {});
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new BadRequestException('Không đọc được dữ liệu.');
    }
    const oas = await this.prisma.zaloOa.findMany({ where: { appId: String(b.app_id ?? '') } });
    const row = oas.find((o) => o.oaSecret && signatureOk(raw, req.get('x-zevent-signature'), o.appId, unseal(o.oaSecret), String(b.timestamp ?? '')));
    if (!row) throw new ForbiddenException('Sai chữ ký.');
    this.chain = this.chain.then(() => this.handle(row, b)).catch((e: Error) => log.error(`Không ghi được sự kiện ${String(b.event_name)}: ${e.message}`));
    return { ok: true };
  }

  /** For tests: wait until the events taken so far are written. */
  settled() {
    return this.chain;
  }

  private async handle(signed: ZaloOa, b: Record<string, unknown>) {
    const e = readEvent(b);
    if (!e) return;
    // One Zalo app can serve several OAs: the OA named in the event wins over the one whose secret signed it.
    const row = (e.oaId && (await this.prisma.zaloOa.findFirst({ where: { appId: signed.appId, oaId: e.oaId } }))) || signed;
    const now = new Date();
    await this.prisma.zaloOa.update({ where: { id: row.id }, data: { lastEventAt: now } });
    let f = await this.prisma.zaloFollower.findUnique({ where: { zaloOaId_uid: { zaloOaId: row.id, uid: e.uid } } });
    if (!f) {
      const p = row.refreshToken ? await this.token(row).then((t) => profile(this.http, t, e.uid)).catch(() => null) : null;
      const phone = p?.phone ? phoneKey(p.phone) : '';
      const known = phone.length >= 9 ? await this.prisma.saleCustomer.findFirst({ where: { phone }, select: { id: true } }) : null;
      const name = p?.name || `Khách Zalo ${e.uid.slice(-6)}`;
      const customerId = known?.id ?? (await this.newCustomer(name, phone, p?.address ?? '', row));
      f = await this.prisma.zaloFollower.create({ data: { zaloOaId: row.id, uid: e.uid, customerId, name } });
    }
    await this.prisma.zaloFollower.update({ where: { id: f.id }, data: { lastInAt: now } });
    const by = row.connectedById ?? row.updatedById;
    if (!f.customerId || !by) return;
    // One contact-log line per customer per day, as the Khối's app does, so a chat does not flood the log.
    const head = `Zalo OA ${row.oaName || row.label}`;
    const since = new Date(`${vnDay(now)}T00:00:00+07:00`);
    const today = await this.prisma.saleInteraction.findFirst({ where: { customerId: f.customerId, kind: 'MESSAGE', userId: by, at: { gte: since }, content: { startsWith: head } }, orderBy: { at: 'desc' } });
    const line = `${now.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })} ${e.text}`;
    if (today) await this.prisma.saleInteraction.update({ where: { id: today.id }, data: { content: `${today.content}\n${line}`.slice(-20_000) } });
    else await this.prisma.saleInteraction.create({ data: { customerId: f.customerId, userId: by, kind: 'MESSAGE', content: `${head}\n${line}`, outcome: 'Chưa liên hệ', at: now } });
  }

  private async newCustomer(name: string, phone: string, address: string, row: ZaloOa) {
    const code = await nextCode(this.prisma.saleCustomer, 'KH');
    const c = await this.prisma.saleCustomer.create({
      data: { code, name, phone, address, source: 'ZALO', note: `Tự tạo khi nhắn Zalo OA ${row.oaName || row.label}`, createdById: row.connectedById, search: searchText(code, name, phone) },
    });
    return c.id;
  }

  /** A live access token, refreshed when it is about to run out; the new refresh token replaces the used one. */
  private async token(row: ZaloOa) {
    if (!row.refreshToken) throw new ZaloError('OA chưa kết nối, bấm «Kết nối Zalo OA».');
    if (row.accessToken && row.expiresAt && row.expiresAt.getTime() > Date.now() + 60_000) return unseal(row.accessToken);
    try {
      const t = await tokenCall(this.http, row.appId, unseal(row.appSecret), { refresh_token: unseal(row.refreshToken), grant_type: 'refresh_token' });
      await this.prisma.zaloOa.update({ where: { id: row.id }, data: { accessToken: seal(t.accessToken), refreshToken: seal(t.refreshToken), expiresAt: t.expiresAt, lastError: null } });
      Object.assign(row, { accessToken: seal(t.accessToken), refreshToken: seal(t.refreshToken), expiresAt: t.expiresAt });
      return t.accessToken;
    } catch (e) {
      await this.prisma.zaloOa.update({ where: { id: row.id }, data: { lastError: (e as Error).message.slice(0, 300) } });
      throw e;
    }
  }

  private async oa(id: string) {
    const row = await this.prisma.zaloOa.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy OA.');
    return row;
  }
}
