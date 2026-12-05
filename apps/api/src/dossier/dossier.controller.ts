import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { ScheduleService } from '../schedule/schedule.service';
import { DOSSIER_TREE, INBOX, PRIVATE_CODES, REPEAT, RETIRED, ruleOf, TRASH, type Adds, type TreeNode } from './tree';

export const DOSSIER_OWNER = 'dossier';
/** Rule 9: the inbox is sorted within five working days. */
const INBOX_DAYS = 5;

class AddFolder {
  @IsUUID() parentId!: string;
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
}
class RenameFolder {
  @Transform(trim) @IsString() @Length(1, 200) name!: string;
}
class MoveFile {
  @IsUUID() folderId!: string;
}

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

async function plant(tx: Tx, projectCode: string, parentId: string | null, nodes: TreeNode[]) {
  for (const [sortOrder, n] of nodes.entries()) {
    const f = await tx.dossierFolder.create({ data: { projectCode, parentId, code: n.code ?? null, name: n.name, adds: n.adds ?? null, sortOrder } });
    if (n.children) await plant(tx, projectCode, f.id, n.children);
  }
}

/** A folder someone adds under `parent`, with the sub-folders the tree lays out for it; buildings are numbered 04.1, 04.2… */
async function addUnder(tx: Tx, parent: { id: string; projectCode: string; code: string | null; adds: string | null }, name: string, sortOrder: number) {
  const code = parent.adds === 'work' ? `${parent.code}.${sortOrder + 1}` : null;
  const f = await tx.dossierFolder.create({ data: { projectCode: parent.projectCode, parentId: parent.id, code, name, fixed: false, sortOrder } });
  await plant(tx, parent.projectCode, f.id, REPEAT[parent.adds as Adds].children);
  return f;
}

/** Whether a folder sits under 03.3 or 03.4, whose papers only people with the private right may open. */
export async function isPrivateFolder(db: Db, id: string): Promise<boolean> {
  for (let f = await db.dossierFolder.findUnique({ where: { id }, select: { code: true, parentId: true } }); f; f = f.parentId ? await db.dossierFolder.findUnique({ where: { id: f.parentId }, select: { code: true, parentId: true } }) : null) {
    if (f.code && PRIVATE_CODES.includes(f.code)) return true;
  }
  return false;
}

/** Rule 4: files only in a folder with nothing below it. */
export const isLeaf = (db: Db, id: string) => db.dossierFolder.findFirst({ where: { id, adds: null, children: { none: {} } } });

