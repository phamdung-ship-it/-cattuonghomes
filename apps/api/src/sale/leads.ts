import type { SaleLeadSource, SaleLeadStatus } from '../generated/prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../prisma.service';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { searchText } from '@home/server-kit';
import { addWorkHours, BAN_MARKETING, BAN_SALES, isBan, workCalendar } from './ban';
import { banRules } from './ban-rules';
import { nextCode, phoneKey } from './common';

/** QT-KD-01: leads are shared out among the sales staff seat. */
export const LEAD_SEAT = 'HOME-SAL-02';
export const LEAD_MANAGER = 'HOME-SAL-01';
/** QT-KD-01 step 4: a lead nobody contacted within this many hours goes to someone else; a project's sales rules may say otherwise. */
export const CONTACT_HOURS = 24;

/**
 * When the first call is due for each lead: the project's contact hours, counted in working hours for a Ban project
 * (QT-04 step 1) and in clock hours for the Khối.
 */
export async function contactDue(db: PrismaService) {
  const settings = new Map((await db.saleSetting.findMany({ select: { projectCode: true, owner: true, contactHours: true, workFrom: true, workTo: true } })).map((s) => [s.projectCode, s]));
  const cal = await workCalendar(db);
  return (l: { projectCode: string | null; assignedAt: Date | null }) => {
    if (!l.assignedAt) return null;
    const s = l.projectCode ? settings.get(l.projectCode) : undefined;
    if (s?.owner === 'BAN') return addWorkHours(l.assignedAt, s.contactHours, cal, s.workFrom, s.workTo);
    return new Date(l.assignedAt.getTime() + (s?.contactHours ?? CONTACT_HOURS) * 3_600_000);
  };
}

/** The seat a project's leads are shared out to: the Ban's consultants for a Ban project. */
export async function leadSeat(db: PrismaService, projectCode: string | null | undefined) {
  return (await isBan(db, projectCode)) ? BAN_SALES : LEAD_SEAT;
}

const SOURCE_POINTS: Partial<Record<SaleLeadSource, number>> = { REFERRAL: 12, WALK_IN: 12, ADS: 8, WEBSITE: 8, FACEBOOK: 6, ZALO: 6 };
const STATUS_POINTS: Partial<Record<SaleLeadStatus, number>> = { QUALIFIED: 18, CONTACTED: 12, ASSIGNED: 8, CONVERTED: 100, LOST: -30 };

/** The Khối's own CRM scoring (bds-api lead-scoring), so a lead scores the same in both apps. */
export function leadScore(
  l: { phone: string; email: string; projectCode: string | null; interest: string; budget: { toString(): string } | number | null; source: SaleLeadSource; status: SaleLeadStatus },
  interactions: { at: Date }[],
  now = new Date(),
): number {
  let score = 0;
  if (l.phone) score += 15;
  if (l.email) score += 8;
  if (l.projectCode) score += 10;
  if (l.interest) score += 5;
  const budget = l.budget === null ? 0 : Number(l.budget);
  if (budget) score += 12;
  if (budget >= 1_500_000_000) score += 8;
  score += SOURCE_POINTS[l.source] ?? 3;
  score += STATUS_POINTS[l.status] ?? 4;
  score += Math.min(25, interactions.length * 4);
  const latest = Math.max(0, ...interactions.map((i) => i.at.getTime()));
  if (latest) {
    const days = (now.getTime() - latest) / 86_400_000;
    if (days <= 1) score += 7;
    else if (days <= 7) score += 3;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Round robin: the seat holder whose last assignment is the oldest (never assigned first), skipping `except`. */
export async function nextAssignee(db: PrismaService, notifications: NotificationsService, except?: string | null, seat = LEAD_SEAT): Promise<string | null> {
  const holders = (await notifications.holdersOf(seat)).filter((u) => u !== except);
  if (!holders.length) return null;
  const last = await db.saleLead.groupBy({ by: ['assignedToId'], where: { assignedToId: { in: holders } }, _max: { assignedAt: true } });
  const at = new Map(last.map((r) => [r.assignedToId, r._max.assignedAt?.getTime() ?? 0]));
  return [...holders].sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0) || a.localeCompare(b))[0]!;
}

export const leadLink = (id: string) => `/lead?id=${id}`;

/** Full names by account id, for the people columns. */
/** «Căn liên quan» on a contact log line must be a unit the app knows. */
export async function assertUnit(db: PrismaService, unitId: string | null | undefined) {
  if (unitId && !(await db.saleUnit.count({ where: { id: unitId } }))) throw new BadRequestException('Không tìm thấy căn liên quan.');
}

