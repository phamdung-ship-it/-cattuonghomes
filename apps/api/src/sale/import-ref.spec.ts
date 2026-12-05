import { describe, expect, it } from 'vitest';
import { forget, ours, refsOf, remember } from '../../scripts/import-ref';

function fakeDb() {
  const rows: { source: string; entity: string; ref: string; recordId: string }[] = [];
  const db = { saleImportRef: {
    findMany: async ({ where }: { where: { source: string; entity: string } }) => rows.filter((r) => r.source === where.source && r.entity === where.entity),
    upsert: async ({ create, update }: { create: (typeof rows)[number]; update: { recordId: string } }) => {
      const hit = rows.find((r) => r.source === create.source && r.entity === create.entity && r.ref === create.ref);
      if (hit) hit.recordId = update.recordId; else rows.push({ ...create });
    },
    deleteMany: async ({ where }: { where: { source: string; entity: string; recordId: string } }) => {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.entity === where.entity && rows[i]!.recordId === where.recordId) rows.splice(i, 1);
    },
  } };
  return { db: db as never, rows };
}

describe('import refs', () => {
  it('finds a record again by their ref and keeps one row per ref', async () => {
    const { db, rows } = fakeDb();
    await remember(db, 'notice', 'TB-1', 'id-1');
    await remember(db, 'notice', 'TB-1', 'id-2');
    await remember(db, 'booking', 'TB-1', 'id-3');
    expect(rows).toHaveLength(2);
    expect((await refsOf(db, 'notice')).get('TB-1')).toBe('id-2');
    expect((await refsOf(db, 'booking')).get('TB-1')).toBe('id-3');
  });

  it('treats a ref whose record is gone as not brought in, and forgets refs of a deleted record', async () => {
    const { db, rows } = fakeDb();
    await remember(db, 'notice', 'TB-1', 'id-1');
    const refs = await refsOf(db, 'notice');
    expect(await ours(refs, 'TB-1', async () => null)).toBeNull();
    expect(await ours(refs, 'TB-9', async () => ({ id: 'x' }))).toBeNull();
    expect(await ours(refs, 'TB-1', async (id) => ({ id }))).toEqual({ id: 'id-1' });
    await forget(db, 'notice', 'id-1');
    expect(rows).toHaveLength(0);
  });
});
