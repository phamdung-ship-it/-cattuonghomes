import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { searchText } from '@home/server-kit';
import { lapsed } from '../../approvals/lapsed';
import { ApprovalsService } from '../../approvals/approvals.service';
import { AccessTokenGuard, type AuthedRequest } from '../../auth/auth.guard';
import { friendlyWriteError, listParam, pageArgs, paged, searchWhere, type ListQuery } from '../../common/list';
import type { OpsRecord, Prisma } from '../../generated/prisma/client';
import { NotificationsService } from '../../notifications/notifications.service';
import { vnDay } from '../../positions/positions';
import { PrismaService } from '../../prisma.service';
import { applyDecision } from './decision';
import { nextCode } from '../../sale/common';
import { DEFAULT_RATES, type Rates } from '../payroll-engine';
import { cleanData, kindByKey, kindBySlug, KINDS, type Field, type Kind } from './kinds';

const FLOW = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ISSUED', 'CLOSED', 'CANCELLED'] as const;
const EDITABLE = ['DRAFT', 'REJECTED'];
const RATE_KIND = 'rate';

type Data = Record<string, unknown>;

/** «Cấu hình tỷ lệ»: what HR saved over the defaults; the payroll run and the insurance sheets read the same. */
export async function loadRates(prisma: PrismaService): Promise<Rates> {
  const rows = await prisma.opsRecord.findMany({ where: { kind: RATE_KIND }, select: { code: true, data: true } });
  const saved = Object.fromEntries(rows.filter((r) => r.code in DEFAULT_RATES).map((r) => [r.code, Number((r.data as Data).value)]).filter(([, v]) => Number.isFinite(v)));
  return { ...DEFAULT_RATES, ...saved };
}

/** Every user, department, legal entity and record a page of records points at, by id or code, for the screen to name. */
async function labelsFor(prisma: PrismaService, kind: Kind, rows: Data[]) {
  const want = { user: new Set<string>(), dept: new Set<string>(), legal: new Set<string>(), ref: new Set<string>(), seat: new Set<string>() };
  const walk = (fields: Field[], data: Data) => {
    for (const f of fields) {
      const v = data[f.k];
      if (f.t === 'lines' && Array.isArray(v)) for (const r of v) walk(f.grid!, r as Data);
      else if (typeof v === 'string' && (f.t === 'user' || f.t === 'dept' || f.t === 'legal' || f.t === 'ref' || f.t === 'seat')) want[f.t].add(v);
    }
  };
  for (const d of rows) walk(kind.fields, d);
  const [users, depts, legals, refs, seats] = await Promise.all([
    want.user.size ? prisma.user.findMany({ where: { id: { in: [...want.user] } }, select: { id: true, fullName: true } }) : [],
    want.dept.size ? prisma.department.findMany({ where: { code: { in: [...want.dept] } }, select: { code: true, name: true } }) : [],
    want.legal.size ? prisma.legalEntity.findMany({ where: { code: { in: [...want.legal] } }, select: { code: true, name: true } }) : [],
    want.ref.size ? prisma.opsRecord.findMany({ where: { id: { in: [...want.ref] } }, select: { id: true, kind: true, code: true, data: true } }) : [],
    want.seat.size ? prisma.position.findMany({ where: { code: { in: [...want.seat] } }, select: { code: true, title: true } }) : [],
  ]);
  return Object.fromEntries([
    ...users.map((u) => [u.id, u.fullName]), ...depts.map((d) => [d.code, d.name]), ...legals.map((l) => [l.code, l.name]),
    ...refs.map((r) => [r.id, refLabel(r)]), ...seats.map((p) => [p.code, p.title]),
  ]) as Record<string, string>;
}

const refLabel = (r: Pick<OpsRecord, 'kind' | 'code' | 'data'>) => {
  const k = kindByKey(r.kind);
  const name = k ? String((r.data as Data)[k.name] ?? '') : '';
  return name && name !== r.code ? `${r.code} · ${name}` : r.code;
};

/**
 * The HCNS registers of the Khối's app that are plain forms (kinds.ts): one list, form and approval for all of them, as
 * their app draws every `def(...)` with one screen.
 */
