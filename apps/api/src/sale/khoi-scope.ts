import type { PrismaClient } from '../generated/prisma/client';

/**
 * The Khối's sales screens read like the Khối's own sales app: «Tất cả dự án» is the Khối's projects, never the Ban's,
 * and a Khối project shows what was drawn up in the app. Contracts taken over from the debt workbooks (`legacy`) predate
 * that app, so they are shown apart (`source=ledger`) instead of inflating its figures. A Ban project picked by name
 * keeps all of its records: its whole history is the workbook.
 */
export type Source = 'app' | 'ledger';
export interface Scope { projectCode: string | { in: string[] }; legacy?: boolean }

export const asSource = (s: string | undefined): Source => (s === 'ledger' ? 'ledger' : 'app');

export async function khoiProjects(db: PrismaClient) {
  const ban = (await db.saleSetting.findMany({ where: { owner: 'BAN' }, select: { projectCode: true } })).map((s) => s.projectCode);
  return (await db.project.findMany({ where: { code: { notIn: ban } }, select: { code: true } })).map((p) => p.code);
}

export async function khoiScope(db: PrismaClient, project: string | undefined, source: Source = 'app'): Promise<Scope> {
  if (project && (await db.saleSetting.count({ where: { projectCode: project, owner: 'BAN' } }))) return { projectCode: project };
  return { projectCode: project || { in: await khoiProjects(db) }, legacy: source === 'ledger' };
}

/** The same scope on a contract relation, for lists that reach the contract through an installment, receipt or unit. */
export const contractIn = (s: Partial<Scope>) => ({ projectCode: s.projectCode, ...(s.legacy !== undefined && { legacy: s.legacy }) });

/** Row houses and the few units known only from the debt workbook (`fromLedger`) are listed with `source=ledger`. */
export const unitIn = (s: Scope) => ({ projectCode: s.projectCode, ...(s.legacy !== undefined && { fromLedger: s.legacy }) });

/** Units a project's count shows: all of a Ban project's, and of a Khối project those on its board. */
export const onBoard = (khoi: string[]) => ({ NOT: { fromLedger: true, projectCode: { in: khoi } } });
