/**
 * First passwords for accounts nobody has signed in to yet (made by «13 Nhân sự»): a temporary password each, changed
 * at first sign-in, written to one workbook for the administrator to hand out. Prints only how many, never a password.
 *
 *   npm run issue:passwords -- <out.xlsx> [--apply]
 */
import { randomInt } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import * as bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { newPrisma } from '../src/db';

// Same alphabet as the Tài khoản screen (packages/ui password.ts), which the API image does not carry: no 0/O, 1/l/I.
const LETTERS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
export function tempPassword(length = 10): string {
  const all = LETTERS + DIGITS;
  const chars = Array.from({ length }, () => all[randomInt(all.length)]!);
  chars[0] = LETTERS[randomInt(LETTERS.length)]!;
  chars[1 + randomInt(length - 1)] = DIGITS[randomInt(DIGITS.length)]!;
  return chars.join('');
}

async function main() {
  const [out] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!out) throw new Error('Cách dùng: npm run issue:passwords -- <tệp.xlsx> [--apply]');
  const prisma = newPrisma();
  const users = await prisma.user.findMany({
    where: { status: 'ACTIVE', systemAdmin: false, lastLoginAt: null, mustChangePassword: true, email: { not: null } },
    orderBy: { username: 'asc' },
    include: { holdings: { where: { OR: [{ endsOn: null }, { endsOn: { gte: new Date() } }] }, include: { position: { select: { title: true } } } } },
  });
  console.log(`${users.length} tài khoản chưa đăng nhập lần nào${process.argv.includes('--apply') ? '' : ' (chạy thử, chưa đặt mật khẩu)'}`);
  if (!process.argv.includes('--apply')) return prisma.$disconnect();

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tài khoản');
  ws.columns = [
    { header: 'Họ tên', key: 'name', width: 28 }, { header: 'Vị trí', key: 'seat', width: 48 }, { header: 'Email', key: 'email', width: 34 },
    { header: 'Tên đăng nhập', key: 'username', width: 24 }, { header: 'Mật khẩu tạm (đổi ở lần đăng nhập đầu)', key: 'password', width: 22 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const u of users) {
    const password = tempPassword();
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, failedAttempts: 0, lockedUntil: null } });
    ws.addRow({ name: u.fullName, seat: [...new Set(u.holdings.map((p) => p.position.title))].join('; '), email: u.email, username: u.username, password });
  }
  await wb.xlsx.writeFile(out);
  console.log(`Đã đặt mật khẩu tạm và ghi ${out}`);
  await prisma.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
