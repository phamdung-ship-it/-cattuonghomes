/**
 * Loads the contracts of the Khối's own project app (a restore of its production database, `khach_qlda_ref`):
 * cost codes MD-09, partners (organisations only), the investor contracts of Đại Hưng Phát with their appendices,
 * settlements, advances and invoices, and the group contract register of Cát Tường Smart and Thống Nhất Smart with
 * its bills of quantities, ledgers, acceptances and appendices.
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-contracts.ts [--apply] [--out=bundle.json] [--from=bundle.json] [--as=<username>]
 *
 * It reads the reference database unless --from gives a bundle written earlier with --out, because production cannot
 * reach the reference database. It is a dry run unless --apply is given. Every row is keyed on the customer's id, so a
 * second run updates instead of adding.
 *
 * Nothing personal is copied: partners that are people or households are left out, as are representatives, phones,
 * e-mails and contact people; a party named by free text is kept only when the text names an organisation.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { searchText } from '@home/server-kit';
import { normNumber } from '../src/contracts/money';
import { seedVouchers } from '../src/contracts/vouchers';
import { newPrisma } from '../src/db';
import type { Applicability, CheckStep, MissingAction, VoucherLevel, ContractKind, ContractStatus, GroupContractStatus, GroupEntryKind, GroupTier, InvoiceKind, PrismaClient } from '../src/generated/prisma/client';

export { normNumber };

export const PROJECTS: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };

const ORGANISATION = /(công ty|cty|tnhh|cổ phần|\bcp\b|liên danh|viện|trung tâm|chi nhánh|doanh nghiệp|hợp tác xã|\bhtx\b|jsc|ltd|ubnd|điện lực|tập đoàn|xí nghiệp|ngân hàng|ban quản lý)/i;
const PERSONAL = /(\b\d{9,12}\b|@|\+84|\b0\d{9}\b|cccd|cmnd)/i;

/** A party named only by free text: kept when it names an organisation, else blank, since it may be a person. */
export const partyText = (s: string | null | undefined): string => (s && ORGANISATION.test(s) && !PERSONAL.test(s) ? s.trim() : '');
/** Free notes are kept unless they look like they carry an ID, phone or e-mail. */
export const safeNote = (s: string | null | undefined): string => (s && !PERSONAL.test(s) ? s.trim() : '');

export const TIER: Record<string, GroupTier> = { A_B: 'A_B', B_B1: 'B_B1', B1_B2: 'B1_B2', KHAC: 'OTHER' };
export const GROUP_STATUS: Record<string, GroupContractStatus> = {
  DU_THAO: 'DRAFT', CHO_KY: 'AWAITING_SIGNATURE', HIEU_LUC: 'EFFECTIVE', DANG_THUC_HIEN: 'IN_PROGRESS', TAM_DUNG: 'SUSPENDED',
  HOAN_THANH: 'COMPLETED', QUYET_TOAN: 'SETTLED', THANH_LY: 'LIQUIDATED', CHAM_DUT: 'TERMINATED', HET_HAN: 'EXPIRED',
};
export const ENTRY_KIND: Record<string, GroupEntryKind> = {
  SO_DU_DAU_KY: 'OPENING', PHU_LUC: 'APPENDIX', TAM_UNG: 'ADVANCE', NGHIEM_THU: 'ACCEPTANCE', THANH_TOAN: 'PAYMENT',
  THU_HOI_TAM_UNG: 'ADVANCE_RECOVERY', GIU_LAI: 'RETENTION', HOAN_TRA_GIU_LAI: 'RETENTION_RELEASE', QUYET_TOAN: 'SETTLEMENT',
};
const CONTRACT_STATUS: Record<string, ContractStatus> = {
  'TTHD-DUTHAO': 'DRAFT', 'TTHD-DAKY': 'ACTIVE', 'TTHD-DTH': 'ACTIVE', 'TTHD-DAQT': 'ACTIVE', 'TTHD-TAMDUNG': 'SUSPENDED', 'TTHD-CHAMDUT': 'SUSPENDED', 'TTHD-DATL': 'CLOSED',
};
const CONTRACT_KIND: Record<string, ContractKind> = { 'LHD-TV': 'CONSULTING', 'LHD-TC': 'CONSTRUCTION' };
const INVOICE_KIND: Record<string, InvoiceKind> = { TAM_UNG: 'ADVANCE', NGHIEM_THU: 'ACCEPTANCE', QUYET_TOAN: 'SETTLEMENT', DIEU_CHINH: 'ADJUSTMENT' };
const PARTNER_ROLE: Record<string, string> = {
  THI_CONG: 'Thi công', VAT_TU: 'Vật tư', THIET_BI: 'Thiết bị', TU_VAN_TK: 'Tư vấn thiết kế', THAM_TRA: 'Thẩm tra', TVGS: 'Tư vấn giám sát',
  KHAO_SAT: 'Khảo sát', DICH_VU: 'Dịch vụ', VAN_CHUYEN: 'Vận chuyển', NGAN_HANG: 'Ngân hàng', BAO_HIEM: 'Bảo hiểm',
};
const FLAG: [string, string][] = [['is_sunk_cost', 'SUNK_COST'], ['is_related_party', 'RELATED_PARTY'], ['needs_confirmation', 'NEEDS_CONFIRMATION'], ['party_a_corrected', 'PARTY_A_FIXED']];

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const day = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : str(v));
const whole = (v: unknown) => (v === null || v === undefined ? null : String(Math.round(Number(v))));

