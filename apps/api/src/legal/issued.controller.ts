import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import type { Prisma } from '../generated/prisma/client';
import { KINDS, REPLACE_MODES, RULE_KINDS } from '../ops/office.controller';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { letterEntities } from './letter-reviews.controller';

/**
 * Legal spec v3 §2 «Kho văn bản đã phát hành»: every numbered letter the Khối sent out, with internal rules shown as in force
 * or replaced, so staff read the rule that applies today. Confidential letters stay with the office and Pháp chế.
 */
@Controller('legal')
@UseGuards(AccessTokenGuard)
export class LegalIssuedController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private where(req: AuthedRequest): Prisma.LetterWhereInput {
    const inner = can(req.auth, 'ops.letters', 'ops.letters.assign', 'legal.view');
    return { direction: 'OUT', numberedAt: { not: null }, ...(inner ? {} : { confidential: false }) };
  }

  @Get('issued')
  async list(@Req() req: AuthedRequest) {
    const t = today();
    const rows = await this.prisma.letter.findMany({ where: this.where(req), orderBy: [{ issuedOn: 'desc' }, { number: 'desc' }], take: 2000 });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const entityOf = await letterEntities(this.prisma, rows);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return {
      kinds: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label])),
      ruleKinds: RULE_KINDS,
      items: rows.map((r) => {
        const ended = !!r.supersededOn && day(r.supersededOn)! <= t;
        return {
          id: r.id, number: r.number, kind: r.kind, kindLabel: KINDS[r.kind].label, subject: r.subject, counterpart: r.counterpart, projectCode: r.projectCode,
          issuedOn: day(r.issuedOn), effectiveOn: day(r.effectiveOn), confidential: r.confidential, rule: RULE_KINDS.includes(r.kind),
          state: ended ? (r.supersededMode === 'AMEND' ? 'AMENDED' : 'ENDED') : 'IN_FORCE',
          stateLabel: ended ? `Đã bị ${REPLACE_MODES[r.supersededMode ?? 'REPLACE'].toLowerCase()}` : 'Đang hiệu lực',
          supersededBy: r.supersededById ? byId.get(r.supersededById)?.number ?? null : null,
          replaces: r.replacesId ? byId.get(r.replacesId)?.number ?? null : null,
          entity: entityOf(r.projectCode), createdBy: people.get(r.createdById) ?? '', updatedAt: r.updatedAt,
        };
      }),
    };
  }

  @Get('issued/:id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.prisma.letter.findFirst({ where: { id, ...this.where(req) } });
    if (!r) throw new NotFoundException('Không tìm thấy văn bản.');
    const links = await this.prisma.letter.findMany({ where: { id: { in: [r.replacesId, r.supersededById].filter((x): x is string => !!x) } }, select: { id: true, number: true, subject: true } });
    const link = (x: string | null) => links.find((l) => l.id === x) ?? null;
    return {
      id: r.id, number: r.number, kindLabel: KINDS[r.kind].label, subject: r.subject, counterpart: r.counterpart, issuedOn: day(r.issuedOn), effectiveOn: day(r.effectiveOn),
      summary: r.summary, body: r.body,
      replaces: r.replacesId ? { ...link(r.replacesId), mode: r.replaceMode ? REPLACE_MODES[r.replaceMode] : null } : null,
      supersededBy: r.supersededById ? { ...link(r.supersededById), mode: r.supersededMode ? REPLACE_MODES[r.supersededMode] : null, on: day(r.supersededOn) } : null,
    };
  }
}
