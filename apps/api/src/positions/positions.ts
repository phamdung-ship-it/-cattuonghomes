import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';

interface Holding {
  positionCode: string;
  startsOn: Date;
  endsOn: Date | null;
}

interface DelegationRow {
  positionCode: string;
  startsAt: Date;
  endsAt: Date;
  revokedAt: Date | null;
}

// toLocaleDateString with options builds a new formatter on every call (about 25 µs); lists call this per row.
const VN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/** Holdings are calendar days in Vietnam; a UTC comparison would end a seat at 07:00 instead of midnight. */
export function vnDay(at: Date): string {
  return VN_DAY.format(at);
}

const day = (d: Date) => d.toISOString().slice(0, 10);

export function positionsOf(holdings: Holding[], delegations: DelegationRow[], now: Date): string[] {
  const today = vnDay(now);
  const codes = new Set<string>();
  for (const h of holdings) {
    if (day(h.startsOn) <= today && (!h.endsOn || day(h.endsOn) >= today)) codes.add(h.positionCode);
  }
  for (const d of delegations) {
    if (!d.revokedAt && d.startsAt <= now && now < d.endsAt) codes.add(d.positionCode);
  }
  return [...codes].sort();
}

const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * One person holds a seat once at any time. The account form and the seat screen write the same
 * rows, so without this the same person shows twice under one seat.
 */
export async function assertNoOverlap(db: Pick<PrismaClient, 'positionHolder'>, h: { userId: string; positionCode: string; startsOn: Date; endsOn: Date | null; projectCode?: string | null; lotCode?: string | null; exceptId?: string }) {
  const clash = await db.positionHolder.findFirst({
    where: {
      userId: h.userId,
      positionCode: h.positionCode,
      // The same seat on another project or lot is a separate assignment (DA-05).
      projectCode: h.projectCode ?? null,
      lotCode: h.lotCode ?? null,
      ...(h.exceptId && { id: { not: h.exceptId } }),
      ...(h.endsOn && { startsOn: { lte: h.endsOn } }),
      OR: [{ endsOn: null }, { endsOn: { gte: h.startsOn } }],
    },
    select: { startsOn: true, endsOn: true, user: { select: { fullName: true } } },
  });
  if (clash) {
    const until = clash.endsOn ? ` đến ${vnDate(clash.endsOn)}` : '';
    throw new ConflictException(`${clash.user.fullName} đã giữ vị trí ${h.positionCode} từ ${vnDate(clash.startsOn)}${until}. Hãy sửa dòng đó thay vì thêm mới.`);
  }
}

/** DA-05: where a seat applies for one person — a project, a lot of it, or (both empty) every project. */
export interface SeatScope { seat: string; project: string | null; lot: string | null }

/**
 * The person's seats today with the project and lot each covers. A seat in the token with no holding
 * of its own came by delegation and is used as the delegator uses it: everywhere.
 */
export async function seatScopes(db: Pick<PrismaClient, 'positionHolder'>, userId: string, positions: string[]): Promise<SeatScope[]> {
  const today = new Date(vnDay(new Date()));
  const rows = await db.positionHolder.findMany({
    where: { userId, startsOn: { lte: today }, OR: [{ endsOn: null }, { endsOn: { gte: today } }] },
    select: { positionCode: true, projectCode: true, lotCode: true },
  });
  const held = new Set(rows.map((r) => r.positionCode));
  return [
    ...rows.map((r) => ({ seat: r.positionCode, project: r.projectCode, lot: r.lotCode })),
    ...positions.filter((p) => !held.has(p)).map((seat) => ({ seat, project: null, lot: null })),
  ];
}

/** A lot-bound holder still gets the seat's project-wide lines (no lot), only not other lots'. */
export const inScope = (scopes: SeatScope[], seat: string | null, project: string, lot: string | null) =>
  !!seat && scopes.some((s) => s.seat === seat && (!s.project || s.project === project) && (!s.lot || !lot || s.lot === lot));

/** Separation of duties: whoever manages seats cannot widen their own; a second person (or a system admin) does it. */
export function assertNotSelf(auth: { sub: string; admin: boolean }, userId: string) {
  if (userId === auth.sub && !auth.admin) throw new ForbiddenException('Không tự gán hoặc kéo dài vị trí cho chính mình. Nhờ người quản trị khác làm.');
}
