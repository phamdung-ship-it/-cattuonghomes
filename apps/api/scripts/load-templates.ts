/**
 * Loads a folder of filled data templates («01 Dự án.xlsx» … «20 Sản phẩm bán hàng.xlsx») in template order, through
 * the same checks and loaders as the «Nạp dữ liệu» screen. For the go-live load on the API pod, where signing in as
 * the administrator over HTTP is not an option. Prints each file's check; writes only with --apply, and then only the
 * rows that pass (the screen's «nạp các dòng đúng»).
 *
 *   npm run load:templates -- <folder> [--apply] [--only=01,13] [--as=<username>]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import { LOADERS, planRows } from '../src/catalog/data-loaders';
import { readTemplate, TEMPLATES } from '../src/catalog/data-templates';
import type { PrismaService } from '../src/prisma.service';
import { ScheduleService } from '../src/schedule/schedule.service';

async function main() {
  const [folder] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!folder) throw new Error('Cách dùng: npm run load:templates -- <thư mục> [--apply] [--only=01,13] [--as=<tên đăng nhập>]');
  const apply = process.argv.includes('--apply');
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
  const asName = process.argv.find((a) => a.startsWith('--as='))?.slice(5) ?? 'admin';
  const prisma = newPrisma();
  const db = prisma as unknown as PrismaService;
  const plans = new ScheduleService(db);
  const by = (await prisma.user.findUniqueOrThrow({ where: { username: asName }, select: { id: true } })).id;
  const files = readdirSync(folder).filter((f) => f.endsWith('.xlsx') && !f.startsWith('~$'));

  for (const t of TEMPLATES) {
    if (only && !only.includes(t.key)) continue;
    const file = files.find((f) => f.startsWith(`${t.key} `));
    if (!file) continue;
    const loader = LOADERS[t.key]!;
    const raw = (await readTemplate(t, readFileSync(join(folder, file)))).filter((r) => !loader.skip?.(r));
    const plan = await planRows(t, raw, { prisma: db, plans, by });
    console.log(`\n${file}: ${raw.length} dòng · mới ${plan.created} · sửa ${plan.updated} · giữ ${plan.unchanged} · lỗi ${plan.errors.length} · lưu ý ${plan.warnings.length}`);
    for (const e of plan.errors.slice(0, 8)) console.log(`  lỗi dòng ${e.row}: ${e.message}`);
    if (plan.errors.length > 8) console.log(`  … và ${plan.errors.length - 8} lỗi nữa`);
    for (const w of [...new Set(plan.warnings.map((w) => w.message))].slice(0, 5)) console.log(`  lưu ý: ${w}`);
    if (!apply || !plan.writes.length) continue;
    await prisma.$transaction(async (tx) => { for (const w of plan.writes) await w(tx); }, { timeout: 300_000, maxWait: 30_000 });
    for (const p of plan.projects) await plans.recalc(p);
    console.log(`  ĐÃ NẠP ${plan.writes.length} thao tác`);
  }
  await prisma.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
