/**
 * Moves the Khối Home staff out of HTQT's EMP app: the personnel record and the labour contracts. Each person is the
 * account of ours with the same full name (accents included); one with no account gets a closed-password one that an
 * administrator opens later. Every record keeps an ImportRef, so running it again only adds what is new.
 *
 *   psql -At -f scripts/htqt-staff-extract.sql > htqt-staff.json      (on the HTQT database)
 *   npx tsx scripts/load-htqt-staff.ts --from=htqt-staff.json [--apply]
 *
 * Without --apply it counts what it would write and what it cannot place. Pay, timesheets and payslips stay in HTQT.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { searchText } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import { newPrisma } from '../src/db';
import type { LabourContractKind, PrismaClient } from '../src/generated/prisma/client';

type Day = string | null;
interface Employee {
  id: string; code: string | null; fullName: string; entityId: string | null; department: string | null; position: string | null; status: string;
  birthDate: Day; gender: string | null; idNumber: string | null; idIssuedOn: Day; idIssuedBy: string | null; phone: string | null; email: string | null;
  address: string | null; joinedOn: Day; leftOn: Day; socialInsuranceNo: string | null; note: string | null;
}
interface Contract { id: string; employeeId: string; number: string | null; kind: string; startsOn: Day; endsOn: Day; entityId: string | null; note: string | null; closedAt: Day; closeReason: string | null }
export interface HtqtStaff { entities: { id: string; taxCode: string | null }[]; employees: Employee[] | null; contracts: Contract[] | null }

const day = (v: Day) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : null);
/** Names compare as written: «Huyền» and «Huyên» are two people of the Khối, so accents are kept. */
export const sameName = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
export const contractKind = (k: string): LabourContractKind => (k === 'PROBATION' ? 'PROBATION' : k === 'INDEFINITE' ? 'INDEFINITE' : k === 'FIXED_TERM' ? 'FIXED' : 'SERVICE');
const text = (v: string | null | undefined) => (v ?? '').trim();

