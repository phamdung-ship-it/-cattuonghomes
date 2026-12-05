/**
 * Go-live clean-up: removes «Dự án mẫu» (99) and what the trial accounts did while trying the app, then locks those
 * accounts and ends their seats so the real holders (mẫu 13) take over. Kept: the real projects as loaded (08 from
 * load:dhp, sales books of 01, 04–07 — imported by a trial account, so «made by a trial account» is NOT a test for
 * sample data), seeded catalogues and the audit log. Prints what it would remove; writes only with --apply.
 *
 *   npm run purge:sample            dry run
 *   npm run purge:sample -- --apply
 */
import { pathToFileURL } from 'node:url';
import { newPrisma } from '../src/db';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { PEOPLE } from './trial-accounts';
import { SAMPLE } from './load-sample';

type Tx = Prisma.TransactionClient;

export async function purgeSample(prisma: PrismaClient, apply: boolean) {
  // «dung» was made by hand on 16/11 for the director before mẫu 13 existed, never used; mẫu 13 makes «dungpham».
  const trial = (await prisma.user.findMany({ where: { username: { in: [...Object.values(PEOPLE).map((p) => p.username), 'dung'] } }, select: { id: true } })).map((u) => u.id);
  const out: Record<string, number> = {};
  const note = (k: string, n: { count: number } | number) => { out[k] = (out[k] ?? 0) + (typeof n === 'number' ? n : n.count); };

  const run = async (tx: Tx) => {
    const p = { projectCode: SAMPLE };
    // Files hang off folders, drawings and inspections by id, with no foreign key: mark them deleted before the rows go.
    const owners = [
      ...(await tx.dossierFolder.findMany({ where: p, select: { id: true } })),
      ...(await tx.drawing.findMany({ where: p, select: { id: true } })),
      ...(await tx.inspection.findMany({ where: p, select: { id: true } })),
    ].map((o) => o.id);
    note('stored_file (đánh dấu xoá)', await tx.storedFile.updateMany({ where: { ownerId: { in: owners }, deletedAt: null }, data: { deletedAt: new Date() } }));
    // Children that block deleting the project (ON DELETE RESTRICT); the rest go with it by cascade.
    note('contract', await tx.contract.deleteMany({ where: p }));
    note('schedule_task', await tx.scheduleTask.deleteMany({ where: p }));
    note('lot_step', await tx.lotStep.deleteMany({ where: p }));
    note('lot', await tx.lot.deleteMany({ where: p }));
    note('land_use', await tx.landUse.deleteMany({ where: p }));
    note('plan_baseline', await tx.planBaseline.deleteMany({ where: p }));
    note('sale_price', await tx.salePrice.deleteMany({ where: p }));
    note('sale_unit', await tx.saleUnit.deleteMany({ where: p }));
    note('weekly_report', await tx.weeklyReport.deleteMany({ where: p }));
    note('contact', await tx.contact.deleteMany({ where: p }));
    note('work', await tx.work.deleteMany({ where: p }));
    note('project 99', await tx.project.deleteMany({ where: { code: SAMPLE } }));

    // Papers the trial accounts drafted while trying screens (none of these was loaded from the Khối's files).
    note('timesheet + pay_period', await tx.payPeriod.deleteMany({}));
    note('exec_report', await tx.execReport.deleteMany({}));
    note('finance_report', await tx.financeReport.deleteMany({}));
    note('staff_report', await tx.staffReport.deleteMany({}));
    note('state_report', await tx.stateReport.deleteMany({}));
    note('sale_launch_check', await tx.saleLaunchCheck.deleteMany({}));
    note('notification', await tx.notification.deleteMany({}));
    note('reminder_log', await tx.reminderLog.deleteMany({}));

    // Trial accounts: locked, signed out, seats ended yesterday (a seat held «until today» still counts as held today,
    // and the real holders loaded next would share it). Not deleted: the sales imports name one as importer.
    const yesterday = new Date(new Date(Date.now() + 7 * 3600e3 - 86400e3).toISOString().slice(0, 10));
    note('position_holder (kết thúc)', await tx.positionHolder.updateMany({ where: { userId: { in: trial }, OR: [{ endsOn: null }, { endsOn: { gt: yesterday } }] }, data: { endsOn: yesterday } }));
    note('delegation', await tx.delegation.deleteMany({ where: { OR: [{ toUserId: { in: trial } }, { createdBy: { in: trial } }] } }));
    note('session', await tx.session.deleteMany({ where: { userId: { in: trial } } }));
    note('user (khoá)', await tx.user.updateMany({ where: { id: { in: trial }, status: 'ACTIVE' }, data: { status: 'DISABLED' } }));
    if (!apply) throw new DryRun();
  };

  try {
    await prisma.$transaction(run, { timeout: 300_000, maxWait: 30_000 });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  return { applied: apply, trialAccounts: trial.length, rows: out };
}

class DryRun extends Error {}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const prisma = newPrisma();
  const r = await purgeSample(prisma, process.argv.includes('--apply'));
  console.log(r.applied ? 'ĐÃ XOÁ' : 'CHẠY THỬ (chưa ghi; thêm --apply để ghi)', `· ${r.trialAccounts} tài khoản thử`);
  for (const [k, n] of Object.entries(r.rows)) console.log(`  ${k}: ${n}`);
  await prisma.$disconnect();
}
