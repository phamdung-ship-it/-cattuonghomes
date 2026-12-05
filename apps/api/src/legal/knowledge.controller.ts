import { Controller, Get, Inject, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { GROUPS } from './common';
import { repeatedRisks, type CheckLine } from './knowledge';

/**
 * Legal spec v3 §3 «Kho tình huống & điều khoản»: the standard clauses everyone drafts from, and — for Pháp chế and the
 * leaders — the answers already approved (advice letters, contract reviews) and the checklist points that keep failing.
 * Everything is read from the registers that produced it, so the library never drifts from the decisions.
 */
@Controller('legal')
@UseGuards(AccessTokenGuard)
export class LegalKnowledgeController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('knowledge')
  async knowledge(@Req() req: AuthedRequest) {
    const editor = can(req.auth, 'legal.templates');
    const clauses = await this.prisma.legalClause.findMany({ where: editor ? {} : { active: true }, orderBy: [{ active: 'desc' }, { topic: 'asc' }, { title: 'asc' }] });
    const full = can(req.auth, 'legal.view');
    // «Người chốt»: whoever last saved the clause, read from the audit trail (no column keeps it).
    const saves = await this.prisma.auditLog.findMany({ where: { method: 'PATCH', status: { lt: 400 }, path: { in: clauses.map((c) => `/legal/clauses/${c.id}`) } }, orderBy: { at: 'desc' }, select: { path: true, at: true, userId: true } });
    const savers = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(saves.flatMap((x) => (x.userId ? [x.userId] : [])))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const settled = (id: string) => { const x = saves.find((a) => a.path === `/legal/clauses/${id}`); return x?.userId ? { by: savers.get(x.userId) ?? '', at: x.at } : null; };
    const base = {
      full,
      canEditClauses: editor,
      clauses: clauses.map((c) => ({
        id: c.id, title: c.title, topic: c.topic, body: c.body, riskNote: c.riskNote, version: c.version, active: c.active, groupKeys: c.groups, groups: c.groups.map((g) => GROUPS[g as keyof typeof GROUPS] ?? g), updatedAt: c.updatedAt, settled: settled(c.id),
        history: full ? ((c.history as unknown as { version: number; title: string; body: string; riskNote: string; at: string }[]) ?? []).map(({ version, title, body, riskNote, at }) => ({ version, title, body, riskNote, at })).reverse() : [],
      })),
    };
    if (!full) return { ...base, cases: [], risks: [] };
    const [advice, reviews] = await Promise.all([
      this.prisma.legalAdvice.findMany({ where: { status: 'ANSWERED' }, orderBy: { answeredAt: 'desc' }, take: 500 }),
      this.prisma.legalReview.findMany({ where: { status: { in: ['CLEARED', 'REJECTED'] }, concludedAt: { not: null } }, orderBy: { concludedAt: 'desc' }, take: 500 }),
    ]);
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set([...advice.map((a) => a.assigneeId), ...reviews.map((r) => r.concludedById)].filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } });
    const name = new Map(people.map((p) => [p.id, p.fullName]));
    const cases = [
      ...advice.map((a) => ({
        kind: 'ADVICE' as const, kindLabel: 'Thư tư vấn', id: a.id, code: a.code, link: `/tu-van-phap-ly?id=${a.id}`,
        issue: a.letterTitle || a.question, topic: a.topic, conclusion: a.letterVerdict || a.conclusion, party: a.entityCode ?? '', by: a.assigneeId ? name.get(a.assigneeId) ?? '' : '', on: a.answeredAt,
      })),
      ...reviews.map((r) => ({
        kind: 'REVIEW' as const, kindLabel: 'Thẩm định hợp đồng', id: r.id, code: r.code, link: `/ra-soat-phap-ly?id=${r.id}`,
        issue: r.subject, topic: r.group ? GROUPS[r.group as keyof typeof GROUPS] ?? r.group : '', conclusion: r.opinion, party: r.partner, by: r.concludedById ? name.get(r.concludedById) ?? '' : '', on: r.concludedAt,
      })),
    ].sort((a, b) => (b.on?.getTime() ?? 0) - (a.on?.getTime() ?? 0));
    return { ...base, cases, risks: repeatedRisks(reviews.map((r) => ({ checklist: r.checklist as unknown as CheckLine[], risk: r.risk }))) };
  }
}
