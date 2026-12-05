import { fold } from '@home/server-kit';
import { addDays, dmy, vnd, type Finding, type StaffJob } from './types';

/** HOME-AI-05 duties 1 and 2: requests in the approval line without their papers, invoices used twice, advances not settled. */
const paymentPapers: StaffJob = {
  staff: 'HOME-AI-05', key: 'payment-papers', name: 'Hồ sơ thanh toán cần bổ sung', hour: 8,
  write: 'For each request found, write one short return note in Vietnamese addressed to the person who raised it: what is missing or wrong and what to attach. Group by kind of problem. End with a one-line count.',
  async gather({ prisma, today }) {
    const live = await prisma.spendRequest.findMany({
      where: { status: { in: ['IN_APPROVAL', 'APPROVED', 'EXPORTED', 'PAID_PART'] } },
      select: { id: true, code: true, kind: true, payee: true, purpose: true, amount: true, invoiceNo: true, projectCode: true, settleBy: true, status: true },
    });
    const papers = new Set((await prisma.storedFile.findMany({ where: { ownerType: 'spend', ownerId: { in: live.map((s) => s.id) }, deletedAt: null }, select: { ownerId: true } })).map((f) => f.ownerId));
    const out: Finding[] = [];
    const href = (id: string) => `/de-nghi-chi/${id}`;
    for (const s of live) {
      if ((s.kind === 'EXPENSE' || s.kind === 'SETTLEMENT') && !papers.has(s.id)) out.push({ text: `${s.code} · ${s.payee} · ${vnd(s.amount)}: chưa đính kèm hoá đơn, chứng từ (${s.purpose})`, href: href(s.id), project: s.projectCode });
    }
    const byInvoice = new Map<string, typeof live>();
    for (const s of live.filter((x) => x.invoiceNo.trim())) {
      const k = `${fold(s.payee)}|${s.invoiceNo.trim().toUpperCase()}`;
      byInvoice.set(k, [...(byInvoice.get(k) ?? []), s]);
    }
    for (const same of byInvoice.values()) {
      if (same.length > 1) out.push({ text: `Hoá đơn ${same[0]!.invoiceNo} của ${same[0]!.payee} nằm trên ${same.length} đề nghị: ${same.map((s) => s.code).join(', ')}, nguy cơ chi trùng`, href: href(same[0]!.id) });
    }
    const late = live.filter((s) => s.kind === 'ADVANCE' && s.settleBy && s.settleBy.toISOString().slice(0, 10) < today);
    const settled = new Set((await prisma.spendRequest.findMany({ where: { advanceId: { in: late.map((a) => a.id) }, kind: 'SETTLEMENT', status: { notIn: ['REJECTED', 'CANCELLED', 'DRAFT'] } }, select: { advanceId: true } })).map((s) => s.advanceId));
    for (const a of late.filter((x) => !settled.has(x.id))) out.push({ text: `Tạm ứng ${a.code} · ${a.payee} · ${vnd(a.amount)}: quá hạn hoàn ứng từ ${dmy(a.settleBy)}`, href: href(a.id), project: a.projectCode });
    return { checked: live.length, findings: out };
  },
};

