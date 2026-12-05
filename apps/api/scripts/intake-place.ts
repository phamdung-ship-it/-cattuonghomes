/**
 * Puts papers still waiting for their owner into the folder the reader proposed (01/12/2026), and records that folder
 * by id for readings made before it was kept: their index is resolved against the folders that existed when they were read.
 *
 *   npx tsx scripts/intake-place.ts <project> [--dry]
 */
import { newPrisma } from '../src/db';
import { IntakeService } from '../src/intake/intake.service';
import type { Reading } from '../src/intake/reader';
import type { PrismaService } from '../src/prisma.service';

async function main() {
  const project = process.argv[2];
  if (!project) throw new Error('Cách dùng: npx tsx scripts/intake-place.ts <mã dự án> [--dry]');
  const dry = process.argv.includes('--dry');
  const prisma = newPrisma();
  // Only leaves() and place() are used: neither reads a paper nor sends a notice.
  const intake = new IntakeService(prisma as unknown as PrismaService, null as never, null as never, null as never);
  try {
    const items = await prisma.intakeItem.findMany({ where: { projectCode: project, status: { in: ['WAITING', 'DRAFT'] } }, orderBy: { updatedAt: 'asc' } });
    const inbox = await prisma.dossierFolder.findFirstOrThrow({ where: { projectCode: project, parentId: null, code: '00' } });
    let fixed = 0, placed = 0, none = 0;
    for (const item of items) {
      const r = item.result as unknown as Reading;
      let folderId = r.folderId;
      if (folderId === undefined) {
        folderId = (await intake.leaves(project, item.updatedAt))[r.folderIndex]?.id ?? '';
        fixed++;
        if (!dry) await prisma.intakeItem.update({ where: { id: item.id }, data: { result: { ...r, folderId } as never } });
      }
      if (!folderId) { none++; continue; }
      const file = await prisma.storedFile.findFirst({ where: { documentId: item.documentId, latest: true, deletedAt: null } });
      if (file?.ownerId !== inbox.id) continue;
      placed++;
      if (!dry) await intake.place(item.documentId, folderId);
    }
    console.log(`${items.length} tài liệu chờ: ghi lại thư mục ${fixed}, cất vào thư mục ${placed}, chưa có thư mục đề xuất ${none}${dry ? ' (chạy thử)' : ''}.`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
