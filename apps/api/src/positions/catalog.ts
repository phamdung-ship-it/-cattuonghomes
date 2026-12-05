import type { Permission } from '../access/permissions';

/**
 * The starting org chart of Đề án Khối Home 2027, section 4: 17 staffed positions plus HOME-BOD-01,
 * which the group CEO holds outside the headcount. Loaded once into an empty database; after that
 * the Khối adds, edits and removes seats and departments on screen.
 */
export const DEPARTMENTS = [
  ['BOD', 'Ban Giám đốc Khối'],
  ['PMO', 'Quản lý dự án'],
  ['FIN', 'Kế toán – Tài chính'],
  ['ADM', 'Hành chính – Tổng hợp'],
  ['SAL', 'Kinh doanh – Marketing'],
  ['IC', 'Kiểm soát nội bộ'],
  ['BKD', 'Ban Dự án Kinh doanh'],
] as const;

/** Units on this system that answer outside the Khối; see Department.inBlock. */
export const OUTSIDE_BLOCK: readonly string[] = ['BKD'];

export const POSITIONS = [
  { code: 'HOME-BOD-01', title: 'Giám đốc Khối Home', department: 'BOD', level: 'L1', reportsTo: null },
  { code: 'HOME-PMO-01', title: 'Trưởng phòng Quản lý dự án', department: 'PMO', level: 'L2', reportsTo: 'HOME-BOD-01' },
  { code: 'HOME-PMO-02', title: 'Chuyên viên Phát triển dự án & Pháp lý đầu tư', department: 'PMO', level: 'L3', reportsTo: 'HOME-PMO-01' },
  { code: 'HOME-PMO-03', title: 'Chuyên viên Quản lý thiết kế & Kỹ thuật', department: 'PMO', level: 'L3', reportsTo: 'HOME-PMO-01' },
  { code: 'HOME-PMO-04', title: 'Chuyên viên Hợp đồng – Khối lượng – Chi phí (QS)', department: 'PMO', level: 'L3', reportsTo: 'HOME-PMO-01' },
  { code: 'HOME-PMO-05', title: 'Kỹ sư Giám sát & Điều phối hiện trường (1)', department: 'PMO', level: 'L3', reportsTo: 'HOME-PMO-01' },
  { code: 'HOME-PMO-06', title: 'Kỹ sư Giám sát hiện trường (2)', department: 'PMO', level: 'L3', reportsTo: 'HOME-PMO-01' },
  { code: 'HOME-PMO-07', title: 'Kỹ sư Hạ tầng kỹ thuật & M&E', department: 'PMO', level: 'L3', reportsTo: 'HOME-PMO-01' },
  { code: 'HOME-FIN-01', title: 'Kế toán trưởng kiêm Trưởng phòng Kế toán – Tài chính', department: 'FIN', level: 'L2', reportsTo: 'HOME-BOD-01' },
  { code: 'HOME-FIN-02', title: 'Kế toán tổng hợp kiêm Thanh toán – Công nợ', department: 'FIN', level: 'L3', reportsTo: 'HOME-FIN-01' },
  { code: 'HOME-ADM-01', title: 'Trưởng phòng Hành chính – Tổng hợp', department: 'ADM', level: 'L2', reportsTo: 'HOME-BOD-01' },
  { code: 'HOME-ADM-02', title: 'Chuyên viên Pháp chế', department: 'ADM', level: 'L3', reportsTo: 'HOME-ADM-01' },
  { code: 'HOME-ADM-03', title: 'Chuyên viên Hành chính – Nhân sự', department: 'ADM', level: 'L3', reportsTo: 'HOME-ADM-01' },
  { code: 'HOME-ADM-04', title: 'Chuyên viên IT – Dữ liệu & AI', department: 'ADM', level: 'L3', reportsTo: 'HOME-ADM-01' },
  { code: 'HOME-SAL-01', title: 'Trưởng phòng Kinh doanh', department: 'SAL', level: 'L2', reportsTo: 'HOME-BOD-01' },
  { code: 'HOME-SAL-02', title: 'Chuyên viên Kinh doanh & Giao dịch', department: 'SAL', level: 'L3', reportsTo: 'HOME-SAL-01' },
  { code: 'HOME-SAL-03', title: 'Chuyên viên Marketing số & Dữ liệu khách hàng', department: 'SAL', level: 'L3', reportsTo: 'HOME-SAL-01' },
  // The Khối's sales app roles công nợ, hồ sơ and CSKH: seats with that app's rights, nobody holds them yet.
  { code: 'HOME-SAL-04', title: 'Nhân viên công nợ', department: 'SAL', level: 'L3', reportsTo: 'HOME-SAL-01' },
  { code: 'HOME-SAL-05', title: 'Nhân viên hồ sơ', department: 'SAL', level: 'L3', reportsTo: 'HOME-SAL-01' },
  { code: 'HOME-SAL-06', title: 'Nhân viên chăm sóc khách hàng', department: 'SAL', level: 'L3', reportsTo: 'HOME-SAL-01' },
  { code: 'HOME-IC-01', title: 'Chuyên viên Kiểm soát nội bộ', department: 'IC', level: 'L2', reportsTo: 'HOME-BOD-01' },
  // Quyết định thành lập Ban Dự án Kinh doanh 2027, Điều 3: the Ban answers to the group CEO, who acts in HOME-BOD-01 here.
  { code: 'HOME-BKD-01', title: 'Giám đốc Ban', department: 'BKD', level: 'L2', reportsTo: 'HOME-BOD-01' },
  { code: 'HOME-BKD-02', title: 'Chuyên viên truyền thông marketing', department: 'BKD', level: 'L3', reportsTo: 'HOME-BKD-01' },
  { code: 'HOME-BKD-03', title: 'Quản lý kinh doanh tài sản cho thuê', department: 'BKD', level: 'L3', reportsTo: 'HOME-BKD-01' },
  { code: 'HOME-BKD-04', title: 'Kế toán Ban', department: 'BKD', level: 'L3', reportsTo: 'HOME-BKD-01' },
  { code: 'HOME-BKD-05', title: 'Nhân viên tư vấn kinh doanh', department: 'BKD', level: 'L3', reportsTo: 'HOME-BKD-01' },
  { code: 'HOME-BKD-06', title: 'Nhân viên chăm sóc khách hàng', department: 'BKD', level: 'L3', reportsTo: 'HOME-BKD-01' },
  { code: 'HOME-BKD-07', title: 'Chuyên viên làm sổ đỏ', department: 'BKD', level: 'L3', reportsTo: 'HOME-BKD-01' },
] as const;

