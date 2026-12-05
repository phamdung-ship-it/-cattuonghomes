import type { PrismaClient } from '../generated/prisma/client';
import { DIGITAL_STAFF, staffByHandle } from '../catalog/digital-staff';

const levelsOf = (autonomy: string) => (autonomy.match(/L\d/g) ?? ['L0']).map((l) => Number(l[1]));

/** The highest level Phụ lục I §3 allows the staff. */
export const maxLevel = (autonomy: string) => `L${Math.max(...levelsOf(autonomy))}`;

/** Phụ lục I §3: put to use at L0 or L1 whatever the maximum, so a staff allowed L2 starts at L1. */
export const startLevel = (autonomy: string) => `L${Math.min(...levelsOf(autonomy), 1)}`;

/** The old spec-9 codes the customer's DHP workbook still writes, and the Phụ lục I staff that took each over. */
const LEGACY: Record<string, string> = {
  'NSS-01': 'HOME-AI-08', 'NSS-02': 'HOME-AI-06', 'NSS-03': 'HOME-AI-04', 'NSS-04': 'HOME-AI-05',
  'NSS-05': 'HOME-AI-06', 'NSS-06': 'HOME-AI-07', 'NSS-07': 'HOME-AI-02',
};

/** What a plan line stores in `aiStaff`: «HOME-AI-nn name», from a new or an old code. Unknown text is kept as typed. */
export function staffLabel(raw: string | null): string | null {
  if (!raw) return null;
  const code = raw.split(' ')[0];
  const s = staffByHandle(LEGACY[code] ?? code);
  return s ? `${s.code} ${s.name}` : raw;
}

/** Call before letting a digital staff act: false once its owner has paused it (QC-14). */
export async function staffActive(prisma: Pick<PrismaClient, 'digitalStaffState'>, code: string): Promise<boolean> {
  if (!DIGITAL_STAFF.some((s) => s.code === code)) return false;
  const state = await prisma.digitalStaffState.findUnique({ where: { code }, select: { active: true } });
  return state?.active ?? true;
}