/** HOME-AI-13 duty 1: the catalogues each morning, duplicates and missing keys, as a list to fix (no model needed). */
const catalogueQuality: StaffJob = {
  staff: 'HOME-AI-13', key: 'catalogue-quality', name: 'Danh mục cần làm sạch', hour: 7,
  async gather({ prisma, today }) {
    const [partners, entities, items] = await Promise.all([
      prisma.partner.findMany({ select: { taxCode: true, name: true, address: true, accountNo: true } }),
      prisma.legalEntity.findMany({ where: { active: true }, select: { code: true, name: true, taxCode: true } }),
      prisma.standardItem.findMany({ where: { active: true }, select: { code: true, name: true } }),
    ]);
    const out: Finding[] = [];
    const twins = <T>(rows: T[], key: (r: T) => string) => {
      const m = new Map<string, T[]>();
      for (const r of rows) { const k = key(r); if (k) m.set(k, [...(m.get(k) ?? []), r]); }
      return [...m.values()].filter((g) => g.length > 1);
    };
    const name = (s: string) => fold(s).replace(/\b(cong ty|cty|tnhh|co phan|cp|mtv|tm|dv|xd)\b/g, '').replace(/[^a-z0-9]/g, '');
    for (const g of twins(partners, (p) => name(p.name))) out.push({ text: `Đối tác trùng tên: ${g.map((p) => `${p.name} (MST ${p.taxCode})`).join(' · ')}`, href: `/master-data?tab=tai-chinh&list=partners` });
    for (const p of partners.filter((x) => !x.address.trim() || !x.accountNo.trim())) out.push({ text: `Đối tác ${p.name} (MST ${p.taxCode}) thiếu ${[!p.address.trim() && 'địa chỉ', !p.accountNo.trim() && 'số tài khoản'].filter(Boolean).join(' và ')}`, href: `/master-data?tab=tai-chinh&list=partners` });
    for (const e of entities.filter((x) => !x.taxCode?.trim())) out.push({ text: `Pháp nhân ${e.code} · ${e.name} chưa có mã số thuế`, href: `/phap-nhan/${e.code}` });
    for (const g of twins(items, (i) => fold(i.name))) out.push({ text: `Hạng mục chuẩn trùng tên «${g[0]!.name}»: ${g.map((i) => i.code).join(', ')}`, href: `/hang-muc?q=${encodeURIComponent(g[0]!.name)}` });
    return { checked: partners.length + entities.length + items.length, findings: out, facts: `Ngày kiểm: ${dmy(today)}; hôm sau kiểm lại ${dmy(addDays(today, 1))}.` };
  },
};

/** HOME-AI-05 duty 3: payment claims approved on site with no spend request yet, so finance can draft the payment. */
const claimsToPay: StaffJob = {
  staff: 'HOME-AI-05', key: 'claims-to-pay', name: 'Đợt thanh toán đã duyệt chưa lập đề nghị chi', hour: 9,
  async gather({ prisma }) {
    const approved = await prisma.paymentClaim.findMany({
      where: { status: 'APPROVED', contract: { project: { active: true } } },
      select: { id: true, number: true, requested: true, approvedAt: true, contractId: true, contract: { select: { projectCode: true, number: true, name: true, contractor: true } } },
    });
    const raised = new Set((await prisma.spendRequest.findMany({ where: { paymentClaimId: { in: approved.map((c) => c.id) }, status: { notIn: ['REJECTED', 'CANCELLED'] } }, select: { paymentClaimId: true } })).map((s) => s.paymentClaimId));
    const out = approved.filter((c) => !raised.has(c.id)).map((c) => ({
      text: `${c.contract.number ?? c.contract.name} · ${c.contract.contractor}: đợt ${c.number}, ${vnd(c.requested)}, duyệt ${dmy(c.approvedAt)}, chưa có đề nghị chi`,
      href: `/thanh-toan?project=${c.contract.projectCode}&contract=${c.contractId}&claim=${c.id}`, project: c.contract.projectCode,
    }));
    return { checked: approved.length, findings: out };
  },
};

/** HOME-AI-13 duty 1, sales catalogue: units on sale without the figures a price list and a contract need. */
const unitData: StaffJob = {
  staff: 'HOME-AI-13', key: 'unit-data', name: 'Căn hộ thiếu dữ liệu bán hàng', hour: 7,
  async gather({ prisma }) {
    const units = await prisma.saleUnit.findMany({ where: { project: { active: true }, status: { in: ['NOT_LAUNCHED', 'AVAILABLE', 'RESERVED'] } }, select: { id: true, code: true, projectCode: true, floorArea: true, landArea: true, totalPrice: true, listPrice: true, direction: true } });
    const out: Finding[] = [];
    for (const u of units) {
      const gaps = [!u.floorArea && !u.landArea && 'diện tích', !u.totalPrice && !u.listPrice && 'giá', !u.direction.trim() && 'hướng'].filter(Boolean);
      if (gaps.length) out.push({ text: `Căn ${u.code}: thiếu ${gaps.join(', ')}`, href: `/san-pham?project=${u.projectCode}&q=${encodeURIComponent(u.code)}`, project: u.projectCode });
    }
    return { checked: units.length, findings: out };
  },
};

export const CORE_JOBS: StaffJob[] = [paymentPapers, claimsToPay, catalogueQuality, unitData];
