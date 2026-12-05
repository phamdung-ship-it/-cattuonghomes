import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { User } from '../generated/prisma/client';
import * as bcrypt from 'bcryptjs';
import { AUTH_CONFIG, type AuthConfig } from '../config';
import { PrismaService } from '../prisma.service';
import { permissionsOf } from '../access/permissions';
import { positionsOf } from '../positions/positions';
import { afterFailure, isLocked } from './lockout';
import { newSecret, otpauthUrl, seal, unseal, verify } from './totp';
import { hashRefresh, TokenService } from './token.service';

export const WRONG_CREDENTIALS = 'Tên đăng nhập hoặc mật khẩu không đúng.';
export const SESSION_EXPIRED = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.';

// Compared against when the username does not exist, so a wrong username costs as long as a
// wrong password and response time does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 8);

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  /** Set by an admin on a new account or a reset: the person picks their own password first. */
  mustChangePassword: boolean;
}

export interface ClientInfo {
  userAgent?: string;
  ip?: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  async login(username: string, password: string, client: ClientInfo, now = new Date(), otp?: string): Promise<IssuedSession> {
    const user = await this.prisma.user.findUnique({ where: { username: username.trim().toLowerCase() } });
    const passwordOk = bcrypt.compareSync(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException(WRONG_CREDENTIALS);

    if (isLocked(user.lockedUntil, now)) {
      const minutes = Math.ceil((user.lockedUntil!.getTime() - now.getTime()) / 60_000);
      throw new UnauthorizedException(`Tài khoản tạm khoá do nhập sai mật khẩu nhiều lần. Thử lại sau ${minutes} phút.`);
    }
    if (!passwordOk) {
      await this.prisma.user.update({ where: { id: user.id }, data: afterFailure(user.failedAttempts, this.config, now) });
      throw new UnauthorizedException(WRONG_CREDENTIALS);
    }
    let totpLastStep = user.totpLastStep;
    if (user.totpEnabledAt && user.totpSecret) {
      if (!otp) throw new UnauthorizedException({ statusCode: 401, message: 'Nhập mã 6 số trong ứng dụng xác thực trên điện thoại.', needOtp: true });
      const step = verify(unseal(user.totpSecret, this.config.privateKeyPem), otp, now, user.totpLastStep);
      if (step === null) {
        // A wrong code counts like a wrong password, or six digits could be guessed without limit.
        await this.prisma.user.update({ where: { id: user.id }, data: afterFailure(user.failedAttempts, this.config, now) });
        throw new UnauthorizedException({ statusCode: 401, message: 'Mã xác thực không đúng hoặc đã hết hạn.', needOtp: true });
      }
      totpLastStep = step;
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: now, totpLastStep } });
    return this.openSession(user, client, now);
  }

  /** Rotates the refresh token: the old one stops working the moment the new one is issued. */
  async refresh(refreshToken: string, client: ClientInfo, now = new Date()): Promise<IssuedSession> {
    const session = await this.prisma.session.findUnique({
      where: { refreshHash: hashRefresh(refreshToken) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException(SESSION_EXPIRED);
    }
    await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: now } });
    return this.openSession(session.user, client, now);
  }

  /** The person's own change: the current password proves it is them, and other devices are signed out. */
  async changePassword(userId: string, sessionId: string, current: string, next: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!bcrypt.compareSync(current, user.passwordHash)) throw new UnauthorizedException('Mật khẩu hiện tại không đúng.');
    if (bcrypt.compareSync(next, user.passwordHash)) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ.');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(next, 10), mustChangePassword: false } }),
      this.prisma.session.updateMany({ where: { userId, revokedAt: null, id: { not: sessionId } }, data: { revokedAt: new Date() } }),
    ]);
  }

  /** Starts enrolment: the secret is kept but not required until a first code proves the phone has it. */
  async startTwoFactor(userId: string): Promise<{ secret: string; url: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.totpEnabledAt) throw new BadRequestException('Xác thực hai lớp đang bật.');
    const secret = newSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecret: seal(secret, this.config.privateKeyPem) } });
    return { secret, url: otpauthUrl(secret, user.username, 'ERP Khối Home') };
  }

  async enableTwoFactor(userId: string, code: string, now = new Date()): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpSecret || user.totpEnabledAt) throw new BadRequestException('Hãy bắt đầu lại việc cài xác thực hai lớp.');
    const step = verify(unseal(user.totpSecret, this.config.privateKeyPem), code, now, null);
    if (step === null) throw new BadRequestException('Mã chưa đúng. Kiểm tra giờ trên điện thoại rồi nhập mã mới.');
    await this.prisma.user.update({ where: { id: userId }, data: { totpEnabledAt: now, totpLastStep: step } });
  }

  async disableTwoFactor(userId: string, password: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!bcrypt.compareSync(password, user.passwordHash)) throw new UnauthorizedException('Mật khẩu không đúng.');
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } });
  }

  async logout(refreshToken: string | undefined, now = new Date()): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.session.updateMany({
      where: { refreshHash: hashRefresh(refreshToken), revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async positionsOf(userId: string, now = new Date()): Promise<string[]> {
    const [holdings, delegations] = await Promise.all([
      this.prisma.positionHolder.findMany({ where: { userId, position: { active: true } } }),
      this.prisma.delegation.findMany({ where: { toUserId: userId, revokedAt: null, position: { active: true } } }),
    ]);
    return positionsOf(holdings, delegations, now);
  }

  private async openSession(user: User, client: ClientInfo, now: Date): Promise<IssuedSession> {
    const refresh = this.tokens.newRefreshToken();
    const refreshExpiresAt = new Date(now.getTime() + this.config.refreshTokenDays * 86_400_000);
    const session = await this.prisma.session.create({
      data: { userId: user.id, refreshHash: refresh.hash, expiresAt: refreshExpiresAt, userAgent: client.userAgent, ip: client.ip },
    });
    const positions = await this.positionsOf(user.id, now);
    const granted = await this.prisma.position.findMany({ where: { code: { in: positions } }, select: { title: true, permissions: true }, orderBy: { sortOrder: 'asc' } });
    const accessToken = await this.tokens.signAccess({
      sub: user.id,
      sid: session.id,
      emp: user.employeeCode,
      name: user.fullName,
      admin: user.systemAdmin,
      positions,
      title: granted[0]?.title ?? (user.contractor ? `Nhà thầu ${user.contractor}` : null),
      // NK-01 / FI-04: an outside contractor holds no seat; naming its company on the account is what lets it log its own lots
      // and answer its own debt statements.
      perms: permissionsOf([...granted.flatMap((p) => p.permissions), ...(user.contractor ? ['pm.site.contractor', 'fin.partner'] : []), ...(user.saleAgentId ? ['sale.agent'] : [])]),
    });
    return { accessToken, refreshToken: refresh.token, refreshExpiresAt, mustChangePassword: user.mustChangePassword };
  }
}