@Controller('dossier')
export class DossierController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ScheduleService) private readonly plans: ScheduleService,
  ) {}

  @Get(':project')
  @Need('pm.dossier.view', 'pm.dossier')
  async tree(@Param('project') code: string, @Req() req: AuthedRequest) {
    const project = await this.prisma.project.findUnique({ where: { code }, select: { code: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const folders = await ensureTree(this.prisma, code);
    const files = await this.prisma.storedFile.findMany({
      where: { ownerType: DOSSIER_OWNER, latest: true, deletedAt: null, ownerId: { in: folders.map((f) => f.id) } }, select: { ownerId: true, createdAt: true },
    });
    const count = new Map<string, number>();
    for (const f of files) count.set(f.ownerId, (count.get(f.ownerId) ?? 0) + 1);
    const byId = new Map(folders.map((f) => [f.id, f]));
    const privateIds = new Set<string>();
    for (const f of folders) for (let p: typeof f | undefined = f; p; p = p.parentId ? byId.get(p.parentId) : undefined) if (p.code && PRIVATE_CODES.includes(p.code)) { privateIds.add(f.id); break; }
    const inbox = folders.find((f) => f.code === INBOX && !f.parentId);
    const inLot = (f: (typeof folders)[number]) => { const lot = f.parentId ? byId.get(f.parentId) : undefined; const above = lot?.parentId ? byId.get(lot.parentId) : undefined; return above?.adds === 'lot'; };
    const cal = await this.plans.calendar(code);
    const today = vnDay(new Date());
    const waiting = files.filter((f) => f.ownerId === inbox?.id);
    const [works, lots, contracts] = await Promise.all([
      this.prisma.work.findMany({ where: { projectCode: code, active: true }, orderBy: { code: 'asc' }, select: { name: true } }),
      this.prisma.lot.findMany({ where: { projectCode: code }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
      this.prisma.contract.findMany({ where: { projectCode: code, kind: { not: 'CONSTRUCTION' } }, orderBy: { number: 'asc' }, select: { number: true, name: true } }),
    ]);
    return {
      canEdit: can(req.auth, 'pm.dossier'),
      canPrivate: can(req.auth, 'pm.dossier.private'),
      folders: folders.map((f) => ({ id: f.id, parentId: f.parentId, code: f.code, name: f.name, adds: f.adds, fixed: f.fixed, files: count.get(f.id) ?? 0, private: privateIds.has(f.id), rule: ruleOf(f, inLot(f)) ?? null })),
      inbox: { files: waiting.length, overdue: waiting.filter((f) => cal.diff(vnDay(f.createdAt), today) > INBOX_DAYS).length },
      adds: Object.fromEntries(Object.entries(REPEAT).map(([k, v]) => [k, v.label])),
      suggest: { work: works.map((w) => w.name), lot: lots.map((l) => `${l.code} - ${l.name}`), job: contracts.map((c) => `${c.number} - ${c.name}`), parcel: [] },
      notRequired: [INBOX, RETIRED, TRASH],
    };
  }

  @Post(':project/folders')
  @Need('pm.dossier')
  async add(@Param('project') code: string, @Body(body(AddFolder)) dto: AddFolder) {
    const parent = await this.prisma.dossierFolder.findUnique({ where: { id: dto.parentId } });
    if (!parent || parent.projectCode !== code) throw new NotFoundException('Không tìm thấy thư mục.');
    if (!parent.adds) throw new BadRequestException('Thư mục này không thêm thư mục con.');
    const last = await this.prisma.dossierFolder.aggregate({ where: { parentId: parent.id }, _max: { sortOrder: true } });
    const f = await this.prisma.$transaction((tx) => addUnder(tx, parent, dto.name, (last._max.sortOrder ?? -1) + 1))
      .catch((e) => friendlyWriteError(e, { unique: 'Đã có thư mục cùng tên ở đây.' }));
    return { id: f.id };
  }

  @Patch('folders/:id')
  @Need('pm.dossier')
  async rename(@Param('id', ParseUUIDPipe) id: string, @Body(body(RenameFolder)) dto: RenameFolder) {
    const f = await this.added(id);
    await this.prisma.dossierFolder.update({ where: { id: f.id }, data: { name: dto.name } }).catch((e) => friendlyWriteError(e, { unique: 'Đã có thư mục cùng tên ở đây.' }));
    return { ok: true };
  }

  @Delete('folders/:id')
  @Need('pm.dossier')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const f = await this.added(id);
    const all = await this.prisma.dossierFolder.findMany({ where: { projectCode: f.projectCode }, select: { id: true, parentId: true } });
    const ids = [f.id];
    for (let i = 0; i < ids.length; i++) for (const c of all) if (c.parentId === ids[i]) ids.push(c.id);
    const held = await this.prisma.storedFile.count({ where: { ownerType: DOSSIER_OWNER, ownerId: { in: ids }, deletedAt: null } });
    if (held) throw new ConflictException(`Thư mục còn ${held} tệp. Chuyển hoặc xoá các tệp trước rồi mới xoá thư mục.`);
    await this.prisma.dossierFolder.delete({ where: { id: f.id } });
    return { ok: true };
  }

  /** Filing a paper from the inbox, or retiring a superseded one to 90: every version moves together. */
  @Post('files/:documentId/move')
  @HttpCode(200)
  @Need('pm.dossier')
  async move(@Param('documentId', ParseUUIDPipe) documentId: string, @Body(body(MoveFile)) dto: MoveFile, @Req() req: AuthedRequest) {
    const file = await this.prisma.storedFile.findFirst({ where: { documentId, ownerType: DOSSIER_OWNER, latest: true, deletedAt: null } });
    if (!file) throw new NotFoundException('Không tìm thấy tệp.');
    const [from, to] = await Promise.all([this.prisma.dossierFolder.findUnique({ where: { id: file.ownerId } }), isLeaf(this.prisma, dto.folderId)]);
    if (!to || !from || to.projectCode !== from.projectCode) throw new BadRequestException('Chỉ chuyển tệp vào thư mục cấp cuối của cùng dự án.');
    if (!can(req.auth, 'pm.dossier.private') && ((await isPrivateFolder(this.prisma, from.id)) || (await isPrivateFolder(this.prisma, to.id)))) {
      throw new ForbiddenException('Thư mục này chỉ người được phân quyền mới chuyển được.');
    }
    await this.prisma.storedFile.updateMany({ where: { documentId }, data: { ownerId: to.id } });
    return { ok: true };
  }

  private async added(id: string) {
    const f = await this.prisma.dossierFolder.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy thư mục.');
    if (f.fixed) throw new BadRequestException('Thư mục theo cây hồ sơ chuẩn, không đổi tên hay xoá được.');
    return f;
  }
}

/** A group the customer added after a project's tree was laid down (07 on 14/11), slotted in by its number. */
async function topUp(prisma: PrismaService, code: string, missing: TreeNode[]) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dossier:${code}`}))`;
    for (const n of missing) {
      if (await tx.dossierFolder.count({ where: { projectCode: code, parentId: null, code: n.code ?? null } })) continue;
      const f = await tx.dossierFolder.create({ data: { projectCode: code, parentId: null, code: n.code ?? null, name: n.name, sortOrder: DOSSIER_TREE.indexOf(n) } });
      if (n.children) await plant(tx, code, f.id, n.children);
    }
    for (const [i, n] of DOSSIER_TREE.entries()) await tx.dossierFolder.updateMany({ where: { projectCode: code, parentId: null, code: n.code ?? null }, data: { sortOrder: i } });
  });
}

