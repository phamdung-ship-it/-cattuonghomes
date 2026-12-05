/**
 * Dev/test accounts named after the roles of the Khối's own QLDA app (docs/qlda-parity/menu-by-role.md), so the
 * two apps can be compared side by side, role by role. Each holds the seats mapped to its role on project 08.
 * Adds what is missing and never resets a password someone has changed. Refuses to run on production.
 *
 *   npm run accounts:qlda-roles
 */
import { searchText } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { QLDA_ROLE_SEATS } from '../src/positions/qlda-roles';

export const ROLE_PASSWORD: string = process.env.TRIAL_PASSWORD || (() => { throw new Error('Set TRIAL_PASSWORD before running this script'); })();
export const ROLE_PROJECT = '08';

const ACCOUNTS: { username: string; fullName: string; roles: (keyof typeof QLDA_ROLE_SEATS)[] }[] = [
  { username: 'thu.ld', fullName: 'Thử Lãnh đạo', roles: ['LD'] },
  { username: 'thu.gdda', fullName: 'Thử Giám đốc dự án', roles: ['GDDA'] },
  { username: 'thu.plda', fullName: 'Thử Chuyên viên pháp lý dự án', roles: ['PLDA'] },
  { username: 'thu.ktkh', fullName: 'Thử Chuyên viên kinh tế kế hoạch', roles: ['KTKH'] },
  { username: 'thu.qlcl', fullName: 'Thử Quản lý thiết kế và chất lượng', roles: ['QLCL'] },
  { username: 'thu.ktda', fullName: 'Thử Kế toán dự án', roles: ['KTDA'] },
  { username: 'thu.pcks', fullName: 'Thử Pháp chế và kiểm soát nội bộ', roles: ['PCKS'] },
  { username: 'thu.qtht', fullName: 'Thử Quản trị hệ thống', roles: ['QTHT'] },
  { username: 'thu.gdda_ld', fullName: 'Thử Giám đốc dự án kiêm Lãnh đạo', roles: ['GDDA', 'LD'] },
];

export async function qldaRoleAccounts(prisma: PrismaClient): Promise<string[]> {
  const hash = await bcrypt.hash(ROLE_PASSWORD, 10);
  for (const a of ACCOUNTS) {
    const u = await prisma.user.upsert({
      where: { username: a.username },
      create: { username: a.username, fullName: a.fullName, search: searchText(a.username, a.fullName), passwordHash: hash },
      update: {},
    });
    // The first seat of a role is the one the customer's role stands for; the others are seats of the same kind.
    for (const seat of a.roles.map((r) => QLDA_ROLE_SEATS[r][0]!)) {
      if (!(await prisma.positionHolder.findFirst({ where: { userId: u.id, positionCode: seat, projectCode: ROLE_PROJECT } }))) {
        await prisma.positionHolder.create({ data: { userId: u.id, positionCode: seat, projectCode: ROLE_PROJECT, startsOn: new Date('2026-01-01') } });
      }
    }
  }
  return ACCOUNTS.map((a) => a.username);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.env.NODE_ENV === 'production') throw new Error('QLDA role accounts are for dev and test databases only');
  const prisma = newPrisma();
  console.log(`QLDA role accounts ready: ${(await qldaRoleAccounts(prisma)).join(', ')}`);
  await prisma.$disconnect();
}
