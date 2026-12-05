/**
 * Drops a folder of papers the Khối already holds into a project's inbox and reads them batch by batch: the first
 * test set of spec 16.8 (the DHP dossier) and the move of existing files in part 4 of «Cây thư mục hồ sơ, phương án 3».
 *
 *   npm run intake:folder -- <project> <folder> [--batch 100] [--workers 4] [--limit 20] [--as admin] [--map index.csv]
 *
 * With --map (a CSV «path,folder code», path relative to <folder>) nothing is sent to the AI: a listed file goes straight
 * into its folder, the others stay in the inbox for a person. Use it for a dossier the Khối has already sorted; the
 * reader is for the papers that arrive day by day.
 *
 * Each file keeps its folder path as the hint. It runs again safely: a file whose content the project already
 * holds is skipped. Needs OPENAI_API_KEY in the environment.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { newPrisma } from '../src/db';
import { DOSSIER_OWNER } from '../src/dossier/dossier.controller';
import { PapersService } from '../src/schedule/papers.service';
import { ScheduleService } from '../src/schedule/schedule.service';
import { IntakeService } from '../src/intake/intake.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { OpenAiReader } from '../src/intake/reader';
import { recordAiCall, setAiSink } from '../src/assistant/usage';
import type { PrismaService } from '../src/prisma.service';

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : fallback; };

async function* walk(dir: string): AsyncGenerator<string> {
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.') || e.name === '__MACOSX') continue;
    if (e.isDirectory()) yield* walk(join(dir, e.name));
    else if (e.isFile()) yield join(dir, e.name);
  }
}

async function main() {
  const [project, folder] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
  if (!project || !folder) throw new Error('Cách dùng: npm run intake:folder -- <mã dự án> <thư mục> [--batch 100] [--workers 4] [--limit N] [--as admin]');
  const batch = Number(arg('batch', '100')), workers = Number(arg('workers', '4')), limit = Number(arg('limit', '0'));
  const mapPath = process.argv.includes('--map') ? arg('map', '') : '';
  const reader = new OpenAiReader();
  if (!mapPath && !reader.configured()) throw new Error('Chưa có OPENAI_API_KEY.');
  const prisma = newPrisma();
  const db = prisma as unknown as PrismaService;
  // Calls from here count in the AI log and the month's budget like those of the app.
  setAiSink((c) => recordAiCall(prisma, c));
  const intake = new IntakeService(db, reader, new PapersService(db, new ScheduleService(db)), new NotificationsService(db));
  try {
    const user = await prisma.user.findFirstOrThrow({ where: { username: arg('as', 'admin') } });
    const folders = (await prisma.dossierFolder.findMany({ where: { projectCode: project }, select: { id: true } })).map((f) => f.id);
    const held = new Set((await prisma.storedFile.findMany({ where: { ownerType: DOSSIER_OWNER, ownerId: { in: folders }, deletedAt: null }, select: { sha256: true } })).map((f) => f.sha256));

    // NFC both sides: names from a Mac or a zip often come decomposed.
    const nfc = (x: string) => x.normalize('NFC');
    const leafByCode = new Map((await intake.leaves(project)).filter((l) => l.code).map((l) => [l.code!, l.id]));
    const index = new Map(mapPath ? readFileSync(mapPath, 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((line) => { const i = line.lastIndexOf(','); return [nfc(line.slice(0, i).replace(/^"|"$/g, '')), line.slice(i + 1).trim()] as const; }) : []);
    const folderOf = (path: string) => leafByCode.get(index.get(nfc(path)) ?? '');
    let pending: { path: string; data: Buffer }[] = [];
    let seen = 0, skipped = 0, round = 0;
    const flush = async () => {
      if (!pending.length) return;
      round++;
      const started = new Date();
      const files = pending;
      pending = [];
      const added = await intake.addToInbox(project, (async function* () { yield* files; })(), user.id, mapPath ? { folderOf, read: false } : {});
      if (mapPath) return void console.log(`Đợt ${round}: nạp ${added.added} (vào thư mục ${files.filter((f) => folderOf(f.path)).length}, ở Hộp nạp ${files.filter((f) => !folderOf(f.path)).length}), bỏ qua ${added.skipped.length}`);
      await Promise.all(Array.from({ length: workers }, async () => { while (await intake.processNext()); }));
      const rows = await prisma.intakeItem.groupBy({ by: ['status'], where: { projectCode: project, createdAt: { gte: started } }, _count: true });
      console.log(`Đợt ${round}: nạp ${added.added}, bỏ qua ${added.skipped.length} (${rows.map((r) => `${r.status} ${r._count}`).join(', ')})`);
    };
    for await (const path of walk(folder)) {
      if (limit && seen >= limit) break;
      seen++;
      const data = await readFile(path);
      const sha = createHash('sha256').update(data).digest('hex');
      if (held.has(sha)) { skipped++; continue; }
      held.add(sha);
      pending.push({ path: relative(folder, path), data });
      if (pending.length >= batch) await flush();
    }
    await flush();
    const usage = await prisma.intakeItem.findMany({ where: { projectCode: project }, select: { usage: true } });
    const tokens = usage.reduce((s, u) => { const x = u.usage as { inputTokens?: number; outputTokens?: number }; return { in: s.in + (x.inputTokens ?? 0), out: s.out + (x.outputTokens ?? 0) }; }, { in: 0, out: 0 });
    console.log(`Xong: ${seen} tệp, ${skipped} tệp dự án đã có; token vào ${tokens.in}, ra ${tokens.out}.`);
  } finally {
    await prisma.$disconnect();
  }
}

await main();
