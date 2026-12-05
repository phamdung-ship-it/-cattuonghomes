import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { fold, searchText } from '@home/server-kit';
import { randomUUID, createHash } from 'node:crypto';
import { blockers, moneyOf, type ContractMoney } from '../contracts/money';
import { DOSSIER_OWNER, ensureTree, syncJobs } from '../dossier/dossier.controller';
import { INBOX, PRIVATE_CODES, ruleOf, TRASH } from '../dossier/tree';
import { openFile, saveFile } from '../files/storage';
import type { BondKind, IntakeItem, Prisma, StoredFile } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma.service';
import { nextRegisterCode } from '../register/register';
import { PapersService } from '../schedule/papers.service';
import { DOC_TYPES, FIELDS, isDocType, needsSignature, type DocTypeKey, type FieldKey } from './doc-types';
import { isStep } from './lifecycle';
import { partsOf } from './prepare';
import { DocumentReader, SURE, type Reading } from './reader';

/** A leaf folder the reader may file into, labelled by its path so the model and the person read the same thing. */
export interface Leaf { id: string; code: string | null; path: string; private: boolean; lotCode: string | null; rule: string | null }

/** What is filed: the reader's answer as the person left it (or as read, when filed on its own). */
export interface Choice {
  docType: DocTypeKey;
  folderId: string;
  lotCode: string | null;
  stepCode: string | null;
  title: string;
  number: string;
  issuedOn: string | null;
  issuer: string;
  fields: Partial<Record<FieldKey, string>>;
}

/** What filing a paper changed, kept on the item so «Huỷ nạp» can put each record back; `before: null` means filing created it. */
type Snapshot = Record<string, unknown>;
export type Undo =
  | { t: 'file'; name: string; ownerId: string }
  | { t: 'legal'; id: string; before: Snapshot | null }
  | { t: 'register'; id: string; before: Snapshot | null }
  | { t: 'lotPlan'; lot: string; before: Snapshot }
  | { t: 'contract'; id: string; before: Snapshot | null }
  | { t: 'paid' | 'appendix'; id: string; delta: string }
  | { t: 'bond'; id: string }
  | { t: 'letter' | 'drawing'; id: string }
  | { t: 'step'; lot: string; code: string; before: Snapshot | null };

/** The register's document type (MD-08) for a legal paper the reader recognised, from its title when the kind is broad. */
export function registerType(docType: string, title: string) {
  const t = fold(title);
  if (docType !== 'STATE_DOC' || t.startsWith('quyet dinh')) return 'LVB-QD';
  return t.startsWith('giay phep') ? 'LVB-GP' : t.startsWith('giay chung nhan') ? 'LVB-GCN' : t.startsWith('thong bao') ? 'LVB-TB' : t.startsWith('nghi quyet') ? 'LVB-NQ' : 'LVB-CV';
}

const snap = (row: object, keys: string[]): Snapshot => JSON.parse(JSON.stringify(Object.fromEntries(keys.map((k) => [k, (row as Record<string, unknown>)[k] ?? null]))));

/**
 * Households' payment papers, bank statements and ID cards never leave for the reading service (spec 18.7 and open
 * point 10): they are sorted from their name and folder alone and always wait for a person.
 */
const PERSONAL = /chung tu gpmb|phieu chi|uy nhiem chi tung ho|sao ke|so phu|cccd|can cuoc|chung minh nhan dan|danh sach ho/;
const STALE_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const EVERY_MS = 5000;

const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
/** About 2–6 USD a month at December 2026 prices with the prompt cache; the Khối changes it on «Cấu hình AI». */
export const DEFAULT_MONTHLY_TOKENS = 20_000_000;

/** Tokens the document reader used since the first of this month, VN time, from the call log. */
export async function readTokensThisMonth(db: Pick<PrismaService, 'aiCall'>): Promise<number> {
  const from = new Date(`${vnDay(new Date()).slice(0, 7)}-01T00:00:00+07:00`);
  const sum = await db.aiCall.aggregate({ where: { task: { in: ['READ', 'PROJECT'] }, createdAt: { gte: from } }, _sum: { inputTokens: true, outputTokens: true } });
  return (sum._sum.inputTokens ?? 0) + (sum._sum.outputTokens ?? 0);
}

/** How a letter the reader took from the project's records is marked in the office register. */
export const LETTER_FROM_RECORDS = 'Từ hồ sơ dự án (Hộp nạp)';
const digits = (v: string | undefined) => (v && /^\d+$/.test(v.replace(/[.,\s]/g, '')) ? v.replace(/[.,\s]/g, '') : null);
const isoDate = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const yes = (v: string | undefined) => !!v && /^(có|co|true|yes|1|x)$/i.test(v.trim());

/** Rule 9 of the customer's filing rules made automatic (spec 16.4): project_lot_step_type_number_date. */
/** Papers whose filing adds money or a row, so filing one twice would double it; the rest replace by number. */
const adds = (c: Choice) => c.docType === 'PAYMENT' || c.docType === 'BOND' || (c.docType === 'CONTRACT' && yes(c.fields.isAppendix));
const vnDate = (d: Date) => vnDay(d).split('-').reverse().join('/');

export function fileName(c: { prefix: string; lotCode: string | null; stepCode: string | null; folderCode: string | null; docType: DocTypeKey; number: string; issuedOn: string | null }, original: string) {
  const ext = original.includes('.') ? original.split('.').pop()!.toLowerCase() : '';
  const type = slug(DOC_TYPES[c.docType].label).split('-').slice(0, 3).join('-');
  const parts = [slug(c.prefix).toUpperCase(), c.lotCode ?? 'DA', c.stepCode ?? c.folderCode ?? '', type ? type[0]!.toUpperCase() + type.slice(1) : '', slug(c.number), c.issuedOn ?? ''].filter(Boolean);
  return `${parts.join('_')}${ext ? `.${ext}` : ''}`.slice(0, 250);
}

