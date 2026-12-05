import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body } from '@home/server-kit';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { createHash, randomUUID } from 'node:crypto';
import type { Response } from 'express';
import type { Permission } from '../access/permissions';
import { markSensitive } from '../audit/audit.interceptor';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { paged, pageArgs, type ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { DOSSIER_OWNER, isLeaf, isPrivateFolder } from '../dossier/dossier.controller';
import { enqueue, holdInKhoi, KHOI, KHOI_OWNER } from '../intake/intake.service';
import { openFile, saveFile } from './storage';

const MAX_BYTES = 25 * 1024 * 1024;
// IFC models and DWG sets of a design Rev run to 130 MB (the Khối's «NHA-K - KT.ifc» is 128 MB).
const MAX_MODEL_BYTES = 200 * 1024 * 1024;

/** What files may hang on, and who may change them. Subsystems add their documents here. */
const uuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** `seat`: the position that may also change these files without the right, e.g. the owner of a plan line. */
/** `guard`: the owner's own rules on top of the rights, e.g. a records folder that only some people open. */
type Guard = (prisma: PrismaService, auth: AuthedRequest['auth'], id: string, action: 'read' | 'change' | 'upload', name?: string) => Promise<void>;
const OWNERS: Record<string, { perm: Permission | Permission[]; view?: Permission[]; exists: (prisma: PrismaService, id: string) => Promise<unknown>; seat?: (prisma: PrismaService, id: string) => Promise<string | null>; maker?: (prisma: PrismaService, id: string) => Promise<string | null>; reader?: (prisma: PrismaService, id: string, auth: AuthedRequest['auth']) => Promise<boolean>; guard?: Guard }> = {
  project: { perm: 'catalog.projects', exists: (p, id) => p.project.findUnique({ where: { code: id } }) },
  work: { perm: 'catalog.projects', exists: (p, id) => p.work.findUnique({ where: { code: id } }) },
  package: { perm: 'catalog.packages', exists: (p, id) => p.package.findUnique({ where: { code: id } }) },
  // The project's records hold contracts and settlements, so reading them needs a right too.
  dossier: { perm: 'pm.dossier', view: ['pm.dossier.view', 'pm.dossier'], exists: (p, id) => (uuid(id) ? p.dossierFolder.findUnique({ where: { id } }) : Promise.resolve(null)), guard: dossierGuard },
  // Mock-up «Hộp nạp tài liệu»: papers dropped for the whole Khối, before their project is known.
  [KHOI_OWNER]: { perm: 'pm.dossier', view: ['pm.dossier.view', 'pm.dossier'], exists: (_p, id) => Promise.resolve(id === KHOI ? true : null), guard: inboxGuard },
  // SCR-T5-24: the scan of one paper of a legal plan step; a file on it counts the paper as on file.
  legalitem: { perm: 'pm.legal', view: ['pm.legal', 'pm.legal.approve', 'pm.legal.view', 'pm.dossier.view', 'pm.dossier'], exists: (p, id) => (uuid(id) ? p.legalPlanItem.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // SCR-CM-11: the scan of one document version in the project's register.
  register: { perm: ['pm.dossier', 'pm.legal'], view: ['pm.dossier.view', 'pm.dossier', 'pm.legal', 'pm.legal.approve', 'pm.legal.view'], exists: (p, id) => (uuid(id) ? p.projectDocument.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // PM-06: site photos of one week's figure for one task.
  progress: { perm: 'pm.progress.update', exists: (p, id) => (uuid(id) ? p.progressUpdate.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // TK-01: the sheet of one drawing revision.
  drawing: { perm: 'pm.design', exists: (p, id) => (uuid(id) ? p.drawing.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // SCR-T2-02: the files of one Rev of a design dossier.
  designrev: { perm: 'pm.design', exists: (p, id) => (uuid(id) ? p.designRev.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // NK-01: site photos of one log line; a contractor adds them to the lines they wrote.
  sitelog: { perm: 'pm.site', exists: (p, id) => (uuid(id) ? p.siteLog.findUnique({ where: { id } }) : Promise.resolve(null)), maker: async (p, id) => (uuid(id) ? (await p.siteLog.findUnique({ where: { id }, select: { reportedById: true } }))?.reportedById ?? null : null) },
  // CL-04 / CL-06: signed minutes, check photos, evidence that a nonconformity was fixed.
  // OP-04: the office files scans and sent letters; a writer attaches to their own draft; a confidential letter is read only by those on it.
  letter: {
    perm: ['pm.dossier', 'ops.letters'],
    exists: (p, id) => (uuid(id) ? p.letter.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.letter.findUnique({ where: { id }, select: { createdById: true } }))?.createdById ?? null : null),
    guard: letterGuard,
  },
  // L18: a department's data or report for its piece of a letter's answer; whoever may read the letter reads it.
  lettertask: {
    perm: 'ops.letters',
    exists: (p, id) => (uuid(id) ? p.letterTask.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.letterTask.findUnique({ where: { id }, select: { assigneeId: true } }))?.assigneeId ?? null : null),
    guard: async (prisma, auth, id, action) => {
      const t = uuid(id) ? await prisma.letterTask.findUnique({ where: { id }, select: { letterId: true } }) : null;
      if (t) await letterGuard(prisma, auth, t.letterId, 'read');
      if (action !== 'read' && t && !can(auth, 'ops.letters') && !(await prisma.letterTask.count({ where: { id, assigneeId: auth.sub, letter: { status: 'OPEN' } } }))) throw new ForbiddenException('Văn bản không còn chờ xử lý.');
    },
  },
  // Legal spec v3 VB-04: the scan of the paper the leader signed; only the office files it, whoever may read the letter reads it.
  lettersigned: {
    perm: ['pm.dossier', 'ops.letters'],
    exists: (p, id) => (uuid(id) ? p.letter.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.letter.findUnique({ where: { id }, select: { createdById: true } }))?.createdById ?? null : null),
    guard: async (prisma, auth, id, action) => {
      await letterGuard(prisma, auth, id, 'read');
      if (action !== 'read' && !can(auth, 'ops.letters')) throw new ForbiddenException('Chỉ Hành chính cập nhật bản đã ký.');
    },
  },
  // QT-HC-02: quotes and the order from the office, the receipt record from the requester.
  purchase: {
    perm: 'ops.purchase',
    view: ['ops.purchase'],
    exists: (p, id) => (uuid(id) ? p.purchase.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.purchase.findUnique({ where: { id }, select: { createdById: true } }))?.createdById ?? null : null),
  },
  // QC-12: the hand-over record, invoices, the disposal council's minutes.
  // The holder reads the hand-over record they confirm, but only the office files it.
  asset: {
    perm: 'ops.assets', view: ['ops.assets', 'ops.assets.view'], exists: (p, id) => (uuid(id) ? p.asset.findUnique({ where: { id } }) : Promise.resolve(null)),
    reader: async (p, id, auth) => uuid(id) && (await p.asset.findUnique({ where: { id }, select: { holderId: true } }))?.holderId === auth.sub,
  },
  // Phụ lục L 5.1: what a monthly deliverable produced, for the head to accept it.
  'work-item': {
    perm: 'ops.bsc',
    exists: (p, id) => (uuid(id) ? p.workItem.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.workItem.findUnique({ where: { id }, select: { plan: { select: { userId: true } } } }))?.plan.userId ?? null : null),
  },
  // QC-10 Điều 4: the destruction minutes and scans kept in a record file.
  record: { perm: 'ops.letters', view: ['ops.letters', 'ops.letters.assign'], exists: (p, id) => (uuid(id) ? p.recordFile.findUnique({ where: { id } }) : Promise.resolve(null)) },
  meeting: { perm: 'pm.site', exists: (p, id) => (uuid(id) ? p.meeting.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // OP-01: the signed labour contract, the certificate, the training certificate or contract.
  labourcontract: { perm: 'ops.staff', view: ['ops.staff', 'ops.payroll.view'], exists: (p, id) => (uuid(id) ? p.labourContract.findUnique({ where: { id } }) : Promise.resolve(null)) },
  certificate: { perm: 'ops.staff', view: ['ops.staff', 'ops.payroll.view'], exists: (p, id) => (uuid(id) ? p.certificate.findUnique({ where: { id } }) : Promise.resolve(null)) },
  candidate: { perm: 'ops.staff', view: ['ops.staff'], exists: (p, id) => (uuid(id) ? p.candidate.findUnique({ where: { id } }) : Promise.resolve(null)) },
  training: { perm: 'ops.staff', view: ['ops.staff', 'ops.payroll.view'], exists: (p, id) => (uuid(id) ? p.training.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // SL-04: the signed contract scan, appendices, transfer and liquidation papers.
  salecontract: { perm: ['sale.deal', 'sale.launch'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleContract.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // QT-01 / QT-17 of the Ban: the condition sheet's photos, the signed BM-01, the penalty sheet and the signed BM-21.
  salesurvey: { perm: 'sale.survey', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleUnitSurvey.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salestock: { perm: 'sale.ban', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleStockHandover.findUnique({ where: { id } }) : Promise.resolve(null)) },
  saletermination: { perm: ['sale.ban', 'sale.deal', 'sale.launch', 'sale.confirm'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleTermination.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // QT-08…10, QT-14/15 of the Ban: lease papers and handover photos, repair photos before and after, a power of attorney for a book.
  salelease: { perm: ['sale.lease', 'sale.confirm', 'sale.ban'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleLease.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salerepair: { perm: 'sale.lease', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleRepair.findUnique({ where: { id } }) : Promise.resolve(null)) },
  saleagent: { perm: ['sale.agents', 'sale.deal'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleAgent.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // QT-05 step 7: the agent puts its invoice on its own fee line; staff with sale.view read it.
  salebanline: { perm: ['sale.confirm', 'sale.agent'], view: ['sale.view', 'sale.agent'], exists: (p, id) => (uuid(id) ? p.saleBanCommissionLine.findUnique({ where: { id } }) : Promise.resolve(null)), guard: agentLineGuard },
  // The Khối's record panel «Tệp» tab: papers kept on a hold, a customer, a sales notice, a receipt, a ticket, an NOXH file, an appendix.
  salebooking: { perm: 'sale.deal', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleBooking.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salecustomer: { perm: 'sale.crm', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleCustomer.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salenotice: { perm: ['sale.products', 'sale.deal'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleNotice.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salereceipt: { perm: 'sale.receipts', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleReceipt.findUnique({ where: { id } }) : Promise.resolve(null)) },
  saleticket: { perm: 'sale.care', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleTicket.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salenoxh: { perm: 'sale.deal', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleNoxhFile.findUnique({ where: { id } }) : Promise.resolve(null)) },
  saleappendix: { perm: 'sale.deal', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleAppendix.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salerefund: { perm: ['sale.deal', 'sale.receipts'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleRefund.findUnique({ where: { id } }) : Promise.resolve(null)) },
  saleunit: { perm: 'sale.products', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleUnit.findUnique({ where: { id } }) : Promise.resolve(null)) },
  saletitle: { perm: ['sale.title', 'sale.care'], view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleTitle.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salepricelist: { perm: 'sale.products', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.salePriceList.findUnique({ where: { id } }) : Promise.resolve(null)) },
  salecustomernotice: { perm: 'sale.view', view: ['sale.view'], exists: (p, id) => (uuid(id) ? p.saleCustomerNotice.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // LG-02: the draft and the edited versions; whoever asked attaches and reads them, Pháp chế reads all.
  legalreview: {
    perm: 'legal.review',
    view: ['legal.view'],
    exists: (p, id) => (uuid(id) ? p.legalReview.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.legalReview.findUnique({ where: { id }, select: { requestedById: true } }))?.requestedById ?? null : null),
  },
  // SCR-P03-08 «Bản đã ký»: the signed contract, filed by Pháp chế once the opinion is approved.
  legalsigned: { perm: 'legal.review', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.legalReview.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // SCR-P02-13: the entity's own logo for the head of its documents; the id is the entity code.
  entitylogo: { perm: 'legal.templates', view: ['legal.view'], exists: (p, id) => p.legalEntity.findUnique({ where: { code: id } }) },
  // Spec v3 §3.2: the papers behind a question; the requester attaches to their own, Pháp chế reads all.
  legaladvice: {
    perm: 'legal.review',
    view: ['legal.view'],
    exists: (p, id) => (uuid(id) ? p.legalAdvice.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.legalAdvice.findUnique({ where: { id }, select: { requestedById: true } }))?.requestedById ?? null : null),
  },
  // Spec v3 §1: the draft's text and the comment form, as posted by the ministry.
  lawdraft: { perm: 'legal.records', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.lawDraft.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // LG-03 / LG-04: the licence scan, the proof a duty was met, the case file.
  legalrecord: { perm: 'legal.records', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.legalRecord.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // The duty's owner outside Pháp chế (Kế toán trưởng's reports) files the proof when recording it done.
  compliance: {
    perm: 'legal.records',
    view: ['legal.view'],
    exists: (p, id) => (uuid(id) ? p.complianceTask.findUnique({ where: { id } }) : Promise.resolve(null)),
    seat: async (p, id) => (uuid(id) ? (await p.complianceTask.findUnique({ where: { id }, select: { ownerSeat: true } }))?.ownerSeat ?? null : null),
  },
  // Spec v3 §6 (TT-01, TT-03): each period's own report and receipt; the duty's seat files them, Pháp chế reads all.
  complianceperiod: {
    perm: 'legal.records',
    view: ['legal.view'],
    exists: (p, id) => (uuid(id) ? p.compliancePeriod.findUnique({ where: { id } }) : Promise.resolve(null)),
    seat: async (p, id) => (uuid(id) ? (await p.compliancePeriod.findUnique({ where: { id }, select: { task: { select: { ownerSeat: true } } } }))?.task.ownerSeat ?? null : null),
  },
  // CTG One SCR-P04-04: the evidence a licence condition is still met.
  legalevidence: { perm: 'legal.records', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.legalConditionEvidence.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // CTG One SCR-P05-05: the files of one filing (one checklist component).
  compliancesubmission: {
    perm: 'legal.records',
    view: ['legal.view'],
    exists: (p, id) => (uuid(id) ? p.complianceSubmission.findUnique({ where: { id } }) : Promise.resolve(null)),
    seat: async (p, id) => (uuid(id) ? (await p.complianceSubmission.findUnique({ where: { id }, select: { period: { select: { task: { select: { ownerSeat: true } } } } } }))?.period.task.ownerSeat ?? null : null),
  },
  // Spec v3 §5.2: the entity's charter and certificates, the papers of a registration change, the signed power of attorney.
  legalentity: { perm: 'legal.entities', view: ['legal.view', 'system.entities'], exists: (p, id) => p.legalEntity.findUnique({ where: { code: id } }) },
  legalentitychange: { perm: 'legal.entities', view: ['legal.view', 'system.entities'], exists: (p, id) => (uuid(id) ? p.legalEntityChange.findUnique({ where: { id } }) : Promise.resolve(null)) },
  signingauthority: { perm: 'legal.entities', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.signingAuthority.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // Spec v3 SCR-P05-08: the impact assessment filed with the authority, the breach evidence.
  dataassessment: { perm: 'legal.records', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.dataAssessment.findUnique({ where: { id } }) : Promise.resolve(null)) },
  dataincident: { perm: 'legal.records', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.dataIncident.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // CTG One SCR-P05-07: the agency's paper of an event, the file behind a piece of evidence.
  legalcaseevent: { perm: 'legal.cases', view: ['legal.cases'], exists: (p, id) => (uuid(id) ? p.legalCaseEvent.findUnique({ where: { id } }) : Promise.resolve(null)) },
  legalcaseevidence: { perm: 'legal.cases', view: ['legal.cases'], exists: (p, id) => (uuid(id) ? p.legalCaseEvidence.findUnique({ where: { id } }) : Promise.resolve(null)) },
  legalcase: { perm: 'legal.cases', view: ['legal.view'], exists: (p, id) => (uuid(id) ? p.legalCase.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // IC-03: working papers and evidence of a control check.
  controlcheck: { perm: 'ic.work', view: ['ic.view'], exists: (p, id) => (uuid(id) ? p.controlCheck.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // IC-03: the evidence the owner of a recommendation attaches to the fix.
  controlaction: {
    perm: 'ic.work',
    view: ['ic.view'],
    exists: (p, id) => (uuid(id) ? p.controlAction.findUnique({ where: { id } }) : Promise.resolve(null)),
    seat: async (p, id) => (uuid(id) ? (await p.controlAction.findUnique({ where: { id }, select: { ownerSeat: true } }))?.ownerSeat ?? null : null),
  },
  // OP-07: slides and the signed minutes of a Khối meeting.
  opsmeeting: { perm: 'ops.meetings', exists: (p, id) => (uuid(id) ? p.meeting.findUnique({ where: { id, kind: { not: 'SITE' } } }) : Promise.resolve(null)) },
  // CL-05: the supplier's certificates and the lab's sample results.
  material: { perm: ['pm.site', 'pm.site.sign'], exists: (p, id) => (uuid(id) ? p.materialDelivery.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // CL-09 / CL-10: photos of a handover defect, of a warranty claim and its fix.
  'handover-defect': { perm: 'pm.site', exists: (p, id) => (uuid(id) ? p.handoverDefect.findUnique({ where: { id } }) : Promise.resolve(null)) },
  warranty: { perm: ['pm.site', 'pm.site.sign'], exists: (p, id) => (uuid(id) ? p.warrantyClaim.findUnique({ where: { id } }) : Promise.resolve(null)) },
  inspection: { perm: 'pm.site', exists: (p, id) => (uuid(id) ? p.inspection.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // FI-02: the papers of a spend request; whoever made it attaches and reads them, finance reads all.
  spend: {
    perm: 'fin.pay',
    view: ['fin.view', 'fin.pay'],
    exists: (p, id) => (uuid(id) ? p.spendRequest.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.spendRequest.findUnique({ where: { id }, select: { createdById: true } }))?.createdById ?? null : null),
    // The approvers read the invoices of the request they sign.
    reader: async (p, id, auth) => {
      const req = uuid(id) ? (await p.spendRequest.findUnique({ where: { id }, select: { approvalRequestId: true } }))?.approvalRequestId : null;
      return !!req && (await p.approvalStep.count({ where: { requestId: req, OR: [{ positionCode: { in: auth.positions } }, { decidedById: auth.sub }] } })) > 0;
    },
  },
  // FI-05: the proof that a bank's disbursement condition was met.
  'loan-condition': { perm: 'fin.cash', view: ['fin.view', 'fin.cash'], exists: (p, id) => (uuid(id) ? p.loanCondition.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // OP-03: proof behind a KPI reading typed by hand; the seat measured (or its department's head) attaches it.
  'kpi-reading': {
    perm: 'ops.bsc',
    exists: (p, id) => (uuid(id) ? p.kpiReading.findUnique({ where: { id } }) : Promise.resolve(null)),
    seat: async (p, id) => {
      const kpi = uuid(id) ? (await p.kpiReading.findUnique({ where: { id }, select: { kpi: { select: { level: true, positionCode: true, departmentCode: true } } } }))?.kpi : null;
      if (!kpi) return null;
      if (kpi.level === 'POSITION') return kpi.positionCode;
      return kpi.level === 'DEPARTMENT' ? ((await p.position.findFirst({ where: { department: kpi.departmentCode ?? '', level: 'L2', active: true } }))?.code ?? null) : null;
    },
  },
  // TK-03: the question's sketches from its maker, the consultant's answer from the design seat.
  rfi: {
    perm: 'pm.design',
    exists: (p, id) => (uuid(id) ? p.rfi.findUnique({ where: { id } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.rfi.findUnique({ where: { id }, select: { createdById: true } }))?.createdById ?? null : null),
  },
  // TK-04: the marked-up sheets and the estimate behind a design change.
  'design-change': { perm: 'pm.design', exists: (p, id) => (uuid(id) ? p.designChange.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // NK-06: the signed copy of a report to an authority.
  'state-report': { perm: 'pm.progress.update', view: ['pm.progress.update', 'pm.report.approve'], exists: (p, id) => (uuid(id) ? p.stateReport.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // PL-07: the minutes signed with the local authority.
  'infra-handover': { perm: 'pm.legal', view: ['pm.legal', 'pm.dossier.view'], exists: (p, id) => (uuid(id) ? p.infraHandover.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // SCR-T3-05 «Văn bản»: the signed contract and the papers filed against it.
  contract: { perm: 'pm.contracts', view: ['pm.contracts.view', 'pm.contracts'], exists: (p, id) => (uuid(id) ? p.contract.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // SCR-T4-03a: the template file of a request-for-proposal template.
  'rfp-template': { perm: 'pm.contracts', view: ['pm.contracts.view', 'pm.contracts'], exists: (p, id) => (uuid(id) ? p.rfpTemplate.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // HD-06: the signed appendix.
  appendix: { perm: 'pm.contracts', view: ['pm.contracts.view', 'pm.contracts'], exists: (p, id) => (uuid(id) ? p.contractAppendix.findUnique({ where: { id } }) : Promise.resolve(null)) },
  // L49: papers behind a proposal; its maker attaches them, whoever is asked to decide reads them.
  proposal: {
    perm: 'approval.viewAll',
    view: ['approval.viewAll'],
    exists: (p, id) => (uuid(id) ? p.approvalRequest.findFirst({ where: { id, ruleCode: 'PROPOSAL' } }) : Promise.resolve(null)),
    maker: async (p, id) => (uuid(id) ? (await p.approvalRequest.findUnique({ where: { id }, select: { createdById: true } }))?.createdById ?? null : null),
    reader: async (p, id, auth) => (uuid(id) ? !!(await p.approvalRequest.count({ where: { id, steps: { some: { positionCode: { in: auth.positions } } } } })) : false),
  },
  // Spec NV-07: the output a task is closed with.
  task: {
    perm: 'pm.tasks.all',
    exists: (p, id) => (uuid(id) ? p.scheduleTask.findUnique({ where: { id } }) : Promise.resolve(null)),
    seat: async (p, id) => (uuid(id) ? (await p.scheduleTask.findUnique({ where: { id }, select: { ownerPosition: true } }))?.ownerPosition ?? null : null),
  },
};

async function mayRead(prisma: PrismaService, auth: AuthedRequest['auth'], ownerType: string, ownerId: string) {
  const view = OWNERS[ownerType]?.view;
  const maker = OWNERS[ownerType]?.maker;
  const seat = OWNERS[ownerType]?.seat;
  const reader = OWNERS[ownerType]?.reader;
  if (view && !can(auth, ...view) && !(maker && (await maker(prisma, ownerId)) === auth.sub) && !(reader && (await reader(prisma, ownerId, auth))) && !(seat && auth.positions.includes((await seat(prisma, ownerId)) ?? ''))) throw new ForbiddenException('Bạn không có quyền xem tệp ở đây.');
  await OWNERS[ownerType]?.guard?.(prisma, auth, ownerId, 'read');
}

/** The customer's filing rules: households' papers stay private, files sit only in last-level folders, no archives. */
async function dossierGuard(prisma: PrismaService, auth: AuthedRequest['auth'], id: string, action: 'read' | 'change' | 'upload', name?: string) {
  if (!uuid(id)) return;
  if (!can(auth, 'pm.dossier.private') && (await isPrivateFolder(prisma, id))) throw new ForbiddenException('Thư mục này chỉ người được phân quyền mới mở được.');
  if (action !== 'upload') return;
  if (!(await isLeaf(prisma, id))) throw new BadRequestException('Chỉ đặt tệp ở thư mục cấp cuối; hãy mở thư mục con.');
  if (name && /\.(zip|rar|7z)$/i.test(name)) throw new BadRequestException('Không lưu tệp nén trong hồ sơ dự án; hãy giải nén rồi tải từng tệp.');
}

async function letterGuard(prisma: PrismaService, auth: AuthedRequest['auth'], id: string, action: 'read' | 'change' | 'upload') {
  if (!uuid(id)) return;
  const l = await prisma.letter.findUnique({ where: { id }, select: { confidential: true, status: true, createdById: true, assigneeId: true, helperIds: true, legalReview: true } });
  if (!l) return;
  // Pháp chế must read a confidential letter it is asked to check.
  const office = can(auth, 'ops.letters', 'ops.letters.assign') || (action === 'read' && l.legalReview && can(auth, 'legal.review'));
  if (action === 'read' && l.confidential && !office && ![l.createdById, l.assigneeId, ...l.helperIds].includes(auth.sub) && !(await prisma.letterTask.count({ where: { letterId: id, assigneeId: auth.sub } }))) throw new ForbiddenException('Văn bản mật chỉ người được giao mới xem.');
  if (action !== 'read' && !office && !can(auth, 'pm.dossier') && l.status !== 'DRAFT') throw new ForbiddenException('Văn bản đã trình ký, không đổi tệp được nữa.');
}

/** An agent's account touches only its own agent's fee lines. */
async function agentLineGuard(prisma: PrismaService, auth: AuthedRequest['auth'], id: string) {
  if (can(auth, 'sale.view')) return;
  const [u, l] = await Promise.all([prisma.user.findUnique({ where: { id: auth.sub }, select: { saleAgentId: true } }), prisma.saleBanCommissionLine.findUnique({ where: { id }, select: { agentId: true } })]);
  if (!u?.saleAgentId || u.saleAgentId !== l?.agentId) throw new ForbiddenException('Bạn không có quyền với tệp này.');
}

async function inboxGuard(_prisma: PrismaService, _auth: AuthedRequest['auth'], _id: string, action: 'read' | 'change' | 'upload', name?: string) {
  if (action === 'upload' && name && /\.(zip|rar|7z)$/i.test(name)) throw new BadRequestException('Tệp nén hãy dùng nút «Tải tệp nén .zip» để app giải nén.');
}

async function mayChange(prisma: PrismaService, auth: AuthedRequest['auth'], ownerType: string, ownerId: string): Promise<boolean> {
  const owner = OWNERS[ownerType]!;
  if (can(auth, ...[owner.perm].flat())) return true;
  if (owner.maker && (await owner.maker(prisma, ownerId)) === auth.sub) return true;
  const seat = owner.seat ? await owner.seat(prisma, ownerId) : null;
  return !!seat && auth.positions.includes(seat);
}

// Documents and drawings only: anything a browser or Windows would run is refused.
const EXTENSIONS = /\.(pdf|png|jpe?g|webp|heic|gif|docx?|xlsx?|pptx?|csv|txt|dwg|dxf|ifc|zip|rar|7z|xml)$/i;

class UploadDto {
  @IsIn(Object.keys(OWNERS)) ownerType!: string;
  @IsString() @Length(1, 100) ownerId!: string;
  /** A new version of this document. */
  @IsOptional() @IsUUID() documentId?: string;
  /** The folder path of a file dropped as part of a folder: a hint for sorting it out of the inbox. */
  @IsOptional() @IsString() @Length(0, 500) hint?: string;
}

const SELECT = {
  id: true, documentId: true, version: true, name: true, mime: true, size: true, createdAt: true, ownerType: true, ownerId: true,
  uploadedBy: { select: { id: true, fullName: true, employeeCode: true } },
} as const;

@Controller('files')
@UseGuards(AccessTokenGuard)
export class FilesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    if (!q.ownerType || !OWNERS[q.ownerType] || !q.ownerId) throw new BadRequestException('Thiếu nơi gắn tệp.');
    await mayRead(this.prisma, req.auth, q.ownerType, q.ownerId);
    const where = { ownerType: q.ownerType, ownerId: q.ownerId, latest: true, deletedAt: null };
    return paged(this.prisma.storedFile.findMany({ where, select: SELECT, ...pageArgs(q, ['createdAt', 'name'], 'createdAt:desc') }), this.prisma.storedFile.count({ where }));
  }

  @Get(':id/versions')
  async versions(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const file = await this.find(id);
    await mayRead(this.prisma, req.auth, file.ownerType, file.ownerId);
    return this.prisma.storedFile.findMany({ where: { documentId: file.documentId }, select: SELECT, orderBy: { version: 'desc' } });
  }

  /** Anyone signed in reads catalogue and plan files; an owner with `view` (contracts, records) needs that right. */
  @Get(':id/download')
  async download(@Param('id', ParseUUIDPipe) id: string, @Query('inline') inline: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const file = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!file || file.deletedAt) throw new NotFoundException('Không tìm thấy tệp.');
    await mayRead(this.prisma, req.auth, file.ownerType, file.ownerId);
    if (file.ownerType === DOSSIER_OWNER && uuid(file.ownerId) && (await isPrivateFolder(this.prisma, file.ownerId))) markSensitive(req);
    // Open before any header goes out: a row whose bytes are gone must answer 404, not a cut connection
    // that the web proxy turns into «Internal Server Error».
    const stream = await openFile(file.storageKey).catch(() => {
      throw new NotFoundException('Tệp gốc không còn trên máy chủ, cần nạp lại.');
    });
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Length', String(file.size));
    // Shown beside the fields read from it (TL-03); only PDFs and pictures, which a browser renders without running anything.
    const show = inline === '1' && /^(application\/pdf|image\/(png|jpeg|webp|gif))$/.test(file.mime);
    res.setHeader('Content-Disposition', `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    stream.on('error', () => res.destroy()).pipe(res);
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_MODEL_BYTES } }))
  async upload(@UploadedFile() upload: Express.Multer.File | undefined, @Body(body(UploadDto)) dto: UploadDto, @Req() req: AuthedRequest) {
    if (!upload) throw new BadRequestException('Chưa chọn tệp.');
    if (upload.size > MAX_BYTES && dto.ownerType !== 'designrev') throw new BadRequestException('Tệp lớn hơn 25 MB.');
    const owner = OWNERS[dto.ownerType]!;
    if (!(await mayChange(this.prisma, req.auth, dto.ownerType, dto.ownerId))) throw new ForbiddenException('Bạn không có quyền đính kèm tệp ở đây.');
    if (!(await owner.exists(this.prisma, dto.ownerId))) throw new NotFoundException('Không tìm thấy nơi gắn tệp.');
    // Browsers send UTF-8 names that multer reads as latin1.
    const name = Buffer.from(upload.originalname, 'latin1').toString('utf8').replace(/[/\\]/g, '_').slice(0, 250);
    if (!EXTENSIONS.test(name)) throw new BadRequestException('Chỉ nhận tài liệu, ảnh, bản vẽ hoặc tệp nén.');
    await owner.guard?.(this.prisma, req.auth, dto.ownerId, 'upload', name);

    const previous = dto.documentId
      ? await this.prisma.storedFile.findFirst({ where: { documentId: dto.documentId, latest: true, deletedAt: null, ownerType: dto.ownerType, ownerId: dto.ownerId } })
      : null;
    if (dto.documentId && !previous) throw new NotFoundException('Không tìm thấy tài liệu để thêm phiên bản.');

    const id = randomUUID();
    const storageKey = randomUUID();
    await saveFile(storageKey, upload.buffer);
    const data = {
      id, storageKey, name, ownerType: dto.ownerType, ownerId: dto.ownerId,
      documentId: previous?.documentId ?? id, version: (previous?.version ?? 0) + 1,
      mime: upload.mimetype || 'application/octet-stream', size: upload.size,
      sha256: createHash('sha256').update(upload.buffer).digest('hex'), uploadedById: req.auth.sub,
    };
    const [, created] = await this.prisma.$transaction([
      this.prisma.storedFile.updateMany({ where: { documentId: data.documentId, latest: true }, data: { latest: false } }),
      this.prisma.storedFile.create({ data, select: SELECT }),
    ]);
    if (dto.ownerType === DOSSIER_OWNER) await enqueue(this.prisma, created, dto.hint ?? '');
    if (dto.ownerType === KHOI_OWNER) await holdInKhoi(this.prisma, created, dto.hint ?? '');
    return created;
  }

  /** Hides the document with every version; the bytes stay for the audit trail. */
  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const file = await this.find(id);
    if (!(await mayChange(this.prisma, req.auth, file.ownerType, file.ownerId))) throw new ForbiddenException('Bạn không có quyền xoá tệp ở đây.');
    await OWNERS[file.ownerType]?.guard?.(this.prisma, req.auth, file.ownerId, 'change');
    await this.prisma.storedFile.updateMany({ where: { documentId: file.documentId }, data: { deletedAt: new Date(), deletedById: req.auth.sub } });
    return { ok: true };
  }

  private async find(id: string) {
    const file = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!file || file.deletedAt) throw new NotFoundException('Không tìm thấy tệp.');
    return file;
  }
}
