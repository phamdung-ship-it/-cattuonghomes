/**
 * Fills the law library (Tra cứu pháp luật) from the Khối's Pháp chế app (`pc_legal.law_document`, `law_provision`,
 * `law_document_relation`): the documents, their articles in order, and which one amends or replaces which.
 * Public law only — nothing personal. Matched by document number, so a second run updates instead of adding.
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-laws.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-laws.ts --out=x.json    bundle only
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-laws.ts --from=x.json [--apply]
 *
 * KHACH_REF_URL points at a DB holding their `pc_legal` schema (the local copy of their production DB).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { refUrl } from './load-khach-legal';

const DOC_TYPE: Record<string, string> = {
  LUAT: 'LAW', NGHI_DINH: 'DECREE', THONG_TU: 'CIRCULAR', QUYET_DINH: 'DECISION', NGHI_QUYET: 'RESOLUTION',
  CONG_VAN: 'OFFICIAL_LETTER', VAN_BAN_HOP_NHAT: 'CONSOLIDATED', BO_LUAT: 'CODE', HIEN_PHAP: 'CONSTITUTION', PHAP_LENH: 'ORDINANCE',
  THONG_TU_LIEN_TICH: 'JOINT_CIRCULAR', TIEU_CHUAN: 'STANDARD',
};
const RELIABILITY: Record<string, string> = { VB_GOC: 'ORIGINAL', DA_DOI_CHIEU: 'CHECKED', NGUON_THU_CAP: 'SECONDARY', OCR: 'MACHINE', SUY_LUAN: 'AI' };
const RELATION: Record<string, string> = {
  SUA_DOI: 'AMENDS', THAY_THE: 'REPLACES', THAY_THE_MOT_PHAN: 'PARTLY_REPLACES', BAI_BO: 'REPEALS', BAI_BO_MOT_PHAN: 'PARTLY_REPEALS',
  HUONG_DAN: 'GUIDES', HOP_NHAT: 'CONSOLIDATES', DINH_CHINH: 'CORRECTS', NGUNG_HIEU_LUC: 'SUSPENDS',
};

export interface LawBundle {
  docs: { root: string; number: string; title: string; docType: string; issuer: string; issuedOn: string | null; validFrom: string | null; validTo: string | null; sourceUrl: string; note: string; signer: string; checkedSource: string; checkedOn: string | null; scope: string; reliability: string; verifiedAt: string | null }[];
  provisions: { root: string; ord: number; label: string; heading: string; content: string }[];
  relations: { from: string; to: string; kind: string; appliesFrom: string | null; note: string }[];
}

const day = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : null);

export async function readLaws(url: string): Promise<LawBundle> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const live = 'deleted_at is null and is_current';
    const docs = (await c.query(`select d.*, coalesce(a.name, d.issuer_text, '') issuer from pc_legal.law_document d
      left join pc_ref.agency a on a.id = d.issuer_agency_id or (d.issuer_agency_id is null and a.code = d.issuer_text) where d.deleted_at is null and d.is_current`)).rows;
    const provisions = (await c.query(`select document_root_id, ord, label, heading, content from pc_legal.law_provision where ${live} order by document_root_id, ord`)).rows;
    const relations = (await c.query(`select acting_document_root_id, target_document_root_id, relation_type, applies_from, scope_text from pc_legal.law_document_relation where ${live}`)).rows;
    return {
      docs: docs.map((d) => ({
        root: d.root_id, number: d.number_text, title: d.title, docType: DOC_TYPE[d.doc_type] ?? 'OTHER', issuer: d.issuer ?? '',
        issuedOn: day(d.issued_on), validFrom: day(d.valid_from), validTo: day(d.valid_to), sourceUrl: d.official_url ?? '',
        note: [d.scope_note, d.transitional_note].filter(Boolean).join('\n'), signer: d.signer_text ?? '', checkedSource: d.official_checked_source ?? '',
        checkedOn: day(d.official_checked_on), scope: d.scope_note ?? '', reliability: RELIABILITY[d.reliability_code] ?? 'DIRECT', verifiedAt: d.verified_at ? new Date(d.verified_at).toISOString() : null,
      })),
      provisions: provisions.map((p) => ({ root: p.document_root_id, ord: p.ord, label: p.label, heading: p.heading ?? '', content: p.content ?? '' })),
      relations: relations.map((r) => ({ from: r.acting_document_root_id, to: r.target_document_root_id, kind: RELATION[r.relation_type] ?? 'AMENDS', appliesFrom: day(r.applies_from), note: r.scope_text ?? '' })),
    };
  } finally {
    await c.end();
  }
}

const date = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T00:00:00Z`) : null);

export async function applyLaws(prisma: PrismaClient, b: LawBundle, write: boolean) {
  const known = new Set((await prisma.lawDocument.findMany({ where: { number: { in: b.docs.map((d) => d.number) } }, select: { number: true } })).map((d) => d.number));
  const summary = { docs: b.docs.length, existing: known.size, provisions: b.provisions.length, relations: b.relations.length };
  if (!write) return summary;
  const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' }, select: { id: true } });
  const idOf = new Map<string, string>();
  for (const d of b.docs) {
    const data = {
      title: d.title, docType: d.docType, issuer: d.issuer, issuedOn: date(d.issuedOn), validFrom: date(d.validFrom), validTo: date(d.validTo), sourceUrl: d.sourceUrl,
      note: d.note, signer: d.signer, checkedSource: d.checkedSource, checkedOn: date(d.checkedOn), scope: d.scope, reliability: d.reliability,
      verifiedAt: d.verifiedAt ? new Date(d.verifiedAt) : null,
    };
    const row = await prisma.lawDocument.upsert({ where: { number: d.number }, create: { number: d.number, createdById: admin.id, ...data }, update: data, select: { id: true } });
    idOf.set(d.root, row.id);
  }
  const ids = [...idOf.values()];
  await prisma.$transaction([
    prisma.lawProvision.deleteMany({ where: { documentId: { in: ids } } }),
    prisma.lawProvision.createMany({ data: b.provisions.filter((p) => idOf.has(p.root)).map((p) => ({ documentId: idOf.get(p.root)!, ord: p.ord, label: p.label, heading: p.heading, content: p.content })) }),
    prisma.lawRelation.deleteMany({ where: { fromId: { in: ids }, toId: { in: ids } } }),
    prisma.lawRelation.createMany({ data: b.relations.filter((r) => idOf.has(r.from) && idOf.has(r.to)).map((r) => ({ fromId: idOf.get(r.from)!, toId: idOf.get(r.to)!, kind: r.kind, appliesFrom: date(r.appliesFrom), note: r.note })) }),
  ], { timeout: 120_000 });
  return summary;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from'); const out = arg('out');
  const b: LawBundle = from ? JSON.parse(readFileSync(from, 'utf8')) : await readLaws(refUrl());
  console.log(`Đọc được ${b.docs.length} văn bản, ${b.provisions.length} điều khoản, ${b.relations.length} quan hệ`);
  if (out) { writeFileSync(out, JSON.stringify(b)); console.log(`Đã ghi gói ${out}`); return; }
  const prisma = newPrisma();
  try {
    const r = await applyLaws(prisma, b, write);
    console.log(`${write ? 'Đã nạp' : 'Sẽ nạp (thêm --apply để ghi)'}: ${r.docs} văn bản (${r.existing} đã có, cập nhật), ${r.provisions} điều khoản, ${r.relations} quan hệ`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
