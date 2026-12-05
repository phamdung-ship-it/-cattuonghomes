import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma.service';
import { cookieValues } from '@home/auth';
import { ACCESS_COOKIE } from './cookies';
import { TokenService, type AccessClaims } from './token.service';

export type AuthedRequest = Request & { auth: AccessClaims; /** The token that passed, for calls made on the person's behalf. */ accessToken?: string };

// An access token stays valid for its 15 minutes after the account is locked or deleted; each request checks the
// account is still active, remembered for a few seconds so a page's burst of calls costs one lookup.
const ACTIVE_FOR_MS = 10_000;
const active = new Map<string, number>();
/** Locking or deleting an account takes effect on this process at once, not after the few seconds above. */
export const forgetActive = (userId: string) => active.delete(userId);

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(@Inject(TokenService) private readonly tokens: TokenService, @Inject(PrismaService) private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization;
    const tokens = header?.startsWith('Bearer ') ? [header.slice(7)] : cookieValues(req.headers.cookie, ACCESS_COOKIE);
    if (!tokens.length) throw new UnauthorizedException('Chưa đăng nhập.');
    for (const token of tokens) {
      try {
        req.auth = await this.tokens.verifyAccess(token);
        req.accessToken = token;
        break;
      } catch {
        // another environment's cookie under the same name: try the next
      }
    }
    if (!req.auth) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn.');
    const now = Date.now();
    if ((active.get(req.auth.sub) ?? 0) > now) return true;
    const user = await this.prisma.user.findUnique({ where: { id: req.auth.sub }, select: { status: true } });
    if (user?.status !== 'ACTIVE') {
      active.delete(req.auth.sub);
      throw new UnauthorizedException('Tài khoản đã bị khoá hoặc không còn tồn tại.');
    }
    if (active.size > 5000) active.clear();
    active.set(req.auth.sub, now + ACTIVE_FOR_MS);
    return true;
  }
}