export interface Bundle {
  readAt: string;
  costCodes: { code: string; name: string; shortName: string; level: number; parentCode: string | null; inTmdt: boolean; sortOrder: number }[];
  partners: { taxCode: string; name: string; shortName: string; role: string; address: string; bank: string; accountNo: string; profile: string }[];
  contracts: {
    key: string; project: string; number: string | null; name: string; package?: string | null; kind: ContractKind; status: ContractStatus; contractor: string; partyA: string; costCode: string | null;
    value: string; valueBeforeTax: string | null; vatRate: string | null; taxAmount: string | null; advanceRate: string | null; advanceMax: string | null; retentionRate: string | null;
    paymentTermDays: number | null; signedOn: string | null; endsOn: string | null; flags: string[]; note: string;
  }[];
  appendices: { key: string; contract: string; number: string; value: string; content: string; signedOn: string | null; signed: boolean }[];
  settlements: { contract: string; value: string }[];
  advances: { key: string; contract: string; number: number; requestedOn: string; docsCompleteOn: string | null; amount: string; note: string }[];
  invoices: { key: string; contract: string; symbol: string; number: string; issuedOn: string; kind: InvoiceKind; sellerTaxCode: string; sellerName: string; beforeTax: string; vatRate: string | null; tax: string; total: string; advance: string | null; checked: boolean }[];
  groups: {
    key: string; project: string; number: string; name: string; tier: GroupTier; parent: string | null; partyA: string; partyB: string; partnerTaxCode: string | null;
    value: string | null; signedOn: string | null; status: GroupContractStatus; needsConfirmation: boolean;
    items: { lineNo: number; category: string | null; name: string; unit: string; quantity: string; unitPrice: string; amount: string }[];
    entries: { key: string; kind: GroupEntryKind; refCode: string | null; on: string | null; description: string; debit: string; credit: string; info: string | null }[];
    acceptances: { key: string; number: number; kind: string; name: string; plannedOn: string | null; actualOn: string | null; minutesNo: string | null; value: string | null; cumulativePct: string | null; result: string | null; note: string }[];
    appendices: { key: string; number: string; kind: string | null }[];
  }[];
  checks?: {
    key: string; code: string; contract: string; step: CheckStep; objectKind: string; advance: string | null; setCode: string; historical: boolean;
    lines: { key: string; voucher: string; level: VoucherLevel; onMissing: MissingAction; condition: string; order: number; documentRef: string | null; documentOn: string | null; applicability: Applicability | null }[];
  }[];
  tmdt?: { key: string; project: string; code: string; name: string; kind: 'PRELIMINARY' | 'FIRST_APPROVAL' | 'ADJUSTMENT' | 'REVIEW_UPDATE'; previous: string | null; referenceOn: string | null; priceBasis: string; preparationBasis: string; reviewRef: string; splitByPart: boolean; note: string; approved: boolean;
    lines: { costCode: string; item: string; part: 'NOXH' | 'KDTM' | 'COMMON' | null; beforeTax: string | null; tax: string | null; afterTax: string; description: string }[] }[];
  packages?: { key: string; project: string; code: string; name: string; costCode: string | null; part: 'NOXH' | 'KDTM' | 'COMMON'; packageType: string; selectionMethod: string | null; selectionText: string; price: string | null; status: 'PLANNED' | 'SELECTING' | 'AWARDED' | 'SIGNED' | 'CANCELLED' | 'MERGED'; funding: string; note: string }[];
  plans?: { key: string; project: string; code: string; name: string; approved: boolean }[];
  compensation?: {
    plans: { key: string; project: string; code: string; batch: string; decisionRef: string; decidedOn: string | null; authority: string; areaM2: string | null; households: number | null; organizations: number | null; parcels: number | null; resettlement: boolean; paymentTime: string; note: string;
      lines: { costCode: string; description: string; amount: string; basis: string }[]; rates: { code: string; unitPrice: string; unit: string; appliesTo: string; basis: string }[]; lands: { landCode: string; landName: string; landGroup: string; areaM2: string }[] }[];
    payments: { key: string; project: string; plan: string | null; number: number; kind: 'WITHIN_PLAN' | 'OVER_PLAN' | 'BEFORE_PLAN'; requestedOn: string | null; paidOn: string | null; households: number | null; parcels: number | null; scopeParcels: number | null; scopePlanAmount: string | null; source: 'CONFIRMED' | 'INFERRED'; note: string;
      lines: { costCode: string; unallocated: boolean; amount: string; description: string }[] }[];
  };
  skipped: { what: string; key: string; why: string }[];
}

const CHECK_STEP: Record<string, CheckStep> = {
  'BUOC-TRUOCKY': 'BEFORE_SIGNING', 'BUOC-TAMUNG': 'ADVANCE', 'BUOC-THANHTOAN': 'PAYMENT', 'BUOC-NGHIEMTHU': 'ACCEPTANCE', 'BUOC-QUYETTOAN': 'SETTLEMENT', 'BUOC-THANHLY': 'LIQUIDATION',
};

const live = (t: string) => `${t}.deleted_at IS NULL AND ${t}.is_effective`;