export async function load(db: PrismaClient, data: HtqtStaff, apply: boolean) {
  const out: Record<string, number> = {};
  const count = (k: string, n = 1) => { out[k] = (out[k] ?? 0) + n; };
  const refs = new Map((await db.importRef.findMany({ where: { key: { startsWith: 'htqt:staff:' } } })).map((r) => [r.key, r.targetId]));
  const labour = new Set((await db.importRef.findMany({ where: { key: { startsWith: 'htqt:labour:' } }, select: { key: true } })).map((r) => r.key));
  const ours = await db.legalEntity.findMany({ select: { code: true, taxCode: true } });
  const entity = new Map(data.entities.flatMap((e) => { const hit = ours.find((o) => o.taxCode && o.taxCode === e.taxCode); return hit ? [[e.id, hit.code] as const] : []; }));
  const users = await db.user.findMany({ select: { id: true, fullName: true, username: true, employeeCode: true, phone: true, email: true } });
  const byName = new Map<string, typeof users>();
  for (const u of users) byName.set(sameName(u.fullName), [...(byName.get(sameName(u.fullName)) ?? []), u]);
  const taken = new Set(users.flatMap((u) => [u.username, u.employeeCode ?? '']));
  const fake = () => `00000000-0000-4000-8000-${String(Object.values(out).reduce((a, b) => a + b, 0)).padStart(12, '0')}`;
  const person = new Map<string, { userId: string; e: Employee }>();

  for (const e of data.employees ?? []) {
    const key = `htqt:staff:${e.id}`;
    let userId = refs.get(key);
    if (!userId) {
      const same = byName.get(sameName(e.fullName)) ?? [];
      if (same.length > 1) { count('staff skipped: two accounts share the name'); continue; }
      if (same[0]) { userId = same[0].id; count('staff matched to an account'); }
      else {
        // Usernames and codes of ours win; HTQT's code is kept on the record's note when it clashes.
        let username = text(e.code).toLowerCase() || `nv.${e.id.slice(0, 8)}`;
        while (taken.has(username)) username += '.home';
        const employeeCode = e.code && !taken.has(e.code) ? e.code : null;
        taken.add(username); if (employeeCode) taken.add(employeeCode);
        count('account created (password closed)');
        userId = apply ? (await db.user.create({ data: {
          username, fullName: e.fullName.trim(), employeeCode, phone: text(e.phone) || null, email: text(e.email) || null,
          status: e.status === 'LEFT' ? 'DISABLED' : 'ACTIVE', mustChangePassword: true,
          passwordHash: await bcrypt.hash(randomBytes(24).toString('base64url'), 10), search: searchText(username, e.fullName, employeeCode),
        } })).id : fake();
      }
      if (apply) await db.importRef.create({ data: { key, targetId: userId, note: `HTQT ${e.code ?? ''} · ${e.department ?? ''}` } });
    } else count('staff already in');
    person.set(e.id, { userId, e });

    // What the Khối typed here stays; HTQT only fills the blanks.
    const cur = apply ? await db.employeeRecord.findUnique({ where: { userId } }) : null;
    const pick = <T>(now: T | null | undefined, then: T | null) => (now !== null && now !== undefined && now !== '' ? now : then);
    const seat = [e.department && `Phòng trên HTQT: ${e.department}`, e.position && `Chức danh: ${e.position}`, e.note].filter(Boolean).join(' · ');
    const fields = {
      birthDate: pick(cur?.birthDate, day(e.birthDate)), gender: pick(cur?.gender, ['Nam', 'Nữ'].includes(text(e.gender)) ? text(e.gender) : '') ?? '',
      idNumber: pick(cur?.idNumber, text(e.idNumber)) ?? '', idIssuedOn: pick(cur?.idIssuedOn, day(e.idIssuedOn)), idIssuedBy: pick(cur?.idIssuedBy, text(e.idIssuedBy)) ?? '',
      address: pick(cur?.address, text(e.address)) ?? '', socialInsuranceNo: pick(cur?.socialInsuranceNo, text(e.socialInsuranceNo)) ?? '',
      joinedOn: pick(cur?.joinedOn, day(e.joinedOn)), leftOn: pick(cur?.leftOn, day(e.leftOn)), note: pick(cur?.note, seat) ?? '',
    };
    count(cur ? 'personnel record filled' : 'personnel record');
    if (apply) {
      await db.employeeRecord.upsert({ where: { userId }, create: { userId, ...fields }, update: fields });
      const u = users.find((x) => x.id === userId);
      if (u && ((!u.phone && text(e.phone)) || (!u.email && text(e.email)))) await db.user.update({ where: { id: userId }, data: { phone: u.phone || text(e.phone) || null, email: u.email || text(e.email) || null } });
    }
  }

  for (const c of data.contracts ?? []) {
    const key = `htqt:labour:${c.id}`, p = person.get(c.employeeId), startsOn = day(c.startsOn);
    if (labour.has(key)) { count('labour contract already in'); continue; }
    if (!p || !startsOn) { count('labour contract skipped: person or start date'); continue; }
    count('labour contract');
    if (!apply) continue;
    const row = await db.labourContract.create({ data: {
      userId: p.userId, kind: contractKind(c.kind), number: text(c.number), signedOn: startsOn, startsOn, endsOn: day(c.endsOn), position: text(p.e.position),
      legalEntityCode: entity.get(c.entityId ?? '') ?? entity.get(p.e.entityId ?? '') ?? null,
      note: [text(c.note), c.closedAt && `Đã chấm dứt${c.closeReason ? `: ${c.closeReason}` : ''}`].filter(Boolean).join(' · '),
    } });
    await db.importRef.create({ data: { key, targetId: row.id } });
  }
  count('legal entity not matched', new Set((data.employees ?? []).map((e) => e.entityId).filter((id) => id && !entity.has(id))).size);
  return out;
}

async function main() {
  const from = process.argv.find((a) => a.startsWith('--from='))?.slice(7);
  if (!from) throw new Error('Usage: --from=<htqt-staff.json> [--apply]');
  const db = newPrisma();
  const apply = process.argv.includes('--apply');
  const run = (tx: PrismaClient) => load(tx, JSON.parse(readFileSync(from, 'utf8')) as HtqtStaff, apply);
  const result = apply ? await db.$transaction((tx) => run(tx as unknown as PrismaClient), { timeout: 600_000, maxWait: 30_000 }) : await run(db);
  console.log(JSON.stringify({ apply, ...result }, null, 1));
  await db.$disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main().catch((e) => { console.error(e); process.exit(1); });