/**
 * Catalogue rights follow the data owners of Phụ lục H §3. HOME-ADM-04 runs the system but gets no
 * finance right (PF-01); HOME-IC-01 only reads, and controls spend requests before the approver as in HTQT.
 */
export const SEED_PERMISSIONS: Record<string, Permission[]> = {
  'HOME-SAL-03': ['sale.view', 'sale.crm', 'sale.marketing', 'sale.reports', 'sale.team'],
  'HOME-SAL-04': ['sale.view', 'sale.crm', 'sale.care', 'sale.receipts', 'sale.reports', 'sale.team'],
  'HOME-SAL-05': ['sale.view', 'sale.crm', 'sale.deal', 'sale.care', 'sale.receipts', 'sale.title', 'sale.pii', 'sale.reports', 'sale.team'],
  'HOME-SAL-06': ['sale.view', 'sale.crm', 'sale.care', 'sale.reports', 'sale.team'],
  'HOME-SAL-02': ['sale.view', 'sale.products', 'sale.crm', 'sale.deal', 'sale.agents', 'sale.receipts', 'sale.care', 'sale.title'],
  'HOME-SAL-01': ['ops.bsc', 'sale.view', 'sale.products', 'sale.crm', 'sale.deal', 'sale.agents', 'sale.marketing', 'sale.care', 'sale.receipts', 'ic.risks', 'sale.title', 'sale.pii', 'sale.audit', 'sale.reports', 'sale.team', 'sale.rules'],
  'HOME-ADM-04': ['system.alerts', 'system.accounts', 'system.positions', 'system.entities', 'system.delegations', 'system.audit', 'catalog.projects', 'catalog.items', 'catalog.costGroups', 'catalog.machines', 'catalog.shared', 'system.approvalRules', 'system.ai', 'pm.contracts.view', 'pm.dossier.view', 'sale.pii'],
  'HOME-PMO-01': ['catalog.projects', 'catalog.packages', 'catalog.holidays', 'catalog.machines', 'pm.plan.edit', 'pm.plan.baseline', 'pm.legal.approve', 'system.alerts', 'pm.estimate', 'pm.estimate.approve', 'pm.progress.update', 'pm.report.approve', 'pm.legal', 'pm.tasks.all', 'pm.contracts', 'pm.contracts.view', 'pm.start', 'pm.start.order', 'pm.contacts', 'pm.landuse', 'pm.dossier.view', 'pm.dossier', 'pm.dossier.private', 'pm.intake', 'pm.risks', 'pm.design', 'pm.gate.override', 'pm.dossier.assign', 'fin.view', 'pm.site', 'pm.site.sign', 'ops.meetings', 'ic.risks', 'pm.aiBenchmark'],
  'HOME-PMO-02': ['pm.legal', 'pm.progress.update', 'pm.contracts.view', 'pm.start', 'pm.contacts', 'pm.dossier.view', 'pm.dossier', 'pm.dossier.private', 'pm.intake', 'sale.view', 'sale.care', 'legal.view', 'legal.records', 'sale.reports', 'sale.team'],
  'HOME-PMO-03': ['pm.progress.update', 'pm.contracts.view', 'pm.landuse', 'pm.dossier.view', 'pm.dossier', 'pm.intake', 'pm.design', 'pm.aiBenchmark'],
  'HOME-PMO-04': ['pm.estimate', 'catalog.items', 'catalog.packages', 'catalog.holidays', 'pm.plan.edit', 'pm.progress.update', 'pm.contracts', 'pm.contracts.view', 'pm.dossier.view', 'pm.dossier', 'pm.intake', 'pm.payments', 'fin.view', 'fin.budget'],
  'HOME-PMO-05': ['pm.progress.update', 'pm.contracts.view', 'pm.start', 'pm.dossier.view', 'pm.dossier', 'pm.site', 'pm.site.sign'],
  'HOME-PMO-06': ['pm.progress.update', 'pm.contracts.view', 'pm.dossier.view', 'pm.dossier', 'pm.site'],
  'HOME-PMO-07': ['pm.progress.update', 'pm.contracts.view', 'pm.dossier.view', 'pm.dossier', 'pm.site'],
  'HOME-FIN-01': ['catalog.costGroups', 'approval.viewAll', 'pm.contracts.view', 'pm.dossier.view', 'pm.dossier', 'pm.dossier.private', 'pm.intake', 'fin.view', 'fin.budget', 'fin.cash', 'ops.payroll.view', 'ops.assets.view', 'sale.view', 'ic.risks', 'sale.reports', 'sale.team'],
  'HOME-ADM-01': ['system.positions', 'system.delegations', 'system.audit', 'pm.dossier.view', 'ops.bsc', 'ops.rating', 'ops.meetings', 'ops.payroll', 'ops.staff', 'ops.competency', 'ops.letters', 'ops.purchase', 'ops.assets', 'legal.view', 'legal.templates', 'legal.records', 'legal.cases', 'legal.advice', 'legal.entities', 'legal.owners', 'ic.risks'],
  'HOME-ADM-02': ['pm.contracts.view', 'pm.vouchers.confirm', 'pm.vouchers.original', 'pm.legal', 'pm.dossier.view', 'pm.dossier', 'sale.view', 'sale.launch', 'legal.view', 'legal.templates', 'legal.review', 'legal.records', 'legal.cases', 'legal.entities', 'legal.owners', 'sale.reports', 'sale.team'],
  'HOME-ADM-03': ['ops.meetings', 'ops.payroll', 'ops.staff', 'ops.competency', 'ops.letters', 'ops.purchase', 'ops.assets'],
  'HOME-BOD-01': ['system.audit', 'approval.viewAll', 'pm.legal.approve', 'pm.estimate.approve', 'pm.tasks.all', 'pm.contracts.view', 'pm.start.order', 'pm.t1', 'pm.dossier.view', 'pm.dossier.private', 'pm.gate.override', 'fin.view', 'ops.bsc', 'ops.meetings', 'ops.payroll.view', 'ops.letters.assign', 'ops.assets.view', 'sale.view', 'sale.cost', 'legal.view', 'legal.owners', 'ic.view', 'pm.legal.approve', 'sale.pii', 'sale.reports', 'sale.team'],
  'HOME-FIN-02': ['pm.contracts.view', 'pm.vouchers.original', 'pm.dossier.view', 'pm.dossier', 'pm.dossier.private', 'pm.intake', 'fin.view', 'fin.pay', 'fin.cash', 'ops.payroll.view', 'ops.assets.view', 'sale.view', 'sale.receipts', 'sale.reports', 'sale.team'],
  // Quy chế Ban Điều 9–15; Điều 8 and 23: nobody in the Ban takes cash, so no seat records a cash receipt.
  'HOME-BKD-01': ['sale.ban.view', 'sale.view', 'sale.products', 'sale.crm', 'sale.deal', 'sale.agents', 'sale.marketing', 'sale.care', 'sale.ban', 'sale.cost', 'sale.survey', 'sale.lease', 'sale.title', 'ops.meetings', 'sale.pii', 'sale.reports', 'sale.team', 'sale.rules'],
  'HOME-BKD-02': ['sale.ban.view', 'sale.view', 'sale.crm', 'sale.marketing', 'sale.reports', 'sale.team'],
  'HOME-BKD-03': ['sale.ban.view', 'sale.view', 'sale.crm', 'sale.survey', 'sale.lease', 'sale.reports', 'sale.team'],
  'HOME-BKD-04': ['sale.ban.view', 'sale.view', 'sale.products', 'sale.cost', 'sale.confirm', 'sale.receipts', 'sale.reports', 'sale.team', 'sale.rules'],
  'HOME-BKD-05': ['sale.ban.view', 'sale.view', 'sale.crm', 'sale.deal', 'sale.survey', 'sale.reports', 'sale.team'],
  'HOME-BKD-06': ['sale.ban.view', 'sale.view', 'sale.crm', 'sale.care', 'sale.reports', 'sale.team'],
  'HOME-BKD-07': ['sale.ban.view', 'sale.view', 'sale.care', 'sale.title', 'sale.pii', 'sale.reports', 'sale.team'],
  'HOME-IC-01': ['system.audit', 'approval.viewAll', 'pm.contracts.view', 'pm.dossier.view', 'fin.view', 'ops.assets.view', 'sale.view', 'legal.view', 'ic.view', 'ic.risks', 'ic.work', 'sale.pii', 'sale.reports', 'sale.team'],
};

export const SEED_APPROVAL_ROLES: Record<string, 'CHECK_ONLY' | 'NEVER'> = { 'HOME-FIN-02': 'CHECK_ONLY', 'HOME-IC-01': 'CHECK_ONLY' };