export async function namesOf(db: PrismaService, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  return new Map((await db.user.findMany({ where: { id: { in: want } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
}

/**
 * QT-03 step 6, Ban projects: round robin among the consultants whose product list covers the lead's group (a consultant
 * with no list covers every group); nobody covering it, among all of them.
 */
export async function banAssignee(db: PrismaService, notifications: NotificationsService, projectCode: string, group: string | null, except?: string | null): Promise<string | null> {
  const portfolio = ((await db.saleSetting.findUnique({ where: { projectCode }, select: { portfolio: true } }))?.portfolio ?? {}) as Record<string, string[]>;
  const holders = (await notifications.holdersOf(BAN_SALES)).filter((u) => u !== except);
  const covering = holders.filter((u) => !portfolio[u]?.length || (!!group && portfolio[u]!.includes(group)));
  const pool = covering.length ? covering : holders;
  if (!pool.length) return null;
  const last = await db.saleLead.groupBy({ by: ['assignedToId'], where: { assignedToId: { in: pool } }, _max: { assignedAt: true } });
  const at = new Map(last.map((r) => [r.assignedToId, r._max.assignedAt?.getTime() ?? 0]));
  return [...pool].sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0) || a.localeCompare(b))[0]!;
}

/**
 * QT-03 step 5–6, QT-05 step 5: the lead with this phone somebody has worked within `careDays` (created, assigned or
 * contacted), the first registered; it keeps the customer.
 */
export function liveLead(db: PrismaService, phone: string, careDays: number, now = new Date()) {
  const since = new Date(now.getTime() - careDays * 86_400_000);
  return db.saleLead.findFirst({
    where: { phone: phoneKey(phone), status: { not: 'LOST' }, OR: [{ createdAt: { gte: since } }, { assignedAt: { gte: since } }, { interactions: { some: { at: { gte: since } } } }] },
    orderBy: { createdAt: 'asc' },
  });
}

export interface BanLeadInput {
  name: string; phone: string; email: string; source: SaleLeadSource; projectCode: string; group: string | null; campaignId: string | null; agentId: string | null;
  assignedToId: string | null; budget: number | null; interest: string; note: string; consent: boolean;
}

/**
 * A lead for a Ban project (QT-03 steps 4–6, QT-05 step 5). A customer somebody has worked within the care days stays
 * theirs: an agent is refused (first registration wins), anyone else's entry is merged into the earlier lead and its carer
 * told. Otherwise an agent's lead is the agent's, one given a consultant goes to them, and the rest wait for marketing to
 * screen them within the working hours allowed. The source is fixed here and never edited afterwards.
 */
export async function banLead(db: PrismaService, notifications: NotificationsService, input: BanLeadInput, by: { userId: string | null; agent: string | null; viaForm?: boolean }, now = new Date()) {
  const { crm } = await banRules(db, input.projectCode);
  const phone = phoneKey(input.phone);
  const live = await liveLead(db, phone, crm.careDays, now);
  if (live && by.agent) throw new ConflictException('Khách đã có trong hệ thống.');
  if (live) {
    const line = `${now.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}: khách liên hệ lại qua ${input.source === 'WEBSITE' ? 'website' : input.source.toLowerCase()}${input.interest ? `, quan tâm ${input.interest}` : ''}`;
    const merged = await db.saleLead.update({ where: { id: live.id }, data: { note: [live.note, line].filter(Boolean).join('\n').slice(-2000) } });
    if (live.assignedToId) await notifications.notify([live.assignedToId], { title: `Khách của bạn liên hệ lại: ${live.name}`, body: live.code, link: leadLink(live.id) });
    return { lead: merged, merged: true };
  }
  const old = await db.saleLead.findFirst({ where: { phone }, orderBy: { createdAt: 'asc' }, select: { code: true } });
  const assignedToId = by.agent ? by.userId : input.assignedToId;
  const cal = await workCalendar(db);
  const s = await db.saleSetting.findUniqueOrThrow({ where: { projectCode: input.projectCode }, select: { workFrom: true, workTo: true } });
  const code = await nextCode(db.saleLead, 'LD', now);
  const data = {
    code, name: input.name, phone, email: input.email, source: by.agent ? ('AGENT' as const) : input.source, projectCode: input.projectCode, group: input.group, campaignId: input.campaignId,
    agentId: by.agent ?? input.agentId, budget: input.budget, interest: input.interest, note: input.note, consent: input.consent, consentAt: input.consent ? now : null,
    status: (assignedToId ? 'ASSIGNED' : 'NEW') as SaleLeadStatus, assignedToId, assignedAt: assignedToId ? now : null,
    qualifyBy: assignedToId ? null : addWorkHours(now, crm.qualifyHours, cal, s.workFrom, s.workTo), viaForm: !!by.viaForm, duplicateOf: old?.code ?? null, createdById: by.userId,
  };
  const lead = await db.saleLead.create({ data: { ...data, score: leadScore(data, [], now), search: searchText(code, data.name, phone, data.email) } });
  const tell = assignedToId && assignedToId !== by.userId ? [assignedToId] : !assignedToId ? await notifications.holdersOf(BAN_MARKETING) : [];
  if (tell.length) await notifications.notify(tell, { title: assignedToId ? `Khách tiềm năng mới: ${lead.name}` : `Khách mới cần sàng lọc: ${lead.name}`, body: lead.code, link: leadLink(lead.id) });
  return { lead, merged: false };
}