/** Puts a paper that has just landed in a project's inbox in line for reading. */
export async function enqueue(db: PrismaService | Prisma.TransactionClient, file: { documentId: string; ownerId: string }, hint = '') {
  const inbox = await db.dossierFolder.findFirst({ where: { id: file.ownerId, parentId: null, code: INBOX }, select: { projectCode: true } });
  if (!inbox) return;
  await db.intakeItem.upsert({
    where: { documentId: file.documentId },
    create: { projectCode: inbox.projectCode, documentId: file.documentId, hint },
    update: { status: 'QUEUED', attempts: 0, error: null },
  });
}

/** The Khối inbox (mock-up «Hộp nạp tài liệu»): a paper dropped with no project waits under this owner until one is found. */
export const KHOI = 'khoi';
export const KHOI_OWNER = 'intake';
const NO_PROJECT = 'Chưa nhận ra tài liệu thuộc dự án nào: chọn dự án cho tài liệu.';

type Named = { code: string; name: string; displayName: string | null; shortName: string | null };
const words = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();

/** The one project named in a folder path or file name: by full, common or short name, or the initials of its common name («Đại Hưng Phát» → DHP). */
export function projectFromName(text: string, projects: Named[]): string | null {
  const t = ` ${words(text)} `;
  const keys = (p: Named) => [p.name, p.displayName, p.shortName, p.displayName && p.displayName.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).map((w) => w[0]).join('')]
    .filter((k): k is string => !!k).map(words).filter((k) => k.length >= 3);
  const hits = projects.filter((p) => keys(p).some((k) => t.includes(` ${k} `)));
  return hits.length === 1 ? hits[0]!.code : null;
}

