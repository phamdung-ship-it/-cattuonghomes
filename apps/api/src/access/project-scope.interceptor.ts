import { ForbiddenException, Inject, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import type { AuthedRequest } from '../auth/auth.guard';
import type { PrismaClient } from '../generated/prisma/client';
import { seatScopes } from '../positions/positions';
import { PrismaService } from '../prisma.service';

/**
 * DA-05: the projects a person may work on, or null for everyone else. Only someone whose every seat is bound to a project
 * is limited; one seat covering every project (or a seat held by delegation) lifts the limit, as it does in their app.
 */
export async function allowedProjects(db: Pick<PrismaClient, 'positionHolder'>, auth: { sub: string; admin: boolean; positions: string[] }): Promise<string[] | null> {
  if (auth.admin) return null;
  const scopes = await seatScopes(db, auth.sub, auth.positions);
  if (!scopes.length || scopes.some((s) => !s.project)) return null;
  return [...new Set(scopes.map((s) => s.project!))];
}

const named = (v: unknown) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

/** Refuses any call that names a project outside the person's projects, whatever screen it comes from. */
@Injectable()
export class ProjectScopeInterceptor implements NestInterceptor {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    if (!req.auth) return next.handle();
    const allowed = await allowedProjects(this.prisma, req.auth);
    if (!allowed) return next.handle();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const params = req.params as Record<string, string>;
    const asked = [
      ...named(req.query?.project), ...named(req.query?.projectCode), ...named(body.projectCode), ...named(params.projectCode), ...named(params.project),
      // /projects/:code is the project itself.
      ...(req.path.startsWith('/projects/') ? named(params.code) : []),
    ];
    const outside = asked.filter((p) => !allowed.includes(p));
    if (outside.length) throw new ForbiddenException(`Bạn chỉ được giao dự án ${allowed.join(', ')}; không mở được dự án ${outside.join(', ')}.`);
    return next.handle();
  }
}
