import type { PrismaService } from '../prisma.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { AREAS } from './duties';
import { validityOn } from './laws';

/** A count split as the customer's dashboard shows it: verified, and still waiting for a second person. */
export interface Split { da: number; cho: number }
export interface Kpi extends Split { code: string; name: string; note: string | null; how: string; linkDa: string; linkCho: string }
export interface Figures {
  laws: Split; newLaws: Split; compliance: Split & { rate: number | null; failed: number }; risks: Split; licences: Split; impacts: Split;
}

const CLOSED = ['ACCEPTED', 'FAILED', 'EXEMPT'];
const LICENCE_NOTICE = 60;
const MAJOR = ['HIGH', 'CRITICAL'];

const split = <T>(rows: T[], verified: (r: T) => boolean): Split => ({ da: rows.filter(verified).length, cho: rows.filter((r) => !verified(r)).length });
const inRange = (d: Date | null | undefined, from: string, to: string) => !!d && d.toISOString().slice(0, 10) >= from && d.toISOString().slice(0, 10) <= to;

/** Rate of periods concluded complied over those concluded either way; null when none concluded. */
export function complianceRate(accepted: number, failed: number): number | null {
  return accepted + failed ? Math.round((accepted / (accepted + failed)) * 100) : null;
}

/** Everything the dashboard and the report read, for one entity (or the whole Khối) and one period, as of `today`. */
export async function executiveData(db: PrismaService, entity: string | null, from: string, to: string, today: string) {
  const ent = (code: string | null | undefined) => !entity || code === entity;
  const [periods, records, conditions, cases, cards, changes, impacts, authorities, laws, projects, entities] = await Promise.all([
    db.compliancePeriod.findMany({ select: { status: true, dueOn: true, submittedOn: true, reviewedAt: true, task: { select: { approvedAt: true, entityCode: true, area: true } } } }),
    db.legalRecord.findMany({ where: { revoked: false }, select: { entityCode: true, expiresOn: true, verifiedAt: true } }),
    db.legalCondition.findMany({ select: { status: true, recordId: true } }),
    db.legalCase.findMany({ where: { stage: { not: 'CLOSED' } }, select: { projectCode: true, assessedAt: true } }),
    db.legalRiskCard.findMany({ select: { status: true, level: true, entityCode: true } }),
    db.lawChange.findMany({ where: { source: 'GAZETTE' }, select: { review: true, fetchedAt: true } }),
    db.legalImpact.findMany({ select: { id: true, code: true, title: true, status: true, createdAt: true, confirmedAt: true, effectiveOn: true } }),
    db.signingAuthority.findMany({ where: { revokedOn: null }, select: { entityCode: true, validFrom: true, validTo: true, verifiedAt: true } }),
    db.lawDocument.findMany({ select: { validFrom: true, validTo: true, verifiedAt: true } }),
    db.project.findMany({ select: { code: true, investorCode: true } }),
    db.legalEntity.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true } }),
  ]);
  const recordEntity = new Map((await db.legalRecord.findMany({ select: { id: true, entityCode: true } })).map((r) => [r.id, r.entityCode]));
  const investor = new Map(projects.map((p) => [p.code, p.investorCode]));
  const soon = addDays(today, 30), notice = addDays(today, LICENCE_NOTICE);
  const due = (p: (typeof periods)[number]) => day(p.dueOn)!;
  const myPeriods = periods.filter((p) => ent(p.task.entityCode));
  const open = myPeriods.filter((p) => !CLOSED.includes(p.status));
  const dueSoon = open.filter((p) => due(p) >= today && due(p) <= soon);
  const overdue = open.filter((p) => due(p) < today && !['SUBMITTED', 'CHECKING'].includes(p.status));
  const accepted = myPeriods.filter((p) => p.status === 'ACCEPTED' && inRange(p.reviewedAt, from, to));
  const failed = myPeriods.filter((p) => p.status === 'FAILED' && inRange(p.reviewedAt, from, to));
  const received = myPeriods.filter((p) => ['SUBMITTED', 'CHECKING'].includes(p.status) && inRange(p.submittedOn, from, to));
  const licences = records.filter((r) => ent(r.entityCode) && r.expiresOn && day(r.expiresOn)! <= notice);
  const conds = conditions.filter((c) => ent(recordEntity.get(c.recordId)));
  const openCases = cases.filter((c) => ent(investor.get(c.projectCode ?? '') ?? null));
  const myCards = cards.filter((c) => ent(c.entityCode));
  const major = myCards.filter((c) => ['CONFIRMED', 'IN_PROGRESS'].includes(c.status) && MAJOR.includes(c.level ?? ''));
  const proposed = myCards.filter((c) => c.status === 'PROPOSED');
  const fetched = changes.filter((c) => inRange(c.fetchedAt, from, to));
  const periodImpacts = impacts.filter((i) => inRange(i.createdAt, from, to));
  const inForce = authorities.filter((a) => ent(a.entityCode) && day(a.validFrom)! <= today && (!a.validTo || day(a.validTo)! >= today));
  const lawsInForce = laws.filter((l) => validityOn({ validFrom: day(l.validFrom), validTo: day(l.validTo) }, to) === 'IN_FORCE');
  const q = entity ? `&entity=${entity}` : '';
  const k = `&from=${from}&to=${to}`;
  const figures: Figures = {
    laws: split(lawsInForce, (l) => !!l.verifiedAt),
    newLaws: { da: fetched.filter((c) => c.review === 'ACCEPTED').length, cho: fetched.filter((c) => c.review === 'PENDING').length },
    compliance: { da: accepted.length, cho: received.length, rate: complianceRate(accepted.length, failed.length), failed: failed.length },
    risks: { da: major.length, cho: proposed.length },
    licences: split(licences, (r) => !!r.verifiedAt),
    impacts: { da: periodImpacts.filter((i) => i.status === 'CONFIRMED').length, cho: periodImpacts.filter((i) => ['DRAFT', 'SUBMITTED'].includes(i.status)).length },
  };
  const kpis: Kpi[] = [
    { code: 'DUE_SOON', name: 'Nghĩa vụ sắp đến hạn (≤ 30 ngày)', ...split(dueSoon, (p) => !!p.task.approvedAt), note: null, how: 'Kỳ chưa tuân thủ, chưa miễn, hạn từ hôm nay đến 30 ngày tới. «Đã xác minh» là nghĩa vụ đã được duyệt kích hoạt.', linkDa: `/ky-tuan-thu?view=soon&verified=yes${q}`, linkCho: `/ky-tuan-thu?view=soon&verified=no${q}` },
    { code: 'OVERDUE', name: 'Kỳ nghĩa vụ quá hạn', ...split(overdue, (p) => !!p.task.approvedAt), note: null, how: 'Hạn đã qua, chưa nộp hoặc bị trả lại. Phần chờ xác minh thuộc nghĩa vụ chưa duyệt, không phải vi phạm đã kết luận.', linkDa: `/ky-tuan-thu?view=late&verified=yes${q}`, linkCho: `/ky-tuan-thu?view=late&verified=no${q}` },
    { code: 'COMPLIED', name: 'Kỳ đã kết luận tuân thủ (trong kỳ)', da: accepted.length, cho: received.length, note: figures.compliance.rate === null ? null : `Tỷ lệ tuân thủ đã kết luận: ${figures.compliance.rate}% · Chưa đạt: ${failed.length}`, how: '«Đã xác minh» là kỳ có người xác nhận Đã tuân thủ. «Chờ xác minh» là đã nhận hồ sơ, chưa kết luận: có tệp chưa phải đã tuân thủ.', linkDa: `/ky-tuan-thu?status=ACCEPTED${k}${q}`, linkCho: `/ky-tuan-thu?status=SUBMITTED${k}${q}` },
    { code: 'LICENCES', name: 'Giấy phép sắp hết hạn / hết hạn', ...figures.licences, note: null, how: `Giấy phép còn dùng, hết hạn trong ${LICENCE_NOTICE} ngày tới hoặc đã quá hạn; tách đã xác minh và chờ xác minh.`, linkDa: `/giay-phep?expiry=soon&verified=yes${q}`, linkCho: `/giay-phep?expiry=soon&verified=no${q}` },
    { code: 'CONDITIONS', name: 'Điều kiện kinh doanh không đáp ứng', da: conds.filter((c) => ['NOT_MET', 'EVIDENCE_EXPIRED'].includes(c.status)).length, cho: conds.filter((c) => c.status === 'UNASSESSED').length, note: null, how: '«Đã xác minh» là kết luận Không đáp ứng hoặc Hết hạn chứng cứ. «Chờ xác minh» là chưa đánh giá: có tệp chưa phải đáp ứng.', linkDa: `/giay-phep?condition=NOT_MET${q}`, linkCho: `/giay-phep?condition=UNASSESSED${q}` },
    { code: 'CASES', name: 'Vụ việc đang mở', ...split(openCases, (c) => !!c.assessedAt), note: null, how: 'Vụ việc chưa kết thúc; tách theo đánh giá ban đầu đã chốt hay chưa.', linkDa: `/tranh-chap?open=1&assessed=yes${q}`, linkCho: `/tranh-chap?open=1&assessed=no${q}` },
    { code: 'RISKS', name: 'Rủi ro trọng yếu', ...figures.risks, note: null, how: '«Đã xác minh» là thẻ mức Cao, Nghiêm trọng đã xác nhận. Thẻ Đề xuất không tính vào rủi ro trọng yếu.', linkDa: `/the-rui-ro?status=CONFIRMED&level=HIGH,CRITICAL${q}`, linkCho: `/the-rui-ro?status=PROPOSED${q}` },
    { code: 'NEW_LAWS', name: 'Văn bản pháp luật mới (trong kỳ)', ...figures.newLaws, note: null, how: 'Văn bản thu về từ Công báo trong kỳ: đã kiểm duyệt vào kho, còn chờ kiểm.', linkDa: '/phap-luat-moi?review=ACCEPTED', linkCho: '/phap-luat-moi' },
    { code: 'IMPACTS', name: 'Cảnh báo tác động (trong kỳ)', ...figures.impacts, note: null, how: 'Đánh giá tác động khi văn bản đổi: đã được Trưởng phòng xác nhận, đang lập hoặc chờ xác nhận.', linkDa: '/canh-bao-lien-thong?tab=impact&status=CONFIRMED', linkCho: '/canh-bao-lien-thong?tab=impact&status=SUBMITTED' },
    { code: 'AUTHORITIES', name: 'Ủy quyền ký đang hiệu lực', ...split(inForce, (a) => !!a.verifiedAt), note: null, how: 'Ủy quyền, phân quyền ký còn hiệu lực hôm nay: đã xác minh, đang chờ xác minh.', linkDa: `/uy-quyen-nguoi-ky?state=IN_FORCE&verified=yes${q}`, linkCho: `/uy-quyen-nguoi-ky?verified=no${q}` },
  ];
  const byEntity = entities.filter((e) => ent(e.code)).map((e) => {
    const lic = records.filter((r) => r.entityCode === e.code && r.expiresOn && day(r.expiresOn)! <= notice);
    const cd = conditions.filter((c) => recordEntity.get(c.recordId) === e.code);
    const rc = cards.filter((c) => c.entityCode === e.code);
    return {
      code: e.code, name: e.name,
      licences: split(lic, (r) => !!r.verifiedAt),
      cases: cases.filter((c) => investor.get(c.projectCode ?? '') === e.code).length,
      conditions: { da: cd.filter((c) => ['NOT_MET', 'EVIDENCE_EXPIRED'].includes(c.status)).length, cho: cd.filter((c) => c.status === 'UNASSESSED').length },
      risks: { da: rc.filter((c) => ['CONFIRMED', 'IN_PROGRESS'].includes(c.status) && MAJOR.includes(c.level ?? '')).length, cho: rc.filter((c) => c.status === 'PROPOSED').length },
    };
  });
  const areaKey = (p: (typeof periods)[number]) => `${p.task.entityCode ?? ''}|${p.task.area}`;
  const byArea = new Map<string, { entity: string; area: string; areaLabel: string; dueSoon: number; overdue: number; received: number; complied: number; failed: number }>();
  for (const p of myPeriods.filter((x) => x.task.approvedAt)) {
    const key = areaKey(p);
    const row = byArea.get(key) ?? { entity: p.task.entityCode ?? 'Cả Khối', area: p.task.area, areaLabel: AREAS[p.task.area] ?? p.task.area, dueSoon: 0, overdue: 0, received: 0, complied: 0, failed: 0 };
    if (!CLOSED.includes(p.status) && due(p) >= today && due(p) <= soon) row.dueSoon++;
    if (!CLOSED.includes(p.status) && due(p) < today && !['SUBMITTED', 'CHECKING'].includes(p.status)) row.overdue++;
    if (['SUBMITTED', 'CHECKING'].includes(p.status)) row.received++;
    if (p.status === 'ACCEPTED') row.complied++;
    if (p.status === 'FAILED') row.failed++;
    byArea.set(key, row);
  }
  const confirmed = impacts.filter((i) => i.status === 'CONFIRMED').sort((a, b) => (b.confirmedAt?.getTime() ?? 0) - (a.confirmedAt?.getTime() ?? 0)).slice(0, 10);
  const items = await db.legalImpactItem.findMany({ where: { impactId: { in: confirmed.map((i) => i.id) }, status: { not: 'SKIPPED' } }, select: { impactId: true, priority: true } });
  return {
    figures, kpis, byEntity, entities,
    byArea: [...byArea.values()].sort((a, b) => a.entity.localeCompare(b.entity) || a.areaLabel.localeCompare(b.areaLabel)),
    impacts: confirmed.map((i) => ({ id: i.id, code: i.code, title: i.title, confirmedAt: i.confirmedAt, items: items.filter((x) => x.impactId === i.id).length, high: items.filter((x) => x.impactId === i.id && ['HIGH', 'URGENT'].includes(x.priority)).length })),
  };
}

export const REPORT_KIND: Record<string, string> = { PERIODIC: 'Định kỳ', ADHOC: 'Đột xuất' };
export const REPORT_STATUS: Record<string, string> = { DRAFT: 'Bản nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', RETURNED: 'Bị trả lại' };
export const REPORT_SECTIONS: [string, string][] = [['lawChanges', 'Thay đổi pháp luật trong kỳ'], ['compliance', 'Tình hình tuân thủ'], ['risks', 'Rủi ro trọng yếu'], ['recommendations', 'Kiến nghị']];
export const FIGURE_ROWS: [keyof Figures, string][] = [['laws', 'VBPL có hiệu lực trong kỳ'], ['newLaws', 'Văn bản mới thu về'], ['compliance', 'Kỳ nghĩa vụ đã tuân thủ'], ['risks', 'Rủi ro trọng yếu'], ['licences', 'Giấy phép sắp / hết hạn'], ['impacts', 'Cảnh báo tác động']];