/** Moves a paper into its project's inbox, laying the records tree down if the project has none yet; it is read there. */
export async function assignProject(db: PrismaService, id: string, projectCode: string) {
  const item = await db.intakeItem.findUnique({ where: { id } });
  if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
  if (item.status === 'FILED') throw new ConflictException('Tài liệu này đã được lưu.');
  if (!(await db.project.findUnique({ where: { code: projectCode }, select: { code: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  await ensureTree(db, projectCode);
  const inbox = await db.dossierFolder.findFirstOrThrow({ where: { projectCode, parentId: null, code: INBOX } });
  await db.$transaction([
    db.storedFile.updateMany({ where: { documentId: item.documentId }, data: { ownerType: DOSSIER_OWNER, ownerId: inbox.id } }),
    db.intakeItem.update({ where: { id }, data: { projectCode, status: 'QUEUED', attempts: 0, error: null, reasons: [] } }),
  ]);
}

/** A paper dropped in the Khối inbox: placed at once when its name or folder says the project, or when there is only one. */
export async function holdInKhoi(db: PrismaService, file: { documentId: string; name: string }, hint: string, projects?: Named[]) {
  const item = await db.intakeItem.upsert({ where: { documentId: file.documentId }, create: { documentId: file.documentId, hint }, update: { status: 'QUEUED', attempts: 0, error: null } });
  const all = projects ?? (await db.project.findMany({ where: { active: true }, select: { code: true, name: true, displayName: true, shortName: true } }));
  const code = projectFromName(`${hint}/${file.name}`, all) ?? (all.length === 1 ? all[0]!.code : null);
  if (code) await assignProject(db, item.id, code);
  return code;
}

@Injectable()
export class IntakeService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Intake');
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
    @Inject(PapersService) private readonly papers: PapersService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    // Tests call processNext() themselves; without a key nothing could be read anyway.
    if (process.env.NODE_ENV === 'test' || !this.reader.configured()) return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let i = 0; i < 5 && (await this.processNext()); i++);
    } catch (e) {
      this.log.error(e);
    } finally {
      this.busy = false;
    }
  }

  /** Reads the oldest waiting paper; false when there is none or the month's AI budget is spent. Safe with several API processes. */
  async processNext(): Promise<boolean> {
    if (await this.budgetSpent()) return false;
    await this.prisma.intakeItem.updateMany({ where: { status: 'READING', updatedAt: { lt: new Date(Date.now() - STALE_MS) } }, data: { status: 'QUEUED' } });
    const [row] = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "intake_item" SET "status" = 'READING', "attempts" = "attempts" + 1, "updated_at" = now()
      WHERE "id" = (SELECT "id" FROM "intake_item" WHERE "status" = 'QUEUED' ORDER BY "created_at" LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING "id"`;
    if (!row) return false;
    const item = await this.prisma.intakeItem.findUniqueOrThrow({ where: { id: row.id } });
    try {
      await this.process(item);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.log.warn(`intake ${item.id}: ${message}`);
      await this.prisma.intakeItem.update({ where: { id: item.id }, data: item.attempts >= MAX_ATTEMPTS ? { status: 'FAILED', error: message } : { status: 'QUEUED', error: message } });
    }
    return true;
  }

  private async process(item: IntakeItem) {
    const file = await this.prisma.storedFile.findFirst({ where: { documentId: item.documentId, latest: true, deletedAt: null } });
    if (!file) return void (await this.prisma.intakeItem.delete({ where: { id: item.id } }));
    if (!item.projectCode) return this.findProject(item, file);
    const projectCode = item.projectCode;
    const twin = await this.twin(projectCode, file);
    if (twin) return void (await this.prisma.intakeItem.update({ where: { id: item.id }, data: { status: 'DUPLICATE', reasons: [`Trùng tệp «${twin.name}» đã có ở ${twin.path}.`] } }));
    if (!this.reader.configured()) throw new Error('Chưa cấu hình dịch vụ đọc tài liệu.');

    const [project, lots, leaves] = await Promise.all([
      this.prisma.project.findUniqueOrThrow({ where: { code: projectCode } }),
      this.prisma.lot.findMany({ where: { projectCode }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true, scope: true } }),
      this.leaves(projectCode),
    ]);
    const personal = PERSONAL.test(fold(`${item.hint}/${file.name}`));
    const { parts, note } = personal
      ? { parts: [], note: 'Giấy tờ có dữ liệu cá nhân: chỉ gửi tên tệp và thư mục, không gửi nội dung.' }
      : await partsOf(file.name, await bytes(file.storageKey));
    const answer = await this.reader.read({ fileName: file.name, hint: item.hint, note, parts, project: project.displayName ?? project.name, lots, folders: leaves.map((l) => (l.rule ? `${l.path} — ${l.rule}` : l.path)) });
    // The folder is kept by id: the list the index points into grows as lots and contracts get their folders.
    const r: Reading = { ...answer.reading, folderId: leaves[answer.reading.folderIndex]?.id };
    const base = { result: r as unknown as Prisma.InputJsonValue, models: answer.models, usage: answer.usage, docType: isDocType(r.docType) ? r.docType : null, confidence: r.typeConfidence, error: null };

    if (!isDocType(r.docType) || r.typeConfidence < 0.6) {
      // The Khối's rule: a paper that belongs to no folder goes to the trash, where a person can still restore it.
      const trash = await this.prisma.dossierFolder.findFirst({ where: { projectCode, parentId: null, code: TRASH } });
      await this.prisma.$transaction([
        ...(trash ? [this.prisma.storedFile.updateMany({ where: { documentId: item.documentId }, data: { ownerId: trash.id } })] : []),
        this.prisma.intakeItem.update({ where: { id: item.id }, data: { ...base, status: 'UNCLASSIFIED', reasons: ['Không thuộc thư mục nào của hồ sơ dự án: đã chuyển vào Rác.'] } }),
      ]);
      return;
    }
    const type = DOC_TYPES[r.docType];
    const choice = this.choiceOf(r, leaves, lots.map((l) => l.code));
    const reasons: string[] = [];
    if (r.typeConfidence < SURE) reasons.push('Loại tài liệu chưa chắc chắn.');
    if (!choice.folderId) reasons.push('Chưa chọn được thư mục lưu.');
    else if (r.folderConfidence < SURE) reasons.push('Thư mục lưu chưa chắc chắn.');
    const doubtful = r.fields.filter((f) => f.confidence < SURE && type.fields.includes(f.key)).map((f) => FIELDS[f.key]);
    if (doubtful.length) reasons.push(`Cần kiểm tra: ${doubtful.join(', ')}.`);
    if (choice.issuedOn && choice.issuedOn > vnDay(new Date())) reasons.push('Ngày văn bản sau hôm nay.');
    reasons.push(...(await this.clashes(projectCode, choice)));
    if (personal) reasons.push('Giấy tờ có dữ liệu cá nhân: đọc theo tên tệp, người được phân quyền xác nhận.');

    if (needsSignature(r.docType) && !r.signed) {
      reasons.push('Chưa thấy chữ ký, dấu: giữ là bản nháp, chưa đóng bước.');
      await this.place(item.documentId, choice.folderId);
      return void (await this.prisma.intakeItem.update({ where: { id: item.id }, data: { ...base, status: 'DRAFT', reasons } }));
    }
    if (!type.mustConfirm && !reasons.length) {
      // The reading is stored first: apply() measures corrections against it.
      await this.prisma.intakeItem.update({ where: { id: item.id }, data: base });
      await this.apply(item.id, choice, null);
      return;
    }
    await this.place(item.documentId, choice.folderId);
    await this.prisma.intakeItem.update({ where: { id: item.id }, data: { ...base, status: 'WAITING', reasons } });
    await this.notifications.notifyOnce(await this.notifications.holdersWith(type.confirm), { title: `Có tài liệu chờ xác nhận ở Hộp nạp dự án ${projectCode}`, body: `${type.label}${reasons[0] ? ` · ${reasons[0]}` : ''}`, link: `/hop-nap?project=${projectCode}&show=waiting` });
  }

  /**
   * The month's reading budget (tokens in and out, every model) is spent: papers stay queued and are read once the
   * Khối raises the cap or the month turns; the AI admins are told once.
   */
  async budgetSpent(): Promise<boolean> {
    const cap = (await this.prisma.aiSetting.findUnique({ where: { id: 1 }, select: { monthlyTokens: true } }))?.monthlyTokens ?? DEFAULT_MONTHLY_TOKENS;
    const used = await readTokensThisMonth(this.prisma);
    if (used < cap) return false;
    await this.notifications.notifyOnce(await this.notifications.holdersWith('system.ai'), {
      title: 'Đã dùng hết hạn mức AI đọc tài liệu của tháng',
      body: `Đã dùng ${used.toLocaleString('vi-VN')} / ${cap.toLocaleString('vi-VN')} token. Tài liệu mới vẫn được giữ trong Hộp nạp và sẽ được đọc khi nâng hạn mức hoặc sang tháng.`,
      link: '/cau-hinh-ai',
    });
    return true;
  }

  /**
   * A paper still waiting for its owner is kept where the reader would file it, so the tree shows the project's records;
   * only its data waits to be confirmed. Confirming files it again (renamed); a person can move it from there.
   */
  async place(documentId: string, folderId: string) {
    if (folderId) await this.prisma.storedFile.updateMany({ where: { documentId, ownerType: DOSSIER_OWNER }, data: { ownerId: folderId } });
  }

  /** The reader's answer made concrete: a folder that exists, a lot that exists, a step this kind of paper closes. */
  choiceOf(r: Reading, leaves: Leaf[], lots: string[]): Choice {
    const docType = r.docType as DocTypeKey;
    const leaf = r.folderId !== undefined ? leaves.find((l) => l.id === r.folderId) : leaves[r.folderIndex];
    const lotCode = lots.includes(r.lotCode) ? r.lotCode : leaf?.lotCode && lots.includes(leaf.lotCode) ? leaf.lotCode : null;
    const steps = DOC_TYPES[docType].steps;
    const stepCode = lotCode ? (steps.includes(r.stepCode) ? r.stepCode : steps.length === 1 ? steps[0]! : null) : null;
    const fields: Choice['fields'] = {};
    for (const f of r.fields) if (DOC_TYPES[docType].fields.includes(f.key) && f.value) fields[f.key] = f.value;
    return { docType, folderId: leaf?.id ?? '', lotCode, stepCode, title: r.title, number: r.number, issuedOn: isoDate(r.issuedOn), issuer: r.issuer, fields };
  }

  /**
   * The same paper filed before under its number, whatever the file: a rescan has other bytes, so the twin check by
   * hash misses it, and a payment or bond filed twice would count its money twice.
   */
  private async filedAlready(project: string, c: Choice) {
    if (!c.number) return null;
    const hit = await this.prisma.intakeItem.findFirst({ where: { projectCode: project, status: 'FILED', docType: c.docType, result: { path: ['filed', 'number'], equals: c.number } }, select: { confirmedAt: true, updatedAt: true } });
    return hit ? { on: vnDate(hit.confirmedAt ?? hit.updatedAt) } : null;
  }

  /** Spec 16.2 «đối chiếu»: what the paper says against what the project already holds. */
  async clashes(project: string, c: Choice): Promise<string[]> {
    const out: string[] = [];
    const number = c.docType === 'CONTRACT' && !yes(c.fields.isAppendix) ? c.number : c.fields.contractNumber;
    if (['CONTRACT', 'BOND', 'PAYMENT', 'CLOSE_OUT', 'BOQ'].includes(c.docType) && number) {
      const contract = await this.prisma.contract.findFirst({ where: { projectCode: project, number } });
      const value = digits(c.fields.value);
      if (c.docType === 'CONTRACT' && !yes(c.fields.isAppendix) && contract && value && contract.value.toFixed(0) !== value) out.push(`Giá trị khác sổ hợp đồng: sổ ghi ${Number(contract.value).toLocaleString('vi-VN')} đồng.`);
      if (c.docType !== 'CONTRACT' && !contract) out.push(`Chưa có hợp đồng số ${number} trong sổ.`);
      if (c.docType === 'CONTRACT' && yes(c.fields.isAppendix) && !contract) out.push(`Chưa có hợp đồng gốc số ${number} trong sổ.`);
    }
    const same = await this.filedAlready(project, c);
    if (same) out.push(`Đã nạp ${DOC_TYPES[c.docType].label.toLowerCase()} số ${c.number} ngày ${same.on}${adds(c) ? ': nạp lần nữa sẽ ghi số tiền hai lần.' : ': bản này sẽ thay bản cũ.'}`);
    if (c.docType === 'SELECTION_PLAN' && c.lotCode) {
      const lot = await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: c.lotCode } } });
      if (lot?.planDecisionRef && lot.planDecisionRef !== c.number) out.push(`Gói ${c.lotCode} đã có quyết định ${lot.planDecisionRef}: quyết định mới sẽ thay.`);
    }
    return out;
  }

  /** A Khối inbox paper whose name and folder named no project: the light model looks at it; unsure, a person picks. */
  private async findProject(item: IntakeItem, file: StoredFile) {
    if (!this.reader.configured()) throw new Error('Chưa cấu hình dịch vụ đọc tài liệu.');
    const projects = await this.prisma.project.findMany({ where: { active: true }, select: { code: true, name: true, displayName: true, location: true } });
    const unsure = (extra: Prisma.IntakeItemUpdateInput = {}) => this.prisma.intakeItem.update({ where: { id: item.id }, data: { ...extra, status: 'UNCLASSIFIED', reasons: [NO_PROJECT], error: null } });
    if (PERSONAL.test(fold(`${item.hint}/${file.name}`))) return void (await unsure());
    const { parts, note } = await partsOf(file.name, await bytes(file.storageKey));
    const a = await this.reader.project({ fileName: file.name, hint: item.hint, note, parts, projects: projects.map((p) => ({ code: p.code, name: p.displayName ?? p.name, location: p.location ?? '' })) });
    if (a.confidence < SURE || !projects.some((p) => p.code === a.code)) return void (await unsure({ models: a.models, usage: a.usage }));
    await assignProject(this.prisma, item.id, a.code);
  }

  /** A person picks the project of a paper the Khối inbox could not place. */
  assign(id: string, projectCode: string) {
    return assignProject(this.prisma, id, projectCode);
  }

  /**
   * Files the paper and loads what it says (spec 16.2, last two steps): moves every version to its folder under
   * the naming rule, writes the master record, closes the lot step. One transaction, so a refused record files nothing.
   */
  async apply(id: string, c: Choice, by: string | null) {
    const item = await this.prisma.intakeItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
    if (item.status === 'FILED') throw new ConflictException('Tài liệu này đã được lưu.');
    const projectCode = item.projectCode;
    if (!projectCode) throw new BadRequestException('Chọn dự án cho tài liệu trước khi lưu.');
    const leaf = (await this.leaves(projectCode)).find((l) => l.id === c.folderId);
    if (!leaf) throw new BadRequestException('Chọn một thư mục cấp cuối của dự án để lưu tệp.');
    if (c.stepCode && (!c.lotCode || !isStep(c.stepCode))) throw new BadRequestException('Bước vòng đời chỉ ghi khi tài liệu thuộc một gói.');
    const project = await this.prisma.project.findUniqueOrThrow({ where: { code: projectCode } });
    const file = await this.prisma.storedFile.findFirst({ where: { documentId: item.documentId, latest: true, deletedAt: null } });
    if (!file) throw new NotFoundException('Tệp đã bị xoá.');
    const original = (item.result as { originalName?: string }).originalName ?? file.name;
    if (adds(c) && (await this.filedAlready(projectCode, c))) throw new ConflictException(`Đã nạp ${DOC_TYPES[c.docType].label.toLowerCase()} số ${c.number}; nạp lần nữa sẽ ghi số tiền hai lần.`);
    const filedTwin = await this.twin(projectCode, file, true);
    if (filedTwin) throw new ConflictException(`Tệp này đã được lưu thành «${filedTwin.name}» ở ${filedTwin.path}; không nạp lần nữa.`);

    const undo: Undo[] = [{ t: 'file', name: file.name, ownerId: file.ownerId }];
    await this.prisma.$transaction(async (tx) => {
      const sourceId = item.documentId;
      await this.write(tx, projectCode, c, sourceId, by, undo);
      await tx.storedFile.updateMany({ where: { documentId: item.documentId }, data: { ownerId: leaf.id } });
      await tx.storedFile.update({ where: { id: file.id }, data: { name: fileName({ prefix: project.shortName ?? project.code, lotCode: c.lotCode, stepCode: c.stepCode, folderCode: leaf.code, docType: c.docType, number: c.number, issuedOn: c.issuedOn }, original) } });
      if (c.lotCode && c.stepCode) {
        const was = await tx.lotStep.findUnique({ where: { projectCode_lotCode_code: { projectCode, lotCode: c.lotCode, code: c.stepCode } } });
        undo.push({ t: 'step', lot: c.lotCode, code: c.stepCode, before: was && snap(was, ['documentId', 'closedOn', 'closedById']) });
        await tx.lotStep.upsert({
          where: { projectCode_lotCode_code: { projectCode, lotCode: c.lotCode, code: c.stepCode } },
          create: { projectCode, lotCode: c.lotCode, code: c.stepCode, documentId: item.documentId, closedOn: new Date(c.issuedOn ?? vnDay(new Date())), closedById: by },
          update: { documentId: item.documentId, closedOn: new Date(c.issuedOn ?? vnDay(new Date())), closedById: by },
        });
      }
      await tx.intakeItem.update({
        where: { id },
        data: {
          status: 'FILED', docType: c.docType, confirmedById: by, confirmedAt: by ? new Date() : null, reasons: [],
          result: { ...(item.result as object), originalName: original, filed: c, undo } as unknown as Prisma.InputJsonValue,
          corrections: corrections(item.result as unknown as Reading, c) as unknown as Prisma.InputJsonValue,
        },
      });
    }, { timeout: 30_000 });
    await this.papers.sync(projectCode, by);
  }

  /**
   * «Huỷ nạp»: puts back every record the paper changed, in reverse order, and returns it to the inbox
   * to be corrected and confirmed again or deleted. Money is taken back by the amount the paper added,
   * so a later payment on the same contract stays counted.
   */
  async unfile(id: string, by: string) {
    const item = await this.prisma.intakeItem.findUnique({ where: { id } });
    if (!item || item.status !== 'FILED' || !item.projectCode) throw new ConflictException('Chỉ huỷ nạp được tài liệu đã lưu.');
    const result = item.result as { undo?: Undo[]; filed?: Choice; originalName?: string };
    if (!result.undo) throw new ConflictException('Tài liệu này được nạp trước khi có chức năng huỷ nạp; sửa trực tiếp ở sổ tương ứng.');
    const projectCode = item.projectCode;
    await this.prisma.$transaction(async (tx) => {
      for (const u of [...result.undo!].reverse()) {
        switch (u.t) {
          case 'paid': case 'appendix': {
            const cur = await tx.contract.findUnique({ where: { id: u.id } });
            if (!cur) break;
            const now = BigInt((u.t === 'paid' ? cur.paid : cur.appendixValue ?? 0).toFixed(0));
            if (now < BigInt(u.delta)) throw new ConflictException(`Hợp đồng ${cur.number ?? ''} đã bị sửa số tiền sau khi nạp; sửa ở Sổ hợp đồng.`);
            await this.saveContract(tx, cur, { [u.t === 'paid' ? 'paid' : 'appendixValue']: (now - BigInt(u.delta)).toString() });
            break;
          }
          case 'bond':
            await tx.contractBond.deleteMany({ where: { id: u.id } });
            break;
          case 'letter':
            await tx.letter.deleteMany({ where: { id: u.id, status: { in: ['NEW', 'CLOSED'] }, assigneeId: null } });
            break;
          case 'drawing':
            await tx.drawing.deleteMany({ where: { id: u.id, status: 'DRAFT' } });
            break;
          case 'contract': {
            if (u.before) {
              await tx.contract.updateMany({ where: { id: u.id }, data: u.before });
              break;
            }
            const cur = await tx.contract.findUnique({ where: { id: u.id }, include: { _count: { select: { bonds: true, items: true, payments: true } } } });
            if (!cur) break;
            const used = cur._count.bonds + cur._count.items + cur._count.payments;
            if (used || cur.paid.gt(0) || cur.appendixValue?.gt(0)) throw new ConflictException(`Hợp đồng ${cur.number ?? ''} đã có bảo lãnh, khối lượng hoặc thanh toán; huỷ những thứ đó trước.`);
            await tx.contract.delete({ where: { id: u.id } });
            break;
          }
          // Papers filed before 28/11/2026 went to the old legal list; their undo stays as it was.
          case 'legal':
            if (u.before) await tx.legalDocument.updateMany({ where: { id: u.id }, data: u.before });
            else await tx.legalDocument.deleteMany({ where: { id: u.id } });
            break;
          case 'register': {
            const cur = await tx.projectDocument.findUnique({ where: { id: u.id }, select: { approval: true, number: true } });
            if (!cur) break;
            if (u.before) { await tx.projectDocument.update({ where: { id: u.id }, data: u.before as Prisma.ProjectDocumentUpdateInput }); break; }
            if (cur.approval !== 'DRAFT') throw new ConflictException(`Văn bản ${cur.number} đã gửi duyệt trong Sổ văn bản; huỷ ở Sổ văn bản trước.`);
            await tx.projectDocument.delete({ where: { id: u.id } });
            break;
          }
          case 'lotPlan':
            await tx.lot.update({ where: { projectCode_code: { projectCode, code: u.lot } }, data: u.before });
            break;
          case 'step': {
            const key = { projectCode_lotCode_code: { projectCode, lotCode: u.lot, code: u.code } };
            if (u.before) await tx.lotStep.update({ where: key, data: u.before });
            else await tx.lotStep.deleteMany({ where: { projectCode, lotCode: u.lot, code: u.code } });
            break;
          }
          case 'file':
            await tx.storedFile.updateMany({ where: { documentId: item.documentId }, data: { ownerId: u.ownerId } });
            await tx.storedFile.updateMany({ where: { documentId: item.documentId, latest: true }, data: { name: u.name } });
            break;
        }
      }
      const { filed: _filed, undo: _undo, ...rest } = result;
      await tx.intakeItem.update({
        where: { id },
        data: { status: 'WAITING', confirmedById: null, confirmedAt: null, reasons: ['Đã huỷ nạp: sửa rồi xác nhận lại, hoặc xoá.'], result: rest as Prisma.InputJsonValue },
      });
    }, { timeout: 30_000 });
    await this.papers.sync(projectCode, by);
  }

  /** A paper dropped by mistake leaves the inbox; the bytes stay for the audit trail, as when a file is deleted elsewhere. */
  async discard(id: string, by: string) {
    const item = await this.prisma.intakeItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy tài liệu trong hàng chờ.');
    if (item.status === 'FILED') throw new ConflictException('Tài liệu đã lưu: huỷ nạp trước rồi mới xoá.');
    if (item.status === 'READING') throw new ConflictException('Tài liệu đang được đọc; chờ đọc xong rồi xoá.');
    await this.prisma.$transaction([
      this.prisma.storedFile.updateMany({ where: { documentId: item.documentId, deletedAt: null }, data: { deletedAt: new Date(), deletedById: by } }),
      this.prisma.intakeItem.delete({ where: { id } }),
    ]);
  }

  /** The master records each kind of paper feeds (spec 16.3, «bảng đích»). */
  private async write(tx: Prisma.TransactionClient, project: string, c: Choice, documentId: string, by: string | null, undo: Undo[]) {
    const f = c.fields;
    switch (c.docType) {
      case 'STATE_DOC': case 'PLANNING': case 'ESTIMATE': case 'SELECTION_PLAN': case 'AWARD': {
        // SCR-CM-11: a legal paper becomes an entry of the document register (/van-ban), a draft that Pháp lý sends for approval.
        const has = c.number ? await tx.projectDocument.findFirst({ where: { projectCode: project, current: true, number: c.number } }) : null;
        const summary = c.title || DOC_TYPES[c.docType].label;
        const file = await tx.storedFile.findFirst({ where: { documentId, latest: true }, select: { name: true } });
        const data = { issuedOn: c.issuedOn ? new Date(c.issuedOn) : null, issuer: c.issuer || f.authority || '', summary, copyKind: 'BAN_CHUP', source: 'Hộp nạp tài liệu', sourceFile: file?.name ?? '' };
        if (has) {
          undo.push({ t: 'register', id: has.id, before: snap(has, Object.keys(data)) });
          await tx.projectDocument.update({ where: { id: has.id }, data: { ...data, search: searchText(has.code, has.number, summary, data.issuer) } });
        } else {
          const id = randomUUID();
          const code = await nextRegisterCode(tx, project);
          await tx.projectDocument.create({ data: { ...data, id, rootId: id, projectCode: project, code, number: c.number, docType: registerType(c.docType, summary), reliability: 'OCR_CHUA_DUYET', createdById: by, search: searchText(code, c.number, summary, data.issuer) } });
          undo.push({ t: 'register', id, before: null });
        }
        if (c.docType === 'SELECTION_PLAN' && c.lotCode) {
          if (!c.number || !c.issuedOn) throw new BadRequestException('Quyết định phê duyệt kế hoạch lựa chọn nhà thầu cần số và ngày.');
          const lot = await tx.lot.findUniqueOrThrow({ where: { projectCode_code: { projectCode: project, code: c.lotCode } } });
          undo.push({ t: 'lotPlan', lot: c.lotCode, before: snap(lot, ['planDecisionRef', 'planDecidedOn']) });
          await tx.lot.update({ where: { projectCode_code: { projectCode: project, code: c.lotCode } }, data: { planDecisionRef: c.number, planDecidedOn: new Date(c.issuedOn) } });
        }
        return;
      }
      case 'CONTRACT': {
        const value = digits(f.value);
        if (yes(f.isAppendix)) {
          const base = await this.contract(tx, project, f.contractNumber);
          if (value) {
            await this.saveContract(tx, base, { appendixValue: (BigInt(base.appendixValue?.toFixed(0) ?? '0') + BigInt(value)).toString() });
            undo.push({ t: 'appendix', id: base.id, delta: value });
          }
          return;
        }
        if (!c.number) throw new BadRequestException('Hợp đồng cần số hợp đồng.');
        const has = await tx.contract.findFirst({ where: { projectCode: project, number: c.number } });
        const terms = {
          name: c.title || 'Hợp đồng', contractor: f.contractor || c.issuer || 'Chưa rõ đơn vị',
          ...(value && { value }), signedOn: c.issuedOn ? new Date(c.issuedOn) : null,
          startsOn: isoDate(f.startsOn) ? new Date(f.startsOn!) : undefined, endsOn: isoDate(f.endsOn) ? new Date(f.endsOn!) : undefined,
          ...(f.paymentTerms && { paymentTerms: f.paymentTerms.slice(0, 1000) }), ...(f.latePenalty && { latePenalty: f.latePenalty.slice(0, 1000) }),
          ...(f.advanceRate && Number.isFinite(Number(f.advanceRate)) && { advanceRate: Number(f.advanceRate) }),
          ...(f.retentionRate && Number.isFinite(Number(f.retentionRate)) && { retentionRate: Number(f.retentionRate) }),
          sourceDocumentId: documentId,
        };
        if (has) {
          undo.push({ t: 'contract', id: has.id, before: snap(has, Object.keys(terms)) });
          return void (await this.saveContract(tx, has, terms));
        }
        if (!value) throw new BadRequestException('Hợp đồng cần giá trị.');
        const kind = c.lotCode ? 'CONSTRUCTION' : 'CONSULTING';
        const status = c.issuedOn ? 'ACTIVE' : 'DRAFT';
        if (kind === 'CONSTRUCTION' && status === 'ACTIVE') {
          const lot = await tx.lot.findUnique({ where: { projectCode_code: { projectCode: project, code: c.lotCode! } } });
          if (lot && !lot.planDecisionRef) throw new ConflictException(`Gói ${c.lotCode} còn dự kiến: cần quyết định phê duyệt kế hoạch lựa chọn nhà thầu trước khi ký hợp đồng.`);
          const other = await tx.contract.findFirst({ where: { projectCode: project, lotCode: c.lotCode, kind: 'CONSTRUCTION', status: { not: 'CLOSED' } } });
          if (other) throw new ConflictException(`Gói ${c.lotCode} đã có hợp đồng thi công ${other.number ?? ''}.`);
        }
        const made = await tx.contract.create({ data: { ...terms, value: value, projectCode: project, number: c.number, lotCode: c.lotCode, kind, status, createdById: by, search: searchText(c.number, terms.name, terms.contractor) } });
        undo.push({ t: 'contract', id: made.id, before: null });
        return;
      }
      case 'BOND': {
        const base = await this.contract(tx, project, f.contractNumber);
        if (!isoDate(f.expiresOn)) throw new BadRequestException('Thư bảo lãnh, đơn bảo hiểm cần ngày hết hạn.');
        const bond = await tx.contractBond.create({ data: { contractId: base.id, kind: bondKind(f.bondKind ?? c.title), number: c.number, issuer: f.contractor || c.issuer, amount: digits(f.amount), expiresOn: new Date(f.expiresOn!) } });
        undo.push({ t: 'bond', id: bond.id });
        return;
      }
      case 'PAYMENT': {
        const amount = digits(f.amount);
        if (!amount || !isoDate(f.paidOn)) return;
        const base = await this.contract(tx, project, f.contractNumber);
        await this.saveContract(tx, base, { paid: (BigInt(base.paid.toFixed(0)) + BigInt(amount)).toString() });
        undo.push({ t: 'paid', id: base.id, delta: amount });
        return;
      }
      case 'CLOSE_OUT': case 'SETTLEMENT': {
        const settled = digits(f.settledValue);
        // Only the approving decision ends the contract; the settlement file before it may still change.
        const closes = c.docType === 'SETTLEMENT';
        if (!settled && !closes) return;
        const base = await this.contract(tx, project, f.contractNumber);
        undo.push({ t: 'contract', id: base.id, before: snap(base, ['settledValue', 'status']) });
        await this.saveContract(tx, base, { ...(settled && { settledValue: settled }), ...(closes && { status: 'CLOSED' as const }) });
        return;
      }
      case 'LETTER': {
        // Into the office register as a record of the project's correspondence, without a running number: the
        // number belongs to letters the office registers itself. One still awaiting an answer goes to the office queue.
        if (!isoDate(c.issuedOn)) return;
        const ours = (v: string | undefined) => /dai hung phat|cat tuong|chu dau tu/.test(fold(v ?? ''));
        const direction = ours(f.sender || c.issuer) && !ours(f.recipient) ? 'OUT' : 'IN';
        const counterpart = (direction === 'IN' ? f.sender || c.issuer : f.recipient) || 'Chưa rõ';
        if (await tx.letter.findFirst({ where: { projectCode: project, direction, number: c.number, issuedOn: new Date(c.issuedOn!) } })) return;
        const due = isoDate(f.replyBy);
        const waiting = direction === 'IN' && !!due && due >= vnDay(new Date());
        const owner = by ?? (await tx.storedFile.findFirstOrThrow({ where: { documentId, latest: true }, select: { uploadedById: true } })).uploadedById;
        const subject = c.title || 'Công văn';
        const made = await tx.letter.create({
          data: {
            projectCode: project, direction, number: c.number, issuedOn: new Date(c.issuedOn!), counterpart, subject, lotCode: c.lotCode,
            replyDue: due ? new Date(due) : null, status: waiting ? 'NEW' : 'CLOSED', receivedOn: direction === 'IN' ? new Date(c.issuedOn!) : null,
            note: LETTER_FROM_RECORDS, reading: { documentId }, createdById: owner, search: searchText(c.number, subject, counterpart),
          },
        });
        undo.push({ t: 'letter', id: made.id });
        return;
      }
      case 'DRAWING': {
        // A sheet read from the records is listed as a draft: only Thiết kế releases a drawing for the site to build from.
        if (!c.number) return;
        const revision = f.revision || '0';
        if (await tx.drawing.findFirst({ where: { OR: [{ sourceId: documentId }, { projectCode: project, code: c.number, revision }] } })) return;
        const made = await tx.drawing.create({
          data: { projectCode: project, lotCode: c.lotCode, code: c.number, name: c.title || 'Bản vẽ', discipline: f.discipline || '', revision, issuedOn: c.issuedOn ? new Date(c.issuedOn) : null, origin: 'FILE', preparedBy: c.issuer ?? '', sourceId: documentId },
        });
        undo.push({ t: 'drawing', id: made.id });
        return;
      }
      default:
    }
  }

  private async contract(tx: Prisma.TransactionClient, project: string, number: string | undefined) {
    const found = number ? await tx.contract.findFirst({ where: { projectCode: project, number } }) : null;
    if (!found) throw new BadRequestException(number ? `Chưa có hợp đồng số ${number} trong sổ hợp đồng.` : 'Ghi số hợp đồng liên quan.');
    return found;
  }

  /** Every change a paper makes to a contract passes the same money rules as the form (TT-11). */
  private async saveContract(tx: Prisma.TransactionClient, cur: Prisma.ContractGetPayload<object>, data: Prisma.ContractUpdateInput & { value?: string; appendixValue?: string; settledValue?: string; paid?: string }) {
    const next = { ...cur, ...data } as typeof cur & typeof data;
    const money: ContractMoney = {
      ...moneyOf(cur),
      ...(data.value && { value: BigInt(data.value) }), ...(data.appendixValue && { appendixValue: BigInt(data.appendixValue) }),
      ...(data.settledValue && { settledValue: BigInt(data.settledValue) }), ...(data.paid && { paid: BigInt(data.paid) }),
      status: next.status,
    };
    const blocked = blockers(money);
    if (blocked.length) throw new BadRequestException(`Hợp đồng ${cur.number ?? ''}: ${blocked.join(' ')}`);
    await tx.contract.update({ where: { id: cur.id }, data });
  }

  /** The project's last-level folders, each with its full path («04.1 NOXH-01 / Chi phí xây dựng / G01 - … / 05 Hợp đồng và phụ lục»). */
  /** `asOf`: the folders that existed then, as the reader was shown them (readings before 01/12/2026 kept only the index). */
  async leaves(project: string, asOf?: Date): Promise<Leaf[]> {
    if (!asOf) await syncJobs(this.prisma, project);
    const all = await this.prisma.dossierFolder.findMany({ where: { projectCode: project, ...(asOf && { createdAt: { lte: asOf } }) }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true, parentId: true, code: true, name: true, adds: true } });
    const byId = new Map(all.map((f) => [f.id, f]));
    const parents = new Set(all.map((f) => f.parentId));
    const label = (f: (typeof all)[number]) => (f.code ? `${f.code} ${f.name}` : f.name);
    const out: Leaf[] = [];
    const walk = (f: (typeof all)[number]): (typeof all)[number][] => (f.parentId ? [...walk(byId.get(f.parentId)!), f] : [f]);
    const ordered: (typeof all)[number][] = [];
    const visit = (parent: string | null) => { for (const f of all.filter((x) => x.parentId === parent)) { ordered.push(f); visit(f.id); } };
    visit(null);
    for (const f of ordered) {
      if (parents.has(f.id) || f.adds || (!f.parentId && (f.code === INBOX || f.code === TRASH))) continue;
      const chain = walk(f);
      const lot = chain.find((x) => !x.code && x.parentId && byId.get(x.parentId)?.adds === 'lot');
      out.push({ id: f.id, code: f.code, path: chain.map(label).join(' / '), private: chain.some((x) => x.code && PRIVATE_CODES.includes(x.code)), lotCode: lot ? (/^[A-Z0-9]+/.exec(lot.name)?.[0] ?? null) : null, rule: ruleOf(f, !!lot && f.parentId === lot.id) ?? null });
    }
    return out;
  }

  /**
   * Spec 16.2: a paper already in this project is not loaded twice. Only this project's folders count: the same
   * bytes elsewhere (another project, a deleted folder) once hid a twin here because only the first match was checked.
   * `filed` leaves the inbox out, for the last check before filing.
   */
  private async twin(project: string, file: StoredFile, filed = false) {
    const folders = await this.prisma.dossierFolder.findMany({ where: { projectCode: project, ...(filed && { NOT: { parentId: null, code: INBOX } }) }, select: { id: true, code: true, name: true } });
    // The earlier copy is the original; two copies dropped together must not refuse each other.
    const twin = await this.prisma.storedFile.findFirst({
      where: { sha256: file.sha256, ownerType: DOSSIER_OWNER, ownerId: { in: folders.map((f) => f.id) }, latest: true, deletedAt: null, documentId: { not: file.documentId }, ...(!filed && { createdAt: { lt: file.createdAt } }) },
      orderBy: { createdAt: 'asc' },
    });
    if (!twin) return null;
    const folder = folders.find((f) => f.id === twin.ownerId)!;
    return { name: twin.name, path: `${folder.code ?? ''} ${folder.name}`.trim() };
  }

  /** TL-01 / TL-09: a dropped archive becomes one inbox paper per file, its folder path kept as the hint. */
  /** `project` KHOI: the Khối inbox, where each paper finds its project from its folder, its name or its content. */
  /**
   * `folderOf` places a file straight in a folder of the tree (an old dossier sorted by the Khối's own index), and
   * `read: false` leaves the reader out: the rest stay in the inbox for a person, at no AI cost.
   */
  async addToInbox(project: string, entries: AsyncIterable<{ path: string; data: Buffer }>, userId: string, opts: { folderOf?: (path: string) => string | undefined; read?: boolean } = {}) {
    const khoi = project === KHOI;
    const inbox = khoi ? null : await this.prisma.dossierFolder.findFirst({ where: { projectCode: project, parentId: null, code: INBOX } });
    if (!khoi && !inbox) throw new NotFoundException('Dự án chưa có Hộp nạp: mở Hồ sơ dự án một lần để dựng cây thư mục.');
    const projects = khoi ? await this.prisma.project.findMany({ where: { active: true }, select: { code: true, name: true, displayName: true, shortName: true } }) : undefined;
    let added = 0;
    const skipped: string[] = [];
    for await (const e of entries) {
      const name = e.path.split('/').pop()!.slice(0, 250);
      if (!ACCEPTED.test(name)) { skipped.push(e.path); continue; }
      const id = randomUUID(), storageKey = randomUUID();
      await saveFile(storageKey, e.data);
      const file = await this.prisma.storedFile.create({
        data: { id, storageKey, name, ownerType: khoi ? KHOI_OWNER : DOSSIER_OWNER, ownerId: khoi ? KHOI : opts.folderOf?.(e.path) ?? inbox!.id, documentId: id, version: 1, mime: mimeOf(name), size: e.data.length, sha256: createHash('sha256').update(e.data).digest('hex'), uploadedById: userId },
      });
      const hint = e.path.split('/').slice(0, -1).join('/');
      if (khoi) await holdInKhoi(this.prisma, file, hint, projects);
      else if (opts.read !== false) await enqueue(this.prisma, file, hint);
      added++;
    }
    return { added, skipped };
  }
}

/** Archives inside archives and executables are left out; the rest are the formats the records take. */
const ACCEPTED = /\.(pdf|png|jpe?g|webp|heic|gif|docx?|xlsx?|pptx?|csv|txt|dwg|dxf|xml)$/i;
const MIMES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', doc: 'application/msword', xls: 'application/vnd.ms-excel', csv: 'text/csv', txt: 'text/plain', xml: 'application/xml' };
export const mimeOf = (name: string) => MIMES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

function bondKind(text: string): BondKind {
  const t = fold(text);
  if (t.includes('tam ung')) return 'ADVANCE';
  if (t.includes('bao hanh')) return 'WARRANTY';
  if (t.includes('bao hiem')) return 'INSURANCE';
  return 'PERFORMANCE';
}

async function bytes(key: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of await openFile(key)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** TL-08: what the person changed against the reader, kept to measure the reader by kind of paper. */
function corrections(r: Reading | undefined, c: Choice) {
  if (!r?.docType) return { manual: true };
  const out: Record<string, { read: string; kept: string }> = {};
  const cmp = (key: string, read: string | null | undefined, kept: string | null | undefined) => { if ((read ?? '') !== (kept ?? '')) out[key] = { read: read ?? '', kept: kept ?? '' }; };
  cmp('docType', r.docType, c.docType);
  cmp('number', r.number, c.number);
  cmp('issuedOn', r.issuedOn, c.issuedOn);
  cmp('lotCode', r.lotCode, c.lotCode);
  cmp('stepCode', r.stepCode, c.stepCode);
  for (const f of r.fields ?? []) cmp(`fields.${f.key}`, f.value, c.fields[f.key]);
  return out;
}