export async function readReference(url: string): Promise<Bundle> {
  const u = new URL(url);
  u.searchParams.delete('schema');
  const db = new pg.Client({ connectionString: u.toString() });
  await db.connect();
  const q = async (sql: string) => (await db.query<Row>(sql)).rows;
  const skipped: Bundle['skipped'] = [];
  try {
    const projects = new Map((await q('SELECT id, code FROM core.project')).map((r) => [String(r.id), PROJECTS[String(r.code)]]));

    const costCodes = (await q(`SELECT c.code, c.name, coalesce(c.short_name, '') AS short_name, c.cost_level, p.code AS parent, c.in_tmdt, c.display_order
      FROM md.cost_code c LEFT JOIN md.cost_code p ON p.id = c.parent_id WHERE ${live('c')} ORDER BY c.cost_level, c.display_order`))
      .map((r) => ({ code: String(r.code), name: String(r.name), shortName: String(r.short_name), level: Number(r.cost_level), parentCode: str(r.parent), inTmdt: !!r.in_tmdt, sortOrder: Number(r.display_order ?? 0) }));

    const partnerRows = await q(`SELECT p.id, p.name, coalesce(p.short_name, '') AS short_name, p.tax_code, p.subject_type, p.partner_groups, coalesce(p.address, '') AS address,
        coalesce(p.main_business, '') AS main_business, b.bank_name, b.account_no
      FROM core.partner p LEFT JOIN LATERAL (SELECT bank_name, account_no FROM core.partner_bank_account x WHERE x.partner_id = p.id AND x.deleted_at IS NULL ORDER BY seq_no LIMIT 1) b ON true
      WHERE ${live('p')}`);
    const partnerName = new Map<string, { name: string; organisation: boolean }>();
    const partners: Bundle['partners'] = [];
    for (const r of partnerRows) {
      const organisation = r.subject_type === 'TO_CHUC';
      partnerName.set(String(r.id), { name: String(r.name), organisation });
      if (!organisation) { skipped.push({ what: 'partner', key: String(r.id), why: r.subject_type ? 'cá nhân hoặc hộ kinh doanh' : 'không rõ là tổ chức' }); continue; }
      if (!r.tax_code) { skipped.push({ what: 'partner', key: String(r.id), why: 'không có mã số thuế' }); continue; }
      const groups = (r.partner_groups as string[] | null) ?? [];
      partners.push({
        taxCode: String(r.tax_code).trim(), name: String(r.name).trim(), shortName: String(r.short_name).trim(), role: groups.map((g) => PARTNER_ROLE[g] ?? g).join(', ') || 'Đối tác',
        address: String(r.address).trim(), bank: str(r.bank_name)?.trim() ?? '', accountNo: str(r.account_no)?.trim() ?? '', profile: String(r.main_business).trim(),
      });
    }
    const entityName = new Map((await q('SELECT id, name FROM core.legal_entity')).map((r) => [String(r.id), String(r.name)]));
    const nameOf = (entity: unknown, partner: unknown, text: unknown) => {
      if (entity && entityName.has(String(entity))) return entityName.get(String(entity))!;
      const p = partner ? partnerName.get(String(partner)) : undefined;
      // A partner the register did not type keeps its name only when the name is an organisation's.
      if (p) return p.organisation ? p.name : partyText(p.name);
      return partyText(str(text));
    };

    const contracts: Bundle['contracts'] = [];
    for (const r of await q(`SELECT c.*, cc.code AS cost_code, ct.code AS type_code, cs.code AS status_code
        FROM cost.contract c LEFT JOIN md.cost_code cc ON cc.id = c.cost_code_id LEFT JOIN md.contract_type ct ON ct.id = c.contract_type_id
        LEFT JOIN md.contract_status cs ON cs.id = c.contract_status_id WHERE ${live('c')}`)) {
      const project = projects.get(String(r.project_id));
      if (!project) { skipped.push({ what: 'contract', key: String(r.id), why: 'dự án chưa có trong ERP' }); continue; }
      const history = (r.history_flags as string[] | null)?.length ? ['HISTORY'] : [];
      contracts.push({
        key: String(r.root_id ?? r.id), project, number: str(r.contract_number), name: String(r.name), package: r.package_id ? String(r.package_id) : null, kind: CONTRACT_KIND[String(r.type_code)] ?? 'OTHER',
        status: CONTRACT_STATUS[String(r.status_code)] ?? 'ACTIVE', contractor: nameOf(null, r.contractor_id, null) || 'Chưa nạp tên nhà thầu',
        partyA: nameOf(r.party_a_id, null, r.party_a_original_text), costCode: str(r.cost_code), value: whole(r.value_after_tax) ?? '0',
        valueBeforeTax: whole(r.value_before_tax), vatRate: str(r.vat_rate), taxAmount: whole(r.tax_amount), advanceRate: str(r.advance_rate), advanceMax: whole(r.advance_max_amount),
        retentionRate: str(r.retention_rate), paymentTermDays: r.payment_term_days === null ? null : Number(r.payment_term_days), signedOn: day(r.signed_on), endsOn: day(r.completion_due_on),
        flags: [...FLAG.filter(([col]) => r[col]).map(([, f]) => f), ...history], note: safeNote(str(r.note)),
      });
    }
    const contractKey = new Map((await q(`SELECT id, coalesce(root_id, id) AS root FROM cost.contract`)).map((r) => [String(r.id), String(r.root)]));
    const known = new Set(contracts.map((c) => c.key));
    const ofContract = (id: unknown, what: string, key: string) => {
      const k = contractKey.get(String(id));
      if (!k || !known.has(k)) { skipped.push({ what, key, why: 'hợp đồng không được nạp' }); return null; }
      return k;
    };

    const appendices: Bundle['appendices'] = [];
    for (const r of await q(`SELECT a.* FROM cost.contract_appendix a WHERE ${live('a')}`)) {
      const contract = ofContract(r.contract_id, 'appendix', String(r.id));
      if (!contract) continue;
      // An «information» appendix names the people it replaces; only that it changed information is kept.
      const content = r.appendix_kind === 'THAY_DOI_THONG_TIN' ? 'Điều chỉnh thông tin hợp đồng' : safeNote(str(r.content));
      appendices.push({ key: String(r.root_id ?? r.id), contract, number: String(r.appendix_number), value: whole(r.delta_after_tax) ?? '0', content, signedOn: day(r.signed_on), signed: r.approval_status === 'DA_DUYET' });
    }
    const settlements = (await q(`SELECT s.* FROM cost.contract_settlement s WHERE ${live('s')} AND s.approval_status = 'DA_DUYET'`))
      .flatMap((r) => { const contract = ofContract(r.contract_id, 'settlement', String(r.id)); return contract && r.value_after_tax !== null ? [{ contract, value: whole(r.value_after_tax)! }] : []; });
    const advances: Bundle['advances'] = [];
    for (const r of await q(`SELECT a.* FROM cost.advance a WHERE ${live('a')}`)) {
      const contract = ofContract(r.contract_id, 'advance', String(r.id));
      if (!contract || !r.requested_on) { if (contract) skipped.push({ what: 'advance', key: String(r.id), why: 'không có ngày đề nghị' }); continue; }
      advances.push({ key: String(r.root_id ?? r.id), contract, number: Number(r.advance_no), requestedOn: day(r.requested_on)!, docsCompleteOn: day(r.complete_docs_on), amount: whole(r.amount)!, note: safeNote(str(r.note)) });
    }
    const advanceKey = new Map((await q('SELECT id, coalesce(root_id, id) AS root FROM cost.advance')).map((r) => [String(r.id), String(r.root)]));
    const invoices: Bundle['invoices'] = [];
    for (const r of await q(`SELECT i.* FROM cost.invoice i WHERE ${live('i')}`)) {
      const contract = ofContract(r.contract_id, 'invoice', String(r.id));
      if (!contract || !r.invoice_date || !r.invoice_number) { if (contract) skipped.push({ what: 'invoice', key: String(r.id), why: 'thiếu số hoặc ngày hóa đơn' }); continue; }
      invoices.push({
        key: String(r.root_id ?? r.id), contract, symbol: str(r.invoice_symbol) ?? '', number: String(r.invoice_number), issuedOn: day(r.invoice_date)!, kind: INVOICE_KIND[String(r.invoice_kind)] ?? 'OTHER',
        sellerTaxCode: str(r.seller_tax_code) ?? '', sellerName: partyText(str(r.seller_name_text)), beforeTax: whole(r.amount_before_tax) ?? '0', vatRate: str(r.vat_rate), tax: whole(r.tax_amount) ?? '0',
        total: whole(r.total_amount) ?? '0', advance: r.advance_id ? advanceKey.get(String(r.advance_id)) ?? null : null, checked: r.approval_status === 'DA_DUYET',
      });
    }

    const checks: NonNullable<Bundle['checks']> = [];
    const checkLines = await q(`SELECT l.*, v.code AS voucher, coalesce(d.number_text, d2.number_text) AS doc_number, coalesce(d.issued_on, d2.issued_on) AS doc_on
      FROM contract.document_check_line l JOIN md.voucher_type v ON v.id = l.voucher_type_id
      LEFT JOIN doc.project_document d ON d.id = l.attached_document_id LEFT JOIN doc.document_link k ON k.id = l.attached_link_id LEFT JOIN doc.project_document d2 ON d2.id = k.document_id
      WHERE l.deleted_at IS NULL ORDER BY l.ord`);
    for (const r of await q(`SELECT d.*, s.is_historical FROM contract.document_check d LEFT JOIN contract.document_check_score s ON s.check_id = d.id WHERE d.deleted_at IS NULL`)) {
      const contract = ofContract(r.contract_id, 'document check', String(r.id));
      const step = CHECK_STEP[String(r.step_code)];
      if (!contract || !step) { if (contract) skipped.push({ what: 'document check', key: String(r.id), why: `bước ${String(r.step_code)} chưa có` }); continue; }
      const objectKind = r.object_table === 'cost.advance' ? 'advance' : 'contract';
      checks.push({
        key: String(r.id), code: String(r.code), contract, step, objectKind, advance: objectKind === 'advance' ? advanceKey.get(String(r.object_id)) ?? null : null, setCode: String(r.set_code),
        historical: r.is_historical !== false,
        lines: checkLines.filter((l) => l.check_id === r.id).map((l) => ({
          key: String(l.id), voucher: String(l.voucher), level: l.requirement_level === 'DK' ? 'CONDITIONAL' : 'REQUIRED', onMissing: l.on_missing === 'CHAN' ? 'BLOCK' : 'WARN',
          condition: safeNote(str(l.condition_text)), order: Number(l.ord ?? 0),
          // Only the number and date of the answering paper; its summary may name people.
          documentRef: str(l.doc_number), documentOn: day(l.doc_on),
          applicability: l.applicability_confirmed === 'AP_DUNG' ? 'APPLIES' : l.applicability_confirmed === 'KHONG_AP_DUNG' ? 'NOT_APPLICABLE' : null,
        })),
      });
    }

    const costOf = new Map((await q('SELECT id, code FROM md.cost_code')).map((r) => [String(r.id), String(r.code)]));
    const part = (code: unknown) => (code === 'PCP-NOXH' ? 'NOXH' : code === 'PCP-KDTM' ? 'KDTM' : code ? 'COMMON' : null) as 'NOXH' | 'KDTM' | 'COMMON' | null;
    const items = new Map((await q('SELECT id, code FROM md.code_item')).map((r) => [String(r.id), String(r.code)]));
    const tmdtKey = new Map((await q('SELECT id, coalesce(root_id, id) AS root FROM cost.tmdt_version')).map((r) => [String(r.id), String(r.root)]));
    const KIND: Record<string, 'PRELIMINARY' | 'FIRST_APPROVAL' | 'ADJUSTMENT' | 'REVIEW_UPDATE'> = { SO_BO: 'PRELIMINARY', PHE_DUYET_LAN_DAU: 'FIRST_APPROVAL', DIEU_CHINH: 'ADJUSTMENT', CAP_NHAT_THAM_TRA: 'REVIEW_UPDATE' };
    const tmdt: NonNullable<Bundle['tmdt']> = [];
    for (const r of await q(`SELECT v.*, d.number_text AS review_ref FROM cost.tmdt_version v LEFT JOIN doc.project_document d ON d.id = v.review_document_id WHERE ${live('v')}`)) {
      const project = projects.get(String(r.project_id));
      if (!project) continue;
      const lines = (await q(`SELECT l.* FROM cost.tmdt_line l WHERE l.deleted_at IS NULL AND l.tmdt_version_id = '${String(r.id)}' ORDER BY l.ord`)).map((l) => ({
        costCode: costOf.get(String(l.cost_code_id)) ?? 'CP6', item: '', part: part(items.get(String(l.part_item_id))), beforeTax: whole(l.amount_before_tax), tax: whole(l.tax_amount), afterTax: whole(l.amount_after_tax) ?? '0', description: safeNote(str(l.description)),
      }));
      tmdt.push({
        key: String(r.root_id ?? r.id), project, code: String(r.code), name: String(r.name), kind: KIND[String(r.tmdt_kind)] ?? 'ADJUSTMENT', previous: r.previous_version_id ? tmdtKey.get(String(r.previous_version_id)) ?? null : null,
        referenceOn: day(r.reference_date), priceBasis: str(r.price_basis) ?? '', preparationBasis: safeNote(str(r.preparation_basis)), reviewRef: str(r.review_ref) ?? '', splitByPart: !!r.split_by_part, note: safeNote(str(r.note)), approved: r.approval_status === 'DA_DUYET', lines,
      });
    }
    const typeOf = new Map((await q('SELECT id, code FROM md.package_type')).map((r) => [String(r.id), String(r.code)]));
    const methodOf = new Map((await q('SELECT id, code FROM md.selection_method')).map((r) => [String(r.id), String(r.code)]));
    const STATUS: Record<string, 'PLANNED' | 'SELECTING' | 'AWARDED' | 'SIGNED' | 'CANCELLED' | 'MERGED'> = { 'TTGT-DAKYHD': 'SIGNED', 'TTGT-HUY': 'CANCELLED', 'TTGT-DACOKQ': 'AWARDED', 'TTGT-DANGLC': 'SELECTING' };
    const packages: NonNullable<Bundle['packages']> = [];
    for (const r of await q(`SELECT p.* FROM cost.package p WHERE ${live('p')}`)) {
      const project = projects.get(String(r.project_id));
      if (!project) continue;
      packages.push({
        key: String(r.root_id ?? r.id), project, code: String(r.code), name: String(r.name), costCode: r.cost_code_id ? costOf.get(String(r.cost_code_id)) ?? null : null, part: part(items.get(String(r.part_item_id))) ?? 'COMMON',
        packageType: typeOf.get(String(r.package_type_id)) ?? 'LGT-XL', selectionMethod: r.selection_method_id ? methodOf.get(String(r.selection_method_id)) ?? null : null, selectionText: str(r.selection_text) ?? '',
        price: whole(r.package_price), status: STATUS[items.get(String(r.package_status_item_id)) ?? ''] ?? 'PLANNED', funding: str(r.funding_source) ?? '', note: safeNote(str(r.note)),
      });
    }
    const packageKey = new Map((await q('SELECT id, coalesce(root_id, id) AS root FROM cost.package')).map((r) => [String(r.id), String(r.root)]));
    for (const c of contracts) if (c.package) c.package = packageKey.get(c.package) ?? null;
    const plans = (await q(`SELECT p.* FROM proc.procurement_plan p WHERE p.deleted_at IS NULL`)).flatMap((r) => {
      const project = projects.get(String(r.project_id));
      return project ? [{ key: String(r.root_id ?? r.id), project, code: String(r.code), name: String(r.name), approved: r.approval_status === 'DA_DUYET' }] : [];
    });

    // BTHT at summary level only: counts of households and parcels, never the personal-data store or its reference codes.
    const planRows = await q(`SELECT p.*, d.number_text, d.issued_on, e.name AS authority FROM cost.compensation_plan p LEFT JOIN doc.project_document d ON d.id = p.approval_document_id
      LEFT JOIN core.legal_entity e ON e.id = p.implementing_entity_id WHERE ${live('p')}`);
    const sub = async (table: string, key: string, plan: string) => (await q(`SELECT * FROM cost.${table} WHERE deleted_at IS NULL AND ${key} = '${plan}' ORDER BY ${table === 'compensation_plan_line' ? 'id' : 'ord'}`));
    const compensation: NonNullable<Bundle['compensation']> = { plans: [], payments: [] };
    for (const r of planRows) {
      const project = projects.get(String(r.project_id));
      if (!project) { skipped.push({ what: 'compensation plan', key: String(r.id), why: 'dự án chưa có trong ERP' }); continue; }
      compensation.plans.push({
        key: String(r.root_id ?? r.id), project, code: String(r.code), batch: str(r.gpmb_batch) ?? '', decisionRef: str(r.number_text) ?? '', decidedOn: day(r.issued_on), authority: partyText(str(r.authority)) || (str(r.authority) ?? ''),
        areaM2: str(r.recovered_area_m2), households: r.household_count === null ? null : Number(r.household_count), organizations: r.organization_count === null ? null : Number(r.organization_count),
        parcels: r.parcel_count === null ? null : Number(r.parcel_count), resettlement: !!r.has_resettlement, paymentTime: str(r.payment_time_text) ?? '', note: safeNote(str(r.note)),
        lines: (await sub('compensation_plan_line', 'compensation_plan_id', String(r.id))).map((l) => ({ costCode: costOf.get(String(l.cost_code_id)) ?? 'CP1', description: String(l.description_text), amount: whole(l.approved_amount) ?? '0', basis: safeNote(str(l.calc_basis)) })),
        rates: (await sub('compensation_unit_rate', 'compensation_plan_id', String(r.id))).map((x) => ({ code: String(x.rate_code), unitPrice: String(x.unit_price), unit: str(x.unit_text) ?? '', appliesTo: safeNote(str(x.applies_to)), basis: safeNote(str(x.basis_text)) })),
        lands: (await sub('compensation_land_area', 'compensation_plan_id', String(r.id))).map((x) => ({ landCode: String(x.land_code_verbatim), landName: String(x.land_name_verbatim), landGroup: str(x.land_group) ?? '', areaM2: String(x.area_m2) })),
      });
    }
    const planKey = new Map((await q('SELECT id, coalesce(root_id, id) AS root FROM cost.compensation_plan')).map((r) => [String(r.id), String(r.root)]));
    for (const r of await q(`SELECT p.* FROM cost.compensation_payment p WHERE ${live('p')}`)) {
      const project = projects.get(String(r.project_id));
      if (!project) continue;
      const lines = (await q(`SELECT * FROM cost.compensation_payment_line WHERE deleted_at IS NULL AND compensation_payment_id = '${String(r.id)}'`))
        .map((l) => ({ costCode: costOf.get(String(l.cost_code_id)) ?? 'CP1', unallocated: !!l.is_unallocated, amount: whole(l.amount) ?? '0', description: safeNote(str(l.description)) }));
      compensation.payments.push({
        key: String(r.root_id ?? r.id), project, plan: r.compensation_plan_id ? planKey.get(String(r.compensation_plan_id)) ?? null : null, number: Number(r.payment_no),
        kind: r.payment_kind === 'TAM_UNG_TRUOC_PA' ? 'BEFORE_PLAN' : lines.some((l) => l.costCode === 'CP1.10' && l.amount !== '0') ? 'OVER_PLAN' : 'WITHIN_PLAN',
        requestedOn: day(r.requested_on), paidOn: day(r.paid_on), households: r.household_count === null ? null : Number(r.household_count), parcels: r.parcel_count === null ? null : Number(r.parcel_count),
        scopeParcels: r.parcel_scope_total === null ? null : Number(r.parcel_scope_total), scopePlanAmount: whole(r.scope_plan_amount), source: r.reliability_code === 'SUY_LUAN' ? 'INFERRED' : 'CONFIRMED', note: safeNote(str(r.note)), lines,
      });
    }

    const groups = new Map<string, Bundle['groups'][number]>();
    for (const r of await q(`SELECT g.* FROM cost.group_contract g WHERE ${live('g')}`)) {
      const project = projects.get(String(r.project_id));
      if (!project) { skipped.push({ what: 'group', key: String(r.id), why: 'dự án chưa có trong ERP' }); continue; }
      const partnerTax = r.party_b_partner_id ? partners.find((p) => p.name === partnerName.get(String(r.party_b_partner_id))?.name)?.taxCode ?? null : null;
      groups.set(String(r.id), {
        key: String(r.id), project, number: String(r.contract_number), name: String(r.name), tier: TIER[String(r.contract_tier)] ?? 'OTHER', parent: str(r.parent_contract_id),
        partyA: nameOf(r.party_a_entity_id, null, r.party_a_source_text), partyB: r.party_b_match_method === 'CA_NHAN_KHONG_NAP' ? '' : nameOf(r.party_b_entity_id, r.party_b_partner_id, r.party_b_source_text),
        partnerTaxCode: partnerTax, value: whole(r.value_signed), signedOn: day(r.signed_on), status: GROUP_STATUS[String(r.lifecycle_status)] ?? 'IN_PROGRESS', needsConfirmation: !!r.needs_confirmation,
        items: [], entries: [], acceptances: [], appendices: [],
      });
    }
    const childOf = (id: unknown, what: string, key: string) => {
      const g = groups.get(String(id));
      if (!g) skipped.push({ what, key, why: 'hợp đồng sổ Tập đoàn không được nạp' });
      return g;
    };
    for (const r of await q('SELECT * FROM cost.group_contract_item WHERE deleted_at IS NULL ORDER BY line_no')) {
      childOf(r.group_contract_id, 'group item', String(r.id))?.items.push({
        lineNo: Number(r.line_no), category: str(r.category), name: String(r.name), unit: str(r.unit) ?? '', quantity: String(r.quantity), unitPrice: String(r.unit_price), amount: whole(r.amount)!,
      });
    }
    for (const r of await q('SELECT * FROM cost.group_contract_finance WHERE deleted_at IS NULL')) {
      const kind = ENTRY_KIND[String(r.entry_kind)];
      if (!kind) { skipped.push({ what: 'group entry', key: String(r.id), why: `loại ${String(r.entry_kind)} chưa có` }); continue; }
      childOf(r.group_contract_id, 'group entry', String(r.id))?.entries.push({
        key: String(r.id), kind, refCode: str(r.ref_code), on: day(r.entry_on), description: String(r.description), debit: whole(r.debit) ?? '0', credit: whole(r.credit) ?? '0', info: whole(r.info_amount),
      });
    }
    for (const r of await q(`SELECT a.* FROM cost.group_contract_acceptance a WHERE ${live('a')}`)) {
      childOf(r.group_contract_id, 'group acceptance', String(r.id))?.acceptances.push({
        key: String(r.id), number: Number(r.installment_no), kind: String(r.milestone_kind), name: String(r.name), plannedOn: day(r.planned_on), actualOn: day(r.actual_on), minutesNo: str(r.minutes_no),
        value: whole(r.accepted_value), cumulativePct: str(r.cumulative_pct), result: str(r.result), note: safeNote(str(r.note)),
      });
    }
    for (const r of await q(`SELECT a.* FROM cost.group_contract_appendix a WHERE ${live('a')}`)) {
      childOf(r.group_contract_id, 'group appendix', String(r.id))?.appendices.push({ key: String(r.id), number: String(r.appendix_no), kind: str(r.appendix_kind) });
    }
    for (const g of groups.values()) if (g.parent && !groups.has(g.parent)) { skipped.push({ what: 'group parent', key: g.key, why: 'hợp đồng cha không được nạp' }); g.parent = null; }
    return { readAt: new Date().toISOString(), costCodes, partners, contracts, appendices, settlements, advances, invoices, checks, compensation, tmdt, packages, plans, groups: [...groups.values()], skipped };
  } finally {
    await db.end();
  }
}

