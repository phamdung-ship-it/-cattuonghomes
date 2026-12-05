import type { newPrisma } from '../src/db';

type Db = ReturnType<typeof newPrisma>;
export const SOURCE = 'kd-app';

/** Their ref -> id of our record, for one kind of record. A ref may point at a record since deleted, so look the id up before trusting it. */
export async function refsOf(db: Db, entity: string): Promise<Map<string, string>> {
  const rows = await db.saleImportRef.findMany({ where: { source: SOURCE, entity }, select: { ref: true, recordId: true } });
  return new Map(rows.map((r) => [r.ref, r.recordId]));
}

export async function remember(db: Db, entity: string, ref: string, recordId: string) {
  await db.saleImportRef.upsert({ where: { source_entity_ref: { source: SOURCE, entity, ref } }, create: { source: SOURCE, entity, ref, recordId }, update: { recordId } });
}

export async function forget(db: Db, entity: string, recordId: string) {
  await db.saleImportRef.deleteMany({ where: { source: SOURCE, entity, recordId } });
}

/** Our record for their ref, or null when it was never brought in or has since been deleted. */
export async function ours<T>(refs: Map<string, string>, ref: string, get: (id: string) => Promise<T | null>): Promise<T | null> {
  const id = refs.get(ref);
  return id ? get(id) : null;
}