/** Lays the tree down the first time a project's records are opened, with its buildings under «04 Xây dựng». */
export async function ensureTree(prisma: PrismaService, code: string) {
  const order = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];
  const existing = await prisma.dossierFolder.findMany({ where: { projectCode: code }, orderBy: order });
  if (existing.length) {
    const missing = DOSSIER_TREE.filter((n) => !existing.some((f) => !f.parentId && f.code === n.code));
    if (missing.length) await topUp(prisma, code, missing);
    if (!(await syncJobs(prisma, code)) && !missing.length) return existing;
    return prisma.dossierFolder.findMany({ where: { projectCode: code }, orderBy: order });
  }
  await prisma.$transaction(async (tx) => {
    // Two first visits at once would each plant a tree; the lock lets one through and the other sees it.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dossier:${code}`}))`;
    if (await tx.dossierFolder.count({ where: { projectCode: code } })) return;
    await plant(tx, code, null, DOSSIER_TREE);
    const build = await tx.dossierFolder.findFirstOrThrow({ where: { projectCode: code, parentId: null, adds: 'work' } });
    const works = await tx.work.findMany({ where: { projectCode: code, active: true }, orderBy: { code: 'asc' }, select: { name: true } });
    for (const [i, w] of works.entries()) await addUnder(tx, build, w.name, i);
  }, { timeout: 30_000 });
  await syncJobs(prisma, code);
  return prisma.dossierFolder.findMany({ where: { projectCode: code }, orderBy: order });
}

/**
 * One folder under 05.1 per consultancy contract the project holds (part 1 of phương án 3: named by its number), so
 * the reader has the contract's six sub-folders to file its papers into instead of a general folder.
 */
export async function syncJobs(prisma: PrismaService, code: string): Promise<boolean> {
  const has = (names: string[], number: string) => names.some((n) => n === number || n.startsWith(`${number} `));
  const missingNow = async (db: Db) => {
    const [contracts, jobs] = await Promise.all([
      db.contract.findMany({ where: { projectCode: code, kind: 'CONSULTING', number: { not: null } }, orderBy: { number: 'asc' }, select: { number: true, name: true } }),
      db.dossierFolder.findMany({ where: { projectCode: code, parent: { code: { in: ['05.1', '05.2'] } } }, select: { name: true } }),
    ]);
    return contracts.filter((c) => c.number!.trim() && !has(jobs.map((j) => j.name), c.number!.trim()));
  };
  if (!(await missingNow(prisma)).length) return false;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dossier:${code}`}))`;
    const parent = await tx.dossierFolder.findFirst({ where: { projectCode: code, code: '05.1', adds: 'job' } });
    if (!parent) return;
    let order = (await tx.dossierFolder.aggregate({ where: { parentId: parent.id }, _max: { sortOrder: true } }))._max.sortOrder ?? -1;
    for (const c of await missingNow(tx)) await addUnder(tx, parent, `${c.number!.trim()} - ${c.name}`.slice(0, 200), ++order);
  }, { timeout: 60_000 });
  return true;
}
