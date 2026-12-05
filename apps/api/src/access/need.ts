import { applyDecorators, ForbiddenException, Inject, Injectable, SetMetadata, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can } from '@home/auth';
import { recordAudit } from '../audit/audit.interceptor';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import type { Permission } from './permissions';

const NEED = 'need';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const need = this.reflector.getAllAndOverride<Permission[] | undefined>(NEED, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    if (need?.length && !(req.auth && can(req.auth, ...need))) {
      // The audit interceptor never sees a call refused here; IC-04 reports refused calls.
      recordAudit(this.prisma, req, 403, ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? 'READ' : 'WRITE');
      throw new ForbiddenException('Bạn không có quyền thực hiện việc này.');
    }
    return true;
  }
}

/** Signed in and holding any one of these permissions. On a method it replaces the class's. */
export const Need = (...perms: Permission[]) => applyDecorators(SetMetadata(NEED, perms), UseGuards(AccessTokenGuard, PermissionGuard));