interface Counts { [what: string]: { create: number; update: number } }

/** Writes the bundle into the ERP; without `write` it only counts what it would create and update. */
export async function applyBundle(prisma: PrismaClient, b: Bundle, write: boolean, userId: string | null) {
  const counts: Counts = {};
  const skipped = [...b.skipped];
  const tally = (what: string, exists: boolean) => { (counts[what] ??= { create: 0, update: 0 })[exists ? 'update' : 'create']++; };
  const projects = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));

  for (const c of b.costCodes) {
    tally('cost codes', !!(await prisma.costCode.findUnique({ where: { code: c.code } })));
    const data = { name: c.name, shortName: c.shortName, level: c.level, parentCode: c.parentCode, inTmdt: c.inTmdt, sortOrder: c.sortOrder, search: searchText(c.code, c.name) };
    if (write) await prisma.costCode.upsert({ where: { code: c.code }, create: { code: c.code, ...data }, update: data });
  }

  for (const p of b.partners) {
    const cur = await prisma.partner.findUnique({ where: { taxCode: p.taxCode } });
    tally('partners', !!cur);
    if (!write) continue;
    // An existing partner was entered by the Khối; only its blanks are filled.
    if (cur) await prisma.partner.update({ where: { taxCode: p.taxCode }, data: { ...(!cur.address && { address: p.address }), ...(!cur.bank && { bank: p.bank }), ...(!cur.accountNo && { accountNo: p.accountNo }), ...(!cur.shortName && { shortName: p.shortName }), ...(!cur.profile && { profile: p.profile }) } });
    else await prisma.partner.create({ data: { ...p, search: searchText(p.taxCode, p.name, p.shortName) } });
  }

  const contractIds = new Map<string, string>();
  const byProject = new Map<string, { id: string; number: string | null; value: string; sourceKey: string | null }[]>();
  for (const c of b.contracts) {
    if (!projects.has(c.project)) { skipped.push({ what: 'contract', key: c.key, why: `dự án ${c.project} chưa có` }); continue; }
    if (!byProject.has(c.project)) byProject.set(c.project, (await prisma.contract.findMany({ where: { projectCode: c.project }, select: { id: true, number: true, value: true, sourceKey: true } })).map((x) => ({ ...x, value: x.value.toFixed(0) })));
    const pool = byProject.get(c.project)!;
    // The same contract was often typed into both apps with a slightly different number; the value then decides, if only one matches.
    const free = pool.filter((x) => !x.sourceKey || x.sourceKey === c.key);
    const byValue = free.filter((x) => x.value === c.value);
    const cur = pool.find((x) => x.sourceKey === c.key) ?? free.find((x) => x.number && normNumber(x.number) === normNumber(c.number)) ?? (byValue.length === 1 ? byValue[0] : undefined);
    tally('investor contracts', !!cur);
    const fields = {
      sourceKey: c.key, costCode: c.costCode, partyA: c.partyA, valueBeforeTax: c.valueBeforeTax, vatRate: c.vatRate, taxAmount: c.taxAmount, advanceMax: c.advanceMax,
      paymentTermDays: c.paymentTermDays, flags: c.flags,
    };
    if (cur) {
      cur.sourceKey = c.key;
      contractIds.set(c.key, cur.id);
      if (!write) continue;
      const was = (await prisma.contract.findUnique({ where: { id: cur.id } }))!;
      await prisma.contract.update({
        where: { id: cur.id },
        data: { ...fields, ...(was.advanceRate === null && c.advanceRate && { advanceRate: c.advanceRate }), ...(was.retentionRate === null && c.retentionRate && { retentionRate: c.retentionRate }), ...(!was.signedOn && c.signedOn && { signedOn: new Date(c.signedOn) }), ...(!was.endsOn && c.endsOn && { endsOn: new Date(c.endsOn) }) },
      });
    } else if (write) {
      const created = await prisma.contract.create({
        data: {
          ...fields, projectCode: c.project, number: c.number, name: c.name, kind: c.kind, status: c.status, contractor: c.contractor, value: c.value, advanceRate: c.advanceRate, retentionRate: c.retentionRate,
          signedOn: c.signedOn ? new Date(c.signedOn) : null, endsOn: c.endsOn ? new Date(c.endsOn) : null, note: c.note, search: searchText(c.number, c.name, c.contractor), createdById: userId,
        },
      });
      contractIds.set(c.key, created.id);
      pool.push({ id: created.id, number: c.number, value: c.value, sourceKey: c.key });
    }
  }
  const contractOf = (key: string, what: string, own: string) => {
    const id = contractIds.get(key);
    if (!id) skipped.push({ what, key: own, why: write ? 'hợp đồng không nạp được' : 'hợp đồng sẽ được tạo khi chạy --apply' });
    return id;
  };

  for (const a of b.appendices) {
    const contractId = contractOf(a.contract, 'appendix', a.key);
    if (!contractId) continue;
    const cur = await prisma.contractAppendix.findUnique({ where: { contractId_number: { contractId, number: a.number } } });
    tally('appendices', !!cur);
    if (!write) continue;
    if (!userId) throw new Error('Cần --as=<tên đăng nhập> để ghi người lập phụ lục.');
    const data = { value: a.value, content: a.content, status: a.signed ? 'SIGNED' as const : 'DRAFT' as const, signedOn: a.signedOn ? new Date(a.signedOn) : null };
    await prisma.contractAppendix.upsert({ where: { contractId_number: { contractId, number: a.number } }, create: { contractId, number: a.number, createdById: userId, ...data }, update: data });
  }
  if (write) {
    // The appendix value is what signed appendices add; an old book's own figure is left as it was.
    for (const id of new Set(b.appendices.map((a) => contractIds.get(a.contract)).filter((x): x is string => !!x))) {
      const c = await prisma.contract.findUnique({ where: { id }, select: { appendixValue: true } });
      if (c?.appendixValue !== null) continue;
      const sum = await prisma.contractAppendix.aggregate({ where: { contractId: id, status: 'SIGNED' }, _sum: { value: true } });
      await prisma.contract.update({ where: { id }, data: { appendixValue: sum._sum.value } });
    }
  }
  for (const s of b.settlements) {
    const id = contractOf(s.contract, 'settlement', s.contract);
    if (!id) continue;
    const c = await prisma.contract.findUnique({ where: { id }, select: { settledValue: true } });
    tally('settled values', c?.settledValue !== null && c?.settledValue !== undefined);
    if (write && c && c.settledValue === null) await prisma.contract.update({ where: { id }, data: { settledValue: s.value } });
  }
  const advanceIds = new Map<string, string>();
  for (const a of b.advances) {
    const contractId = contractOf(a.contract, 'advance', a.key);
    if (!contractId) continue;
    const cur = await prisma.contractAdvance.findUnique({ where: { sourceKey: a.key } });
    tally('advances', !!cur);
    if (!write) continue;
    const data = { requestedOn: new Date(a.requestedOn), docsCompleteOn: a.docsCompleteOn ? new Date(a.docsCompleteOn) : null, amount: a.amount, note: a.note, status: 'APPROVED' as const };
    const row = await prisma.contractAdvance.upsert({ where: { sourceKey: a.key }, create: { contractId, number: a.number, sourceKey: a.key, createdById: userId, ...data }, update: data });
    advanceIds.set(a.key, row.id);
  }
  for (const i of b.invoices) {
    const contractId = contractOf(i.contract, 'invoice', i.key);
    if (!contractId) continue;
    const cur = await prisma.contractInvoice.findUnique({ where: { sourceKey: i.key } });
    tally('invoices', !!cur);
    if (!write) continue;
    const data = {
      symbol: i.symbol, number: i.number, issuedOn: new Date(i.issuedOn), kind: i.kind, sellerTaxCode: i.sellerTaxCode, sellerName: i.sellerName, beforeTax: i.beforeTax, vatRate: i.vatRate,
      tax: i.tax, total: i.total, checked: i.checked, advanceId: i.advance ? advanceIds.get(i.advance) ?? null : null, status: i.checked ? 'APPROVED' as const : 'DRAFT' as const,
    };
    await prisma.contractInvoice.upsert({ where: { sourceKey: i.key }, create: { contractId, sourceKey: i.key, createdById: userId, ...data }, update: data });
  }

  if (write) await seedVouchers(prisma);
  for (const k of b.checks ?? []) {
    const contractId = contractOf(k.contract, 'document check', k.key);
    if (!contractId) continue;
    const objectId = k.objectKind === 'advance' ? (k.advance && advanceIds.get(k.advance)) || (await prisma.contractAdvance.findUnique({ where: { sourceKey: k.advance ?? '' }, select: { id: true } }))?.id : contractId;
    if (!objectId) { skipped.push({ what: 'document check', key: k.key, why: 'lần tạm ứng chưa nạp' }); continue; }
    const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId }, select: { projectCode: true } });
    // The screens raise a check per object on their own; the customer's then takes its place, lines and all.
    const cur = await prisma.documentCheck.findFirst({ where: { OR: [{ sourceKey: k.key }, { contractId, step: k.step, objectId }] }, select: { id: true } });
    tally('document checks', !!cur);
    for (let n = 0; n < k.lines.length; n++) tally('document check lines', !!cur);
    if (!write) continue;
    const data = { code: k.code, projectCode: contract.projectCode, contractId, step: k.step, objectKind: k.objectKind, objectId, setCode: k.setCode, historical: k.historical, sourceKey: k.key };
    await prisma.$transaction(async (tx) => {
      const row = cur ? await tx.documentCheck.update({ where: { id: cur.id }, data }) : await tx.documentCheck.create({ data });
      await tx.documentCheckLine.deleteMany({ where: { checkId: row.id } });
      await tx.documentCheckLine.createMany({ data: k.lines.map((l) => ({
        checkId: row.id, sourceKey: l.key, voucherCode: l.voucher, level: l.level, onMissing: l.onMissing, condition: l.condition, sortOrder: l.order, documentRef: l.documentRef,
        documentOn: l.documentOn ? new Date(l.documentOn) : null, applicability: l.applicability,
      })) });
    });
  }

  const tmdtIds = new Map<string, string>();
  for (const v of b.tmdt ?? []) {
    if (!projects.has(v.project)) continue;
    const cur = await prisma.tmdtVersion.findUnique({ where: { sourceKey: v.key }, select: { id: true } });
    tally('tmdt versions', !!cur);
    if (!write) continue;
    const { key, project, lines, previous, approved, referenceOn, ...head } = v;
    // The decision behind a version is the preparation basis the customer wrote: «QĐ 68/2025/QĐ-ĐHP 31/12/2025…».
    const decision = /QĐ\s+([^\s,;(]+)/.exec(head.preparationBasis)?.[1] ?? '';
    const data = { ...head, projectCode: project, referenceOn: referenceOn ? new Date(referenceOn) : null, decidedOn: referenceOn ? new Date(referenceOn) : null, decisionRef: decision, status: approved ? 'APPROVED' as const : 'DRAFT' as const, approvedAt: approved ? new Date() : null, previousId: previous ? tmdtIds.get(previous) ?? null : null };
    const id = await prisma.$transaction(async (tx) => {
      const row = await tx.tmdtVersion.upsert({ where: { sourceKey: key }, create: { ...data, sourceKey: key, createdById: userId }, update: { ...data, approvedAt: undefined } });
      await tx.tmdtLine.deleteMany({ where: { versionId: row.id } });
      await tx.tmdtLine.createMany({ data: lines.map((l, sortOrder) => ({ ...l, versionId: row.id, sortOrder })) });
      return row.id;
    });
    tmdtIds.set(key, id);
  }
  const packageIds = new Map<string, string>();
  for (const pkg of b.packages ?? []) {
    if (!projects.has(pkg.project)) continue;
    const cur = await prisma.procPackage.findUnique({ where: { sourceKey: pkg.key }, select: { id: true } });
    tally('packages', !!cur);
    if (!write) continue;
    const { key, project, ...head } = pkg;
    const data = { ...head, projectCode: project, search: searchText(head.code, head.name) };
    const row = await prisma.procPackage.upsert({ where: { sourceKey: key }, create: { ...data, sourceKey: key }, update: data });
    packageIds.set(key, row.id);
  }
  for (const c of b.contracts) {
    if (!c.package || !contractIds.has(c.key)) continue;
    tally('contract packages', false);
    if (write && packageIds.has(c.package)) await prisma.contract.update({ where: { id: contractIds.get(c.key)! }, data: { packageId: packageIds.get(c.package)! } });
  }
  for (const pl of b.plans ?? []) {
    if (!projects.has(pl.project)) continue;
    const cur = await prisma.procurementPlan.findUnique({ where: { sourceKey: pl.key }, select: { id: true } });
    tally('procurement plans', !!cur);
    if (!write) continue;
    const data = { projectCode: pl.project, code: pl.code, name: pl.name, status: pl.approved ? 'APPROVED' as const : 'DRAFT' as const };
    await prisma.procurementPlan.upsert({ where: { sourceKey: pl.key }, create: { ...data, sourceKey: pl.key, createdById: userId }, update: data });
  }

  const planIds = new Map<string, string>();
  for (const p of b.compensation?.plans ?? []) {
    if (!projects.has(p.project)) continue;
    const cur = await prisma.compensationPlan.findUnique({ where: { sourceKey: p.key }, select: { id: true } });
    tally('compensation plans', !!cur);
    if (!write) continue;
    const { key, project, lines, rates, lands, ...head } = p;
    const data = { ...head, projectCode: project, decidedOn: head.decidedOn ? new Date(head.decidedOn) : null, status: 'APPROVED' as const };
    const id = await prisma.$transaction(async (tx) => {
      const row = await tx.compensationPlan.upsert({ where: { sourceKey: key }, create: { ...data, sourceKey: key, createdById: userId }, update: data });
      await tx.compensationPlanLine.deleteMany({ where: { planId: row.id } });
      await tx.compensationPlanLine.createMany({ data: lines.map((l, sortOrder) => ({ ...l, planId: row.id, sortOrder })) });
      await tx.compensationUnitRate.deleteMany({ where: { planId: row.id } });
      await tx.compensationUnitRate.createMany({ data: rates.map((r, sortOrder) => ({ ...r, planId: row.id, sortOrder })) });
      await tx.compensationLandArea.deleteMany({ where: { planId: row.id } });
      await tx.compensationLandArea.createMany({ data: lands.map((l, sortOrder) => ({ ...l, planId: row.id, sortOrder })) });
      return row.id;
    });
    planIds.set(key, id);
  }
  for (const p of b.compensation?.payments ?? []) {
    if (!projects.has(p.project)) continue;
    const cur = await prisma.compensationPayment.findUnique({ where: { sourceKey: p.key }, select: { id: true } });
    tally('compensation payments', !!cur);
    if (!write) continue;
    const { key, project, plan, lines, ...head } = p;
    const data = { ...head, projectCode: project, planId: plan ? planIds.get(plan) ?? null : null, requestedOn: head.requestedOn ? new Date(head.requestedOn) : null, paidOn: head.paidOn ? new Date(head.paidOn) : null, status: 'APPROVED' as const };
    await prisma.$transaction(async (tx) => {
      const row = await tx.compensationPayment.upsert({ where: { sourceKey: key }, create: { ...data, sourceKey: key, createdById: userId }, update: data });
      await tx.compensationPaymentLine.deleteMany({ where: { paymentId: row.id } });
      await tx.compensationPaymentLine.createMany({ data: lines.map((l) => ({ ...l, paymentId: row.id })) });
    });
  }

  const groupIds = new Map<string, string>();
  for (const g of b.groups) {
    if (!projects.has(g.project)) { skipped.push({ what: 'group', key: g.key, why: `dự án ${g.project} chưa có` }); continue; }
    const cur = await prisma.groupContract.findUnique({ where: { sourceKey: g.key }, select: { id: true } });
    tally('group contracts', !!cur);
    for (const [what, n] of [['group items', g.items.length], ['group ledger lines', g.entries.length], ['group acceptances', g.acceptances.length], ['group appendices', g.appendices.length]] as const) {
      for (let k = 0; k < n; k++) tally(what, !!cur);
    }
    if (!write) continue;
    const data = {
      projectCode: g.project, number: g.number, name: g.name, tier: g.tier, partyA: g.partyA, partyB: g.partyB, value: g.value, signedOn: g.signedOn ? new Date(g.signedOn) : null,
      status: g.status, needsConfirmation: g.needsConfirmation, search: searchText(g.number, g.name, g.partyA, g.partyB),
      partnerTaxCode: g.partnerTaxCode && (await prisma.partner.findUnique({ where: { taxCode: g.partnerTaxCode }, select: { taxCode: true } })) ? g.partnerTaxCode : null,
    };
    const id = await prisma.$transaction(async (tx) => {
      const row = await tx.groupContract.upsert({ where: { sourceKey: g.key }, create: { sourceKey: g.key, ...data }, update: data });
      // Loaded children are replaced as a whole; lines typed here (manual) stay.
      await tx.groupContractItem.deleteMany({ where: { contractId: row.id } });
      await tx.groupContractItem.createMany({ data: g.items.map((x) => ({ ...x, contractId: row.id })) });
      await tx.groupContractEntry.deleteMany({ where: { contractId: row.id, manual: false } });
      await tx.groupContractEntry.createMany({ data: g.entries.map(({ key, on, ...x }) => ({ ...x, sourceKey: key, on: on ? new Date(on) : null, contractId: row.id })) });
      await tx.groupContractAcceptance.deleteMany({ where: { contractId: row.id } });
      await tx.groupContractAcceptance.createMany({ data: g.acceptances.map(({ key, plannedOn, actualOn, ...x }) => ({ ...x, sourceKey: key, plannedOn: plannedOn ? new Date(plannedOn) : null, actualOn: actualOn ? new Date(actualOn) : null, contractId: row.id })) });
      await tx.groupContractAppendix.deleteMany({ where: { contractId: row.id } });
      await tx.groupContractAppendix.createMany({ data: g.appendices.map(({ key, ...x }) => ({ ...x, sourceKey: key, contractId: row.id })) });
      return row.id;
    }, { timeout: 60_000 });
    groupIds.set(g.key, id);
  }
  if (write) for (const g of b.groups) if (groupIds.has(g.key)) await prisma.groupContract.update({ where: { id: groupIds.get(g.key)! }, data: { parentId: g.parent ? groupIds.get(g.parent) ?? null : null } });
  return { counts, skipped };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const write = args.includes('--apply');
  const from = opt('from');
  let bundle: Bundle;
  if (from) bundle = JSON.parse(readFileSync(from, 'utf8')) as Bundle;
  else {
    const url = new URL(process.env.KHACH_REF_URL ?? process.env.DATABASE_URL ?? '');
    if (!process.env.KHACH_REF_URL) url.pathname = '/khach_qlda_ref';
    bundle = await readReference(url.toString());
  }
  const out = opt('out');
  if (out) {
    writeFileSync(out, JSON.stringify(bundle));
    console.log(`Đã ghi ${out}`);
    if (!write) return;
  }
  const prisma = newPrisma();
  try {
    const username = opt('as') ?? process.env.SEED_ADMIN_USERNAME;
    const user = username ? await prisma.user.findUnique({ where: { username }, select: { id: true } }) : null;
    if (write && username && !user) throw new Error(`Không có tài khoản ${username}.`);
    const { counts, skipped } = await applyBundle(prisma, bundle, write, user?.id ?? null);
    console.log(write ? 'Đã nạp:' : 'Chạy thử (thêm --apply để ghi):');
    for (const [what, n] of Object.entries(counts)) console.log(`  ${what.padEnd(20)} thêm ${n.create}, cập nhật ${n.update}`);
    const why = new Map<string, number>();
    for (const s of skipped) why.set(`${s.what}: ${s.why}`, (why.get(`${s.what}: ${s.why}`) ?? 0) + 1);
    console.log(`Bỏ qua ${skipped.length} dòng:`);
    for (const [k, n] of why) console.log(`  ${k} (${n})`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(e); process.exit(1); });
