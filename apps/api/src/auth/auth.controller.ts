import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UnauthorizedException, UseGuards, ValidationPipe } from '@nestjs/common';
import { cookieValues } from '@home/auth';
import { body } from '@home/server-kit';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import QRCode from 'qrcode';
import type { Request, Response } from 'express';
import { AUTH_CONFIG, type AuthConfig } from '../config';
import { PrismaService } from '../prisma.service';
import { AccessTokenGuard, type AuthedRequest } from './auth.guard';
import { AuthService, SESSION_EXPIRED, type ClientInfo } from './auth.service';
import { clearSessionCookies, REFRESH_COOKIE, setSessionCookies } from './cookies';
import { TokenService } from './token.service';

export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/;

class LoginDto {
  @IsString() @MinLength(1) @MaxLength(100) username!: string;
  @IsString() @MinLength(1) @MaxLength(200) password!: string;
  @IsOptional() @IsString() @MaxLength(10) otp?: string;
}

class OtpDto {
  @Matches(/^\d{6}$/, { message: 'Mã gồm 6 chữ số.' }) otp!: string;
}

class PasswordDto {
  @IsString() @MinLength(1) @MaxLength(200) password!: string;
}

class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(200) currentPassword!: string;
  @Matches(PASSWORD_RULE, { message: 'Mật khẩu từ 8 ký tự, có cả chữ và số.' }) newPassword!: string;
}

function clientOf(req: Request): ClientInfo {
  return { userAgent: req.headers['user-agent'], ip: req.ip };
}

@Controller()
export class AuthController {
  // Every dependency and the body type are named explicitly: `npm run dev` runs on tsx, which emits
  // no decorator metadata, so implicit injection left them undefined and validation silently off.
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body(new ValidationPipe({ expectedType: LoginDto, whitelist: true, forbidNonWhitelisted: true })) dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.login(dto.username, dto.password, clientOf(req), new Date(), dto.otp);
    setSessionCookies(res, session, this.config);
    return { ok: true, mustChangePassword: session.mustChangePassword };
  }

  @Post('auth/password')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async changePassword(@Body(body(ChangePasswordDto)) dto: ChangePasswordDto, @Req() req: AuthedRequest) {
    await this.auth.changePassword(req.auth.sub, req.auth.sid, dto.currentPassword, dto.newPassword);
    return { ok: true };
  }

  @Post('auth/2fa/setup')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async setupTwoFactor(@Req() req: AuthedRequest) {
    const { secret, url } = await this.auth.startTwoFactor(req.auth.sub);
    return { secret, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) };
  }

  @Post('auth/2fa/enable')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async enableTwoFactor(@Body(body(OtpDto)) dto: OtpDto, @Req() req: AuthedRequest) {
    await this.auth.enableTwoFactor(req.auth.sub, dto.otp);
    return { ok: true };
  }

  @Post('auth/2fa/disable')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async disableTwoFactor(@Body(body(PasswordDto)) dto: PasswordDto, @Req() req: AuthedRequest) {
    await this.auth.disableTwoFactor(req.auth.sub, dto.password);
    return { ok: true };
  }

  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      // Production's cookie for the parent domain may come along under the same name: the one this server knows wins.
      const tokens = cookieValues(req.headers.cookie, REFRESH_COOKIE);
      if (!tokens.length) throw new UnauthorizedException(SESSION_EXPIRED);
      let session: Awaited<ReturnType<AuthService['refresh']>> | undefined;
      let failed: unknown;
      for (const token of tokens) {
        try {
          session = await this.auth.refresh(token, clientOf(req));
          break;
        } catch (e) {
          failed = e;
        }
      }
      if (!session) throw failed;
      setSessionCookies(res, session, this.config);
      return { ok: true, mustChangePassword: session.mustChangePassword };
    } catch (e) {
      clearSessionCookies(res, this.config);
      throw e;
    }
  }

  @Post('auth/logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    for (const token of cookieValues(req.headers.cookie, REFRESH_COOKIE)) await this.auth.logout(token);
    clearSessionCookies(res, this.config);
    return { ok: true };
  }

  @Get('me')
  @UseGuards(AccessTokenGuard)
  async me(@Req() req: AuthedRequest) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: req.auth.sub } });
    const codes = await this.auth.positionsOf(user.id);
    const positions = await this.prisma.position.findMany({ where: { code: { in: codes } }, orderBy: { sortOrder: 'asc' } });
    return {
      id: user.id,
      username: user.username,
      employeeCode: user.employeeCode,
      fullName: user.fullName,
      systemAdmin: user.systemAdmin,
      mustChangePassword: user.mustChangePassword,
      twoFactor: !!user.totpEnabledAt,
      positions: positions.map((p) => ({ code: p.code, title: p.title })),
      perms: req.auth.perms,
      lastLoginAt: user.lastLoginAt,
      ...(await this.mine(user.id, codes)),
    };
  }

  /** SCR-CM-16: my seat holdings with their dates, and the delegations I gave from my seats or received. */
  private async mine(userId: string, seats: string[]) {
    const now = new Date();
    const [holdings, received, given] = await Promise.all([
      this.prisma.positionHolder.findMany({ where: { userId }, orderBy: { startsOn: 'desc' }, take: 50, select: { id: true, positionCode: true, projectCode: true, lotCode: true, startsOn: true, endsOn: true, position: { select: { title: true } } } }),
      this.prisma.delegation.findMany({ where: { toUserId: userId, revokedAt: null, endsAt: { gt: now } }, orderBy: { startsAt: 'desc' }, select: { id: true, positionCode: true, startsAt: true, endsAt: true, reason: true, maxAmount: true, position: { select: { title: true } } } }),
      seats.length ? this.prisma.delegation.findMany({ where: { positionCode: { in: seats }, revokedAt: null, endsAt: { gt: now } }, orderBy: { startsAt: 'desc' }, select: { id: true, positionCode: true, startsAt: true, endsAt: true, reason: true, maxAmount: true, toUser: { select: { fullName: true } }, position: { select: { title: true } } } }) : [],
    ]);
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      holdings: holdings.map((h) => ({ id: h.id, code: h.positionCode, title: h.position.title, project: h.projectCode, lot: h.lotCode, startsOn: day(h.startsOn), endsOn: day(h.endsOn), current: h.startsOn <= now && (!h.endsOn || h.endsOn >= now) })),
      delegations: {
        received: received.map((d) => ({ id: d.id, seat: d.position.title, startsAt: d.startsAt, endsAt: d.endsAt, reason: d.reason, maxAmount: d.maxAmount?.toString() ?? null })),
        given: given.map((d) => ({ id: d.id, seat: d.position.title, to: d.toUser.fullName, startsAt: d.startsAt, endsAt: d.endsAt, reason: d.reason, maxAmount: d.maxAmount?.toString() ?? null })),
      },
    };
  }

  @Get('.well-known/jwks.json')
  jwks() {
    return this.tokens.jwks();
  }

  @Get('health')
  health() {
    return { ok: true };
  }
}
