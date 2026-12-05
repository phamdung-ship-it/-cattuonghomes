import { Inject, Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const pending = new Set<Promise<unknown>>();
const log = new Logger('audit');

/**
 * IC-04: reads of sensitive data are logged like writes: pay sheets and pay profiles (not one's own slips), staff
 * records, sales customers and the bank lines of the project accounts. Private dossier papers are flagged by the
 * files controller with `markSensitive`, since only it knows which folder a file sits in.
 */
export const SENSITIVE_READS = [/^\/payroll\/(?!me\/|periods$)/, /^\/staff(\/|$)/, /^\/sale\/customers(?!\/options)(\/|$)/, /^\/sale\/bank-lines/];
export const isSensitiveRead = (path: string) => SENSITIVE_READS.some((r) => r.test(path));

const SENSITIVE = Symbol('sensitive');
export const markSensitive = (req: object) => void ((req as Record<symbol, boolean>)[SENSITIVE] = true);

/** Resolves once every audit write started so far has landed; tests wait on it between cases. */
export const auditSettled = () => Promise.all([...pending]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a path is about, for the log filters: the record family, the record's id and its project. */
export function subjectOf(url: string) {
  const [path, query] = url.split('?') as [string, string | undefined];
  const parts = path.replace(/^\/api/, '').split('/').filter(Boolean);
  const project = (parts[0] === 'projects' && parts[1] && !UUID.test(parts[1]) ? parts[1] : null) ?? new URLSearchParams(query ?? '').get('project');
  const rest = parts[0] === 'projects' && parts[2] ? parts.slice(2) : parts;
  return { entity: rest[0] ?? null, recordId: parts.find((x) => UUID.test(x)) ?? null, project: project && /^[\w-]{1,20}$/.test(project) ? project : null };
}

/** One audit row, written after the response; `at` is taken by the caller, as rows can land out of order. */
export function recordAudit(prisma: PrismaService, req: AuthedRequest, status: number, kind: 'WRITE' | 'READ', at = new Date()) {
  const body = req.body as unknown;
  // Field names only: the values may be passwords or personal data.
  const fields = kind === 'WRITE' && body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body).slice(0, 40) : [];
  const p = prisma.auditLog
    .create({ data: { at, userId: req.auth?.sub ?? null, positions: req.auth?.positions ?? [], method: req.method, path: req.originalUrl.split('?')[0]!, status, ip: req.ip, kind, ...subjectOf(req.originalUrl), fields } })
    .catch((e: unknown) => log.error(`audit write failed: ${String(e)}`))
    .finally(() => pending.delete(p));
  pending.add(p);
}

/**
 * Records who changed what, including calls the handler refused, and who read sensitive data or was refused a read.
 * A request the permission guard turns away is recorded by the guard. Bodies are never stored, only the names of the
 * fields sent: values carry passwords and personal data.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    if (req.method === 'HEAD' || req.method === 'OPTIONS') return next.handle();
    const at = new Date();
    const read = READS.has(req.method);
    // 'finish' sees the status actually sent, after the exception filter has run.
    const res = context.switchToHttp().getResponse<Response>();
    res.once('finish', () => {
      if (!read) return recordAudit(this.prisma, req, res.statusCode, 'WRITE', at);
      const sensitive = isSensitiveRead(req.originalUrl.split('?')[0]!) || (req as unknown as Record<symbol, boolean>)[SENSITIVE];
      if ((sensitive && res.statusCode < 400) || res.statusCode === 403) recordAudit(this.prisma, req, res.statusCode, 'READ', at);
    });
    return next.handle();
  }
}
