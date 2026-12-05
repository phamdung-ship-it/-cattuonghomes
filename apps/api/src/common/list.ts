import { ConflictException, NotFoundException } from '@nestjs/common';
import { fold } from '@home/server-kit';
import { Prisma } from '../generated/prisma/client';

export type ListQuery = Record<string, string | undefined>;

export interface Page<T> {
  items: T[];
  total: number;
}

export const MAX_PAGE_SIZE = 100;

/**
 * Every list endpoint pages through this, so no screen can ask for a whole table. `sort` is
 * `field:asc|desc` and only fields listed in `sortable` are honoured; anything else falls back.
 * A field written `budget?` may be empty: empty rows go last either way, or Postgres puts them
 * first when sorting down and the biggest amounts disappear off the first page. A dotted field
 * sorts by a relation («project.stage»); `tiebreak` orders rows the first key leaves equal. It must be the model's
 * unique key (`id` unless given): without it, rows sharing a date drift between pages, so some show twice and some never.
 */
export function pageArgs(q: ListQuery, sortable: readonly string[], fallback: `${string}:${'asc' | 'desc'}`, tiebreak = 'id') {
  const page = Math.max(0, Math.floor(Number(q.page)) || 0);
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(q.size)) || 20));
  const wanted = q.sort?.split(':') ?? [];
  const known = sortable.find((f) => f.replace(/\?$/, '') === wanted[0]);
  const [field, dir] = known ? [known, wanted[1]] : fallback.split(':');
  const order = dir === 'desc' ? 'desc' : 'asc';
  const name = field!.replace(/\?$/, '');
  const leaf: unknown = field!.endsWith('?') ? { sort: order, nulls: 'last' } : order;
  const primary = name.split('.').reduceRight((inner, key) => ({ [key]: inner }), leaf);
  // Typed loosely on purpose: each caller hands it to its own model's findMany.
  return { skip: page * size, take: size, orderBy: (name !== tiebreak ? [primary, { [tiebreak]: 'asc' }] : primary) as never };
}

export async function paged<T>(rows: Promise<T[]>, total: Promise<number>): Promise<Page<T>> {
  const [items, count] = await Promise.all([rows, total]);
  return { items, total: count };
}

export const searchWhere = (q?: string) => (q?.trim() ? { search: { contains: fold(q.trim()) } } : {});

export const boolParam = (v?: string) => (v === 'true' ? true : v === 'false' ? false : undefined);

/** «a,b,c» → values, keeping only the allowed ones. */
export function listParam<T extends string>(v: string | undefined, allowed: readonly T[]): T[] | undefined {
  const values = v?.split(',').filter((x): x is T => (allowed as readonly string[]).includes(x));
  return values?.length ? values : undefined;
}

/** Turns the database refusals every write can hit into answers a person can act on. */
export function friendlyWriteError(e: unknown, messages: { unique?: string; inUse?: string } = {}): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2002') throw new ConflictException(messages.unique ?? 'Mã này đã có.');
    if (e.code === 'P2025') throw new NotFoundException('Không tìm thấy dữ liệu, có thể đã bị xoá.');
    if (e.code === 'P2003') throw new ConflictException(messages.inUse ?? 'Dữ liệu đang được dùng nên không xoá được. Hãy chuyển sang «Ngưng dùng».');
  }
  throw e;
}

/**
 * For a table without a folded `search` column: the text typed, found in any of these fields, case and accents as
 * stored. A dotted field reaches through a relation («customer.name»).
 */
export function textWhere(q: string | undefined, fields: string[]) {
  const t = q?.trim();
  if (!t) return {};
  return { OR: fields.map((f) => f.split('.').reduceRight<unknown>((inner, key) => ({ [key]: inner }), { contains: t, mode: 'insensitive' })) } as never;
}