@Controller('ops-records')
@UseGuards(AccessTokenGuard)
export class OpsRecordsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    for (const k of KINDS.filter((x) => x.rule)) {
      approvals.onApproved(k.rule!, async (r) => {
        const id = (r.payload as { id: string }).id;
        const rec = await this.prisma.opsRecord.findUnique({ where: { id } });
        if (!rec || rec.status !== 'PENDING') throw new ConflictException(`${k.one[0]!.toUpperCase()}${k.one.slice(1)} không còn chờ duyệt.`);
        await this.prisma.opsRecord.update({ where: { id }, data: { status: 'APPROVED' } });
        const applied = k.key === 'decision' ? await applyDecision(this.prisma, rec.code, rec.data as Data) : [];
        await this.notifications.notify([rec.ownerId], { title: `Đã duyệt: ${r.title}`, body: applied.join(' '), link: `/hcns/${k.slug}?q=${encodeURIComponent(rec.code)}` });
      });
    }
  }

  @Get('rates')
  async rates(@Req() req: AuthedRequest) {
    if (!can(req.auth, 'ops.payroll', 'ops.payroll.view')) throw new ForbiddenException('Bạn không xem được cấu hình tỷ lệ.');
    return { canEdit: can(req.auth, 'ops.payroll'), rates: await loadRates(this.prisma), defaults: DEFAULT_RATES };
  }

  @Put('rates')
  async saveRates(@Body() body: Record<string, unknown>, @Req() req: AuthedRequest) {
    if (!can(req.auth, 'ops.payroll')) throw new ForbiddenException('Chỉ người tính lương sửa được cấu hình tỷ lệ.');
    const keys = Object.keys(DEFAULT_RATES) as (keyof Rates)[];
    const rates = {} as Rates;
    for (const k of keys) {
      const v = Number(body?.[k]);
      const share = k !== 'baseSalary' && k !== 'capTimes' && k !== 'personalDeduction' && k !== 'dependantDeduction';
      if (!Number.isFinite(v) || v < 0 || (share && v > 1) || (!share && v > 1e10)) throw new BadRequestException(`Tỷ lệ «${k}» không hợp lệ.`);
      rates[k] = v;
    }
    await this.prisma.$transaction(keys.map((k) => this.prisma.opsRecord.upsert({
      where: { kind_code: { kind: RATE_KIND, code: k } }, create: { kind: RATE_KIND, code: k, data: { value: rates[k] }, ownerId: req.auth.sub }, update: { data: { value: rates[k] }, ownerId: req.auth.sub },
    })));
    return { rates };
  }

  @Get('kinds/:slug')
  meta(@Param('slug') slug: string, @Req() req: AuthedRequest) {
    const k = this.readable(slug, req);
    const { amount: _, ...def } = k;
    return { ...def, canWrite: can(req.auth, ...k.write), canCreate: !!k.anyone || can(req.auth, ...k.write) };
  }

  @Get(':slug/options')
  async options(@Param('slug') slug: string, @Query('q') q: string | undefined, @Req() req: AuthedRequest) {
    const k = this.readable(slug, req);
    // shortcut: the first 200 by code, enough for these catalogues; page or search on the server if one outgrows it.
    const rows = await this.prisma.opsRecord.findMany({ where: { kind: k.key, ...searchWhere(q) }, orderBy: { code: 'asc' }, take: 200, select: { id: true, kind: true, code: true, data: true } });
    return rows.filter((r) => (r.data as Data).state !== 'off').map((r) => ({ value: r.id, label: refLabel(r) }));
  }

  @Get(':slug')
  async list(@Param('slug') slug: string, @Query() q: ListQuery, @Req() req: AuthedRequest) {
    const k = this.readable(slug, req);
    const office = can(req.auth, ...k.write);
    if (k.rule) await this.catchUp(k);
    const status = listParam(q.status, FLOW);
    const filters = k.fields.filter((f) => f.filter && q[f.k]).map((f) => ({ OR: q[f.k]!.split(',').map((v) => ({ data: { path: [f.k], equals: v } })) }));
    const where: Prisma.OpsRecordWhereInput = {
      kind: k.key, ...searchWhere(q.q), ...(status ? { status: { in: status } } : {}), ...(k.anyone && !office ? { ownerId: req.auth.sub } : {}), AND: filters,
    };
    const page = await paged(this.prisma.opsRecord.findMany({ where, ...pageArgs(q, ['code', 'status', 'createdAt', 'updatedAt'], k.rule || 'prefix' in k.code ? 'createdAt:desc' : 'code:asc') }), this.prisma.opsRecord.count({ where }));
    const labels = await labelsFor(this.prisma, k, page.items.map((r) => r.data as Data));
    const owners = await this.prisma.user.findMany({ where: { id: { in: [...new Set(page.items.map((r) => r.ownerId))] } }, select: { id: true, fullName: true } });
    const ownerName = new Map(owners.map((u) => [u.id, u.fullName]));
    const waiting = await Promise.all(page.items.map((r) => (r.status === 'PENDING' ? this.approvals.waitingOn(r.requestId, req.auth.sub, req.auth.positions) : null)));
    return {
      total: page.total, labels,
      items: page.items.map((r, i) => {
        const mine = r.ownerId === req.auth.sub;
        const open = !k.rule || EDITABLE.includes(r.status);
        return {
          id: r.id, code: r.code, status: r.status, data: r.data, owner: ownerName.get(r.ownerId) ?? '', createdAt: r.createdAt, waiting: waiting[i],
          canEdit: open && (office || (!!k.anyone && mine)), canSubmit: !!k.rule && EDITABLE.includes(r.status) && (office || mine),
          steps: office ? (k.steps ?? []).filter((s) => s.from.includes(r.status)).map((s) => ({ key: s.key, label: s.label })) : [],
        };
      }),
    };
  }

  @Post(':slug')
  async create(@Param('slug') slug: string, @Body() body: { data?: unknown }, @Req() req: AuthedRequest) {
    const k = this.kind(slug);
    if (!k.anyone && !can(req.auth, ...k.write)) throw new ForbiddenException('Bạn không có quyền thêm vào danh mục này.');
    const data = this.clean(k, body?.data);
    const code = 'field' in k.code ? String(data[k.code.field]) : await nextCode(this.prisma.opsRecord, k.code.prefix);
    return this.prisma.opsRecord.create({ data: { kind: k.key, code, status: k.rule ? 'DRAFT' : 'ACTIVE', data: data as Prisma.InputJsonValue, ownerId: req.auth.sub, search: await this.search(k, code, data) } })
      .catch((e) => friendlyWriteError(e, { unique: `${'field' in k.code ? (k.fields.find((f) => f.k === (k.code as { field: string }).field)?.l ?? 'Mã') : 'Mã'} «${code}» đã có.` }));
  }

  @Patch(':slug/:id')
  async update(@Param('slug') slug: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { data?: unknown }, @Req() req: AuthedRequest) {
    const k = this.kind(slug);
    const rec = await this.editable(k, id, req);
    const data = this.clean(k, body?.data);
    const code = 'field' in k.code ? String(data[k.code.field]) : rec.code;
    return this.prisma.opsRecord.update({ where: { id }, data: { code, data: data as Prisma.InputJsonValue, search: await this.search(k, code, data) } })
      .catch((e) => friendlyWriteError(e, { unique: `Mã «${code}» đã có.` }));
  }

  @Delete(':slug/:id')
  @HttpCode(200)
  async remove(@Param('slug') slug: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const k = this.kind(slug);
    const rec = await this.editable(k, id, req);
    const [used] = await this.prisma.$queryRaw<{ code: string }[]>`SELECT code FROM ops_record WHERE kind <> ${k.key} AND data::text LIKE ${`%${rec.id}%`} LIMIT 1`;
    if (used) throw new ConflictException(`Đang được dùng ở ${used.code}, không xoá được.${k.fields.some((f) => f.k === 'state') ? ' Hãy chuyển sang «Ngừng».' : ''}`);
    await this.prisma.opsRecord.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':slug/:id/submit')
  @HttpCode(200)
  async submit(@Param('slug') slug: string, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const k = this.kind(slug);
    if (!k.rule) throw new BadRequestException('Danh mục này không cần trình duyệt.');
    const rec = await this.editable(k, id, req);
    const data = rec.data as Data;
    const labels = await labelsFor(this.prisma, k, [data]);
    const name = String(data[k.name] ?? '');
    const title = `${k.title}: ${rec.code}${name && name !== rec.code ? ` · ${labels[name] ?? name}` : ''}`.slice(0, 300);
    const approval = await this.approvals.submit({ ruleCode: k.rule, docRef: rec.code, title, amount: k.amount?.(data) ?? 0, link: `/hcns/${k.slug}?q=${encodeURIComponent(rec.code)}`, createdById: req.auth.sub, payload: { id } });
    await this.prisma.opsRecord.update({ where: { id }, data: { status: 'PENDING', requestId: approval.id } });
    return { ok: true };
  }

  @Post(':slug/:id/step/:step')
  @HttpCode(200)
  async step(@Param('slug') slug: string, @Param('id', ParseUUIDPipe) id: string, @Param('step') key: string, @Req() req: AuthedRequest) {
    const k = this.kind(slug);
    const s = k.steps?.find((x) => x.key === key);
    if (!s) throw new NotFoundException('Không có bước này.');
    if (!can(req.auth, ...k.write)) throw new ForbiddenException(`Chỉ người phụ trách ${k.title.toLowerCase()} được «${s.label}».`);
    const rec = await this.find(k, id);
    if (!s.from.includes(rec.status)) throw new ConflictException(`Phiếu đang ở bước khác, không «${s.label}» được.`);
    const data = rec.data as Data;
    if (s.to === 'ISSUED' && k.fields.some((f) => f.k === 'handedOn') && !data.handedOn) data.handedOn = vnDay(new Date());
    return this.prisma.opsRecord.update({ where: { id }, data: { status: s.to, data: data as Prisma.InputJsonValue } });
  }

  private kind(slug: string) {
    const k = kindBySlug(slug);
    if (!k) throw new NotFoundException('Không có danh mục này.');
    return k;
  }

  private readable(slug: string, req: AuthedRequest) {
    const k = this.kind(slug);
    if (k.read && !k.anyone && !can(req.auth, ...k.read, ...k.write)) throw new ForbiddenException(`Bạn không xem được ${k.title.toLowerCase()}.`);
    return k;
  }

  private clean(k: Kind, input: unknown) {
    try {
      return cleanData(k, input);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  private async find(k: Kind, id: string) {
    const rec = await this.prisma.opsRecord.findUnique({ where: { id } });
    if (!rec || rec.kind !== k.key) throw new NotFoundException('Không tìm thấy dữ liệu, có thể đã bị xoá.');
    return rec;
  }

  private async editable(k: Kind, id: string, req: AuthedRequest) {
    const rec = await this.find(k, id);
    if (!can(req.auth, ...k.write) && !(k.anyone && rec.ownerId === req.auth.sub)) throw new ForbiddenException('Bạn không sửa được dữ liệu này.');
    if (k.rule && !EDITABLE.includes(rec.status)) throw new ConflictException('Phiếu đã trình duyệt, không sửa hay xoá được.');
    return rec;
  }

  private async search(k: Kind, code: string, data: Data) {
    const labels = await labelsFor(this.prisma, k, [data]);
    const named = k.fields.filter((f) => ['user', 'dept', 'legal', 'ref', 'seat'].includes(f.t)).map((f) => labels[String(data[f.k])] ?? '');
    return searchText(code, ...k.search.map((f) => String(data[f] ?? '')), ...named);
  }

  /** A request rejected or withdrawn in the approvals screen goes back to its maker to edit. */
  private async catchUp(k: Kind) {
    const pending = await this.prisma.opsRecord.findMany({ where: { kind: k.key, status: 'PENDING', requestId: { not: null } }, select: { id: true, requestId: true } });
    const moved = await lapsed(this.prisma, pending.map((p) => p.requestId));
    for (const p of pending) {
      const to = moved.get(p.requestId!);
      if (to) await this.prisma.opsRecord.update({ where: { id: p.id }, data: { status: to } });
    }
  }
}
