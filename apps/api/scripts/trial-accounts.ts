/**
 * The trial accounts of docs/walkthrough.md, one per position the customer tries out, with no data of
 * their own. Adds what is missing and never resets a password someone has changed.
 *
 *   npm run accounts:trial
 */
import { searchText } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';

export const TRIAL_PASSWORD: string = process.env.TRIAL_PASSWORD || (() => { throw new Error('Set TRIAL_PASSWORD before running this script'); })();
export const PEOPLE = {
  head: { username: 'pmo.truongphong', fullName: 'Nguyễn Thành Nam', seat: 'HOME-PMO-01' },
  legal: { username: 'pmo.phaply', fullName: 'Trần Thu Hà', seat: 'HOME-PMO-02' },
  design: { username: 'pmo.thietke', fullName: 'Lê Quang Huy', seat: 'HOME-PMO-03' },
  qs: { username: 'pmo.qs', fullName: 'Hoàng Minh Tuấn', seat: 'HOME-PMO-04' },
  site1: { username: 'pmo.giamsat1', fullName: 'Vũ Đức Thắng', seat: 'HOME-PMO-05' },
  site2: { username: 'pmo.giamsat2', fullName: 'Đặng Quốc Bảo', seat: 'HOME-PMO-06' },
  mep: { username: 'pmo.hate', fullName: 'Bùi Hải Long', seat: 'HOME-PMO-07' },
  director: { username: 'bod.giamdoc', fullName: 'Giám đốc Khối (thử)', seat: 'HOME-BOD-01' },
  sales: { username: 'kd.truongphong', fullName: 'Trưởng phòng Kinh doanh (thử)', seat: 'HOME-SAL-01' },
  finChief: { username: 'tc.ketoantruong', fullName: 'Kế toán trưởng (thử)', seat: 'HOME-FIN-01' },
  finClerk: { username: 'tc.thanhtoan', fullName: 'Kế toán thanh toán (thử)', seat: 'HOME-FIN-02' },
  admHead: { username: 'hc.truongphong', fullName: 'Trưởng phòng Hành chính – Tổng hợp (thử)', seat: 'HOME-ADM-01' },
  admHr: { username: 'hc.nhansu', fullName: 'Chuyên viên Hành chính – Nhân sự (thử)', seat: 'HOME-ADM-03' },
  admLegal: { username: 'hc.phapche', fullName: 'Chuyên viên Pháp chế (thử)', seat: 'HOME-ADM-02' },
  admIt: { username: 'hc.it', fullName: 'Chuyên viên IT – Dữ liệu & AI (thử)', seat: 'HOME-ADM-04' },
  control: { username: 'ks.noibo', fullName: 'Chuyên viên Kiểm soát nội bộ (thử)', seat: 'HOME-IC-01' },
  dealer: { username: 'kd.giaodich', fullName: 'Chuyên viên Kinh doanh & Giao dịch (thử)', seat: 'HOME-SAL-02' },
  marketing: { username: 'kd.marketing', fullName: 'Chuyên viên Marketing số (thử)', seat: 'HOME-SAL-03' },
  banHead: { username: 'bkd.giamdoc', fullName: 'Giám đốc Ban (thử)', seat: 'HOME-BKD-01' },
  banMarketing: { username: 'bkd.marketing', fullName: 'Chuyên viên truyền thông marketing (thử)', seat: 'HOME-BKD-02' },
  banLease: { username: 'bkd.chothue', fullName: 'Quản lý kinh doanh tài sản cho thuê (thử)', seat: 'HOME-BKD-03' },
  banAccountant: { username: 'bkd.ketoan', fullName: 'Kế toán Ban (thử)', seat: 'HOME-BKD-04' },
  banSales: { username: 'bkd.tuvan', fullName: 'Nhân viên tư vấn kinh doanh (thử)', seat: 'HOME-BKD-05' },
  banCare: { username: 'bkd.cskh', fullName: 'Nhân viên chăm sóc khách hàng (thử)', seat: 'HOME-BKD-06' },
  banTitles: { username: 'bkd.sodo', fullName: 'Chuyên viên làm sổ đỏ (thử)', seat: 'HOME-BKD-07' },
};
export type Who = keyof typeof PEOPLE;

export async function trialAccounts(prisma: PrismaClient): Promise<Record<Who, { id: string; name: string; seat: string }>> {
  const hash = await bcrypt.hash(TRIAL_PASSWORD, 10);
  const out = {} as Record<Who, { id: string; name: string; seat: string }>;
  for (const [key, p] of Object.entries(PEOPLE) as [Who, (typeof PEOPLE)[Who]][]) {
    const u = await prisma.user.upsert({
      where: { username: p.username },
      create: { username: p.username, fullName: p.fullName, search: searchText(p.username, p.fullName), passwordHash: hash },
      update: {},
    });
    if (!(await prisma.positionHolder.findFirst({ where: { userId: u.id, positionCode: p.seat } }))) {
      await prisma.positionHolder.create({ data: { userId: u.id, positionCode: p.seat, startsOn: new Date('2026-01-01') } });
    }
    out[key] = { id: u.id, name: p.fullName, seat: p.seat };
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const prisma = newPrisma();
  await trialAccounts(prisma);
  console.log(`${Object.keys(PEOPLE).length} trial accounts ready: ${Object.values(PEOPLE).map((p) => p.username).join(', ')}`);
  await prisma.$disconnect();
}
