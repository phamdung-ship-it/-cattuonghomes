import { addDays } from '../schedule/plan';

/**
 * Spec v3 SCR-P06-02 «Cảnh báo liên thông» and SCR-P06-04 «Chất lượng dữ liệu»: both are read from the legal registers
 * as they stand, never stored, so an alert disappears the moment its record is fixed.
 */
export interface WatchInput {
  periods: { id: string; title: string; periodKey: string; dueOn: string; status: string; submittedOn: string | null; files: number }[];
  records: { id: string; name: string; kind: string; number: string; issuedOn: string | null; expiresOn: string | null; revoked: boolean; files: number }[];
  authorities: { id: string; number: string; granteeName: string; validFrom: string; validTo: string | null; revokedOn: string | null; granteeLeft: boolean }[];
  cases: { id: string; code: string; title: string; stage: string; assessDue: string; planDue: string }[];
  deadlines: { id: string; caseId: string; caseCode: string; title: string; dueOn: string; done: boolean }[];
  reviews: { id: string; code: string; subject: string; status: string; dueOn: string }[];
  lawChanges: { id: string; title: string; number: string; status: string; createdOn: string }[];
  lawTasks: { id: string; content: string; lawTitle: string; dueOn: string; done: boolean }[];
  library: { id: string; number: string; title: string; verified: boolean; createdOn: string; sourceUrl: string; articles: number; validTo: string | null; replaced: boolean; reliability?: string }[];
  duties: { id: string; title: string; basis: string; approved: boolean; closed: boolean; checklist?: number }[];
  entities: { code: string; name: string; hasRep: boolean; repsLeft: string[] }[];
  activities: { id: string; code: string; title: string; kind: string; legalBasis: string; sensitive: boolean; verified: boolean; licenceUntil: string | null; retired: boolean; assessments: number }[];
  incidents: { id: string; code: string; description: string; status: string; detectedAt: string; agencyNotifiedAt: string | null }[];
  risks: { id: string; title: string; high: boolean; measure: string; open: boolean }[];
}

export type AlertLevel = 'RED' | 'YELLOW' | 'INFO';
export const ALERT_LEVEL: Record<AlertLevel, string> = { RED: 'Đỏ', YELLOW: 'Vàng', INFO: 'Thông tin' };

export const ALERT_RULES: Record<string, { label: string; source: string }> = {
  PERIOD_LATE: { label: 'Kỳ nghĩa vụ quá hạn chưa nộp', source: 'Kỳ tuân thủ' },
  PERIOD_SOON: { label: 'Kỳ nghĩa vụ sắp đến hạn', source: 'Kỳ tuân thủ' },
  PERIOD_RETURNED: { label: 'Hồ sơ bị trả lại, chưa nộp bổ sung', source: 'Kỳ tuân thủ' },
  PERIOD_UNCHECKED: { label: 'Hồ sơ đã nộp, Pháp chế chưa kiểm tra', source: 'Kỳ tuân thủ' },
  RECORD_EXPIRED: { label: 'Giấy phép đã hết hạn', source: 'Giấy phép & điều kiện' },
  RECORD_EXPIRING: { label: 'Giấy phép sắp hết hạn', source: 'Giấy phép & điều kiện' },
  AUTHORITY_EXPIRING: { label: 'Ủy quyền sắp hết hạn', source: 'Ủy quyền & người ký' },
  CASE_DEADLINE_LATE: { label: 'Mốc tố tụng đã qua', source: 'Vụ việc' },
  CASE_DEADLINE_SOON: { label: 'Mốc tố tụng sắp đến', source: 'Vụ việc' },
  CASE_STEP_LATE: { label: 'Vụ việc chậm đánh giá hoặc phương án', source: 'Vụ việc' },
  REVIEW_LATE: { label: 'Thẩm định hợp đồng quá hạn', source: 'Thẩm định hợp đồng' },
  LAW_UNREVIEWED: { label: 'Văn bản mới chưa đánh giá tác động', source: 'Văn bản mới phát hiện' },
  LAW_TASK_LATE: { label: 'Việc rà soát pháp luật quá hạn', source: 'Văn bản mới phát hiện' },
  LICENCE_EXPIRING: { label: 'Bản quyền phần mềm, dịch vụ AI sắp hết hạn', source: 'Dữ liệu cá nhân, phần mềm, AI' },
  LICENCE_EXPIRED: { label: 'Bản quyền phần mềm, dịch vụ AI đã hết hạn', source: 'Dữ liệu cá nhân, phần mềm, AI' },
  INCIDENT_UNREPORTED: { label: 'Sự cố dữ liệu cá nhân chưa báo cơ quan', source: 'Dữ liệu cá nhân, phần mềm, AI' },
  RISK_NO_MEASURE: { label: 'Rủi ro pháp lý cao chưa có biện pháp', source: 'Thẻ rủi ro pháp lý' },
};

export interface Alert { key: string; rule: string; level: AlertLevel; title: string; detail: string; dueOn: string | null; link: string; refKind: string | null; refId: string }

/** Days of warning before a licence, authority or software licence ends. */
export const EXPIRY_NOTICE = 30;
/** A procedural limit or a duty period this close is yellow. */
export const NEAR_DAYS = 7;
/** A filed period Pháp chế has not looked at after this many days. */
export const CHECK_DAYS = 3;
/** Luật Bảo vệ dữ liệu cá nhân: a breach is reported to the authority within 72 hours of finding it. */
export const BREACH_HOURS = 72;

const vn = (d: string) => d.split('-').reverse().join('/');

export function alerts(i: WatchInput, t: string, now: Date): Alert[] {
  const out: Alert[] = [];
  const add = (rule: string, level: AlertLevel, refId: string, title: string, detail: string, dueOn: string | null, link: string, refKind: string | null = null) =>
    out.push({ key: `${rule}:${refId}`, rule, level, title, detail, dueOn, link, refKind, refId });
  const soon = addDays(t, NEAR_DAYS), notice = addDays(t, EXPIRY_NOTICE);

  for (const p of i.periods) {
    const link = `/ky-tuan-thu?id=${p.id}`, name = `${p.title} – kỳ ${p.periodKey}`;
    if ((p.status === 'OPEN' || p.status === 'NEEDS_INFO') && p.dueOn < t) add('PERIOD_LATE', 'RED', p.id, name, `Hạn ${vn(p.dueOn)}`, p.dueOn, link, 'PERIOD');
    else if (p.status === 'NEEDS_INFO') add('PERIOD_RETURNED', 'YELLOW', p.id, name, `Hạn ${vn(p.dueOn)}`, p.dueOn, link, 'PERIOD');
    else if (p.status === 'OPEN' && p.dueOn <= soon) add('PERIOD_SOON', 'YELLOW', p.id, name, `Hạn ${vn(p.dueOn)}`, p.dueOn, link, 'PERIOD');
    else if ((p.status === 'SUBMITTED' || p.status === 'CHECKING') && p.submittedOn && addDays(p.submittedOn, CHECK_DAYS) < t) add('PERIOD_UNCHECKED', 'YELLOW', p.id, name, `Nộp ${vn(p.submittedOn)}`, p.submittedOn, link, 'PERIOD');
  }
  for (const r of i.records) {
    if (r.revoked || !r.expiresOn) continue;
    if (r.expiresOn < t) add('RECORD_EXPIRED', 'RED', r.id, r.name, `Hết hạn ${vn(r.expiresOn)}`, r.expiresOn, '/giay-phep', 'RECORD');
    else if (r.expiresOn <= notice) add('RECORD_EXPIRING', 'YELLOW', r.id, r.name, `Hết hạn ${vn(r.expiresOn)}`, r.expiresOn, '/giay-phep', 'RECORD');
  }
  for (const a of i.authorities) {
    if (a.revokedOn || !a.validTo || a.validFrom > t || a.validTo < t || a.validTo > notice) continue;
    add('AUTHORITY_EXPIRING', 'YELLOW', a.id, `Ủy quyền số ${a.number} – ${a.granteeName}`, `Hết hạn ${vn(a.validTo)}`, a.validTo, `/uy-quyen-nguoi-ky?id=${a.id}`);
  }
  for (const d of i.deadlines) {
    if (d.done) continue;
    const link = `/tranh-chap?id=${d.caseId}`;
    if (d.dueOn < t) add('CASE_DEADLINE_LATE', 'RED', d.id, `${d.caseCode} – ${d.title}`, `Hạn ${vn(d.dueOn)}`, d.dueOn, link, 'CASE');
    else if (d.dueOn <= soon) add('CASE_DEADLINE_SOON', 'YELLOW', d.id, `${d.caseCode} – ${d.title}`, `Hạn ${vn(d.dueOn)}`, d.dueOn, link, 'CASE');
  }
  for (const c of i.cases) {
    const due = c.stage === 'RECEIVED' ? c.assessDue : c.stage === 'ASSESSED' ? c.planDue : null;
    if (due && due < t) add('CASE_STEP_LATE', 'RED', c.id, `${c.code} – ${c.title}`, `${c.stage === 'RECEIVED' ? 'Đánh giá ban đầu' : 'Phương án'} hạn ${vn(due)}`, due, `/tranh-chap?id=${c.id}`, 'CASE');
  }
  for (const r of i.reviews) {
    if (r.status === 'OPEN' && r.dueOn < t) add('REVIEW_LATE', 'RED', r.id, `${r.code} – ${r.subject}`, `Hạn ${vn(r.dueOn)}`, r.dueOn, `/ra-soat-phap-ly?id=${r.id}`, 'REVIEW');
  }
  for (const l of i.lawChanges) {
    if (l.status !== 'NEW') continue;
    const late = addDays(l.createdOn, NEAR_DAYS) < t;
    add('LAW_UNREVIEWED', late ? 'YELLOW' : 'INFO', l.id, [l.number, l.title].filter(Boolean).join(' – '), `Ghi nhận ${vn(l.createdOn)}`, null, '/phap-luat-moi');
  }
  for (const k of i.lawTasks) {
    if (!k.done && k.dueOn < t) add('LAW_TASK_LATE', 'RED', k.id, k.content, `${k.lawTitle} · hạn ${vn(k.dueOn)}`, k.dueOn, '/phap-luat-moi');
  }
  for (const a of i.activities) {
    if (a.retired || !a.licenceUntil) continue;
    const link = `/du-lieu-ca-nhan?id=${a.id}`;
    if (a.licenceUntil < t) add('LICENCE_EXPIRED', 'RED', a.id, `${a.code} – ${a.title}`, `Hết hạn ${vn(a.licenceUntil)}`, a.licenceUntil, link);
    else if (a.licenceUntil <= notice) add('LICENCE_EXPIRING', 'YELLOW', a.id, `${a.code} – ${a.title}`, `Hết hạn ${vn(a.licenceUntil)}`, a.licenceUntil, link);
  }
  for (const x of i.incidents) {
    if (x.status === 'CLOSED' || x.agencyNotifiedAt) continue;
    const hours = (now.getTime() - Date.parse(x.detectedAt)) / 36e5;
    add('INCIDENT_UNREPORTED', hours > BREACH_HOURS ? 'RED' : 'YELLOW', x.id, `${x.code} – ${x.description}`.slice(0, 200), hours > BREACH_HOURS ? `Quá ${BREACH_HOURS} giờ từ khi phát hiện` : `Còn ${Math.max(0, Math.floor(BREACH_HOURS - hours))} giờ để báo`, null, `/du-lieu-ca-nhan?tab=su-co&id=${x.id}`);
  }
  for (const r of i.risks) {
    if (r.open && r.high && !r.measure.trim()) add('RISK_NO_MEASURE', 'RED', r.id, r.title, 'Chưa có biện pháp xử lý', null, `/the-rui-ro?id=${r.id}`);
  }
  const rank: Record<AlertLevel, number> = { RED: 0, YELLOW: 1, INFO: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
}

// Labels as the Khối's «Chất lượng dữ liệu» words them, so the two apps name a gap the same way.
export const QUALITY_CHECKS: Record<string, { label: string; source: string }> = {
  LAW_UNVERIFIED: { label: 'VBPL chờ xác minh', source: 'Tra cứu pháp luật' },
  LAW_UNVERIFIED_LONG: { label: 'Chưa xác minh quá hạn', source: 'Tra cứu pháp luật' },
  LAW_NO_SOURCE: { label: 'VBPL thiếu tệp gốc / đường dẫn chính thức', source: 'Tra cứu pháp luật' },
  LAW_NO_TEXT: { label: 'Văn bản chưa có toàn văn', source: 'Tra cứu pháp luật' },
  LAW_ENDED_NO_REPLACEMENT: { label: 'Văn bản hết hiệu lực chưa có liên kết thay thế', source: 'Tra cứu pháp luật' },
  LAW_DUPLICATE_NUMBER: { label: 'VBPL trùng số hiệu', source: 'Tra cứu pháp luật' },
  LAW_SECONDARY: { label: 'VBPL từ nguồn thứ cấp', source: 'Tra cứu pháp luật' },
  LAW_INFERRED: { label: 'Dữ liệu suy luận / OCR chưa duyệt', source: 'Tra cứu pháp luật' },
  DUTY_NO_BASIS: { label: 'Nghĩa vụ thiếu căn cứ', source: 'Nghĩa vụ tuân thủ' },
  DUTY_PENDING: { label: 'Nghĩa vụ chưa được duyệt', source: 'Nghĩa vụ tuân thủ' },
  DUTY_NO_CHECKLIST: { label: 'Nghĩa vụ thiếu checklist bằng chứng', source: 'Nghĩa vụ tuân thủ' },
  PERIOD_NO_FILE: { label: 'Kỳ đã chấp nhận không có tệp minh chứng', source: 'Kỳ tuân thủ' },
  RECORD_NO_FILE: { label: 'Giấy phép thiếu tệp gốc', source: 'Giấy phép & điều kiện' },
  RECORD_NO_NUMBER: { label: 'Giấy phép thiếu số hoặc ngày cấp', source: 'Giấy phép & điều kiện' },
  ENTITY_NO_REP: { label: 'Pháp nhân chưa có người đại diện theo pháp luật', source: 'Pháp nhân' },
  REP_LEFT: { label: 'Người đại diện đã nghỉ việc', source: 'Pháp nhân' },
  AUTHORITY_LEFT: { label: 'Người đã nghỉ còn ủy quyền', source: 'Ủy quyền & người ký' },
  DATA_UNVERIFIED: { label: 'Hoạt động xử lý dữ liệu chưa xác minh', source: 'Dữ liệu cá nhân, phần mềm, AI' },
  DATA_NO_BASIS: { label: 'Xử lý dữ liệu cá nhân thiếu cơ sở xử lý', source: 'Dữ liệu cá nhân, phần mềm, AI' },
  DATA_NO_ASSESSMENT: { label: 'Dữ liệu nhạy cảm chưa có đánh giá tác động', source: 'Dữ liệu cá nhân, phần mềm, AI' },
};

export interface QualityRow { key: string; check: string; title: string; detail: string; link: string }

/** Unverified for this long counts as overdue (One's TS-PC-CHO-XAC-MINH-NGAY). */
export const VERIFY_DAYS = 30;
const LICENCE_KINDS = new Set(['LICENSE', 'CERTIFICATE', 'REGISTRATION']);
const PERSONAL = new Set(['PERSONAL_DATA', 'TRANSFER_ABROAD']);

export function quality(i: WatchInput, t: string): QualityRow[] {
  const out: QualityRow[] = [];
  const add = (check: string, id: string, title: string, detail: string, link: string) => out.push({ key: `${check}:${id}`, check, title, detail, link });
  const numbers = new Map<string, number>();
  for (const d of i.library) if (d.number.trim()) numbers.set(d.number.trim().toUpperCase(), (numbers.get(d.number.trim().toUpperCase()) ?? 0) + 1);
  for (const d of i.library) {
    if ((numbers.get(d.number.trim().toUpperCase()) ?? 0) > 1) add('LAW_DUPLICATE_NUMBER', d.id, `${d.number} – ${d.title}`, 'Cùng số hiệu với văn bản khác trong kho', `/tra-cuu-phap-luat/${d.id}`);
    const link = `/tra-cuu-phap-luat/${d.id}`, name = `${d.number} – ${d.title}`;
    if (!d.verified) add(addDays(d.createdOn, VERIFY_DAYS) < t ? 'LAW_UNVERIFIED_LONG' : 'LAW_UNVERIFIED', d.id, name, `Nhập ${vn(d.createdOn)}`, link);
    if (!d.sourceUrl.trim()) add('LAW_NO_SOURCE', d.id, name, 'Chưa có đường dẫn Công báo hoặc cổng chính thức', link);
    if (!d.articles) add('LAW_NO_TEXT', d.id, name, 'Chưa dán toàn văn', link);
    if (d.validTo && d.validTo <= t && !d.replaced) add('LAW_ENDED_NO_REPLACEMENT', d.id, name, `Hết hiệu lực ${vn(d.validTo)}`, link);
    // CTG One: a secondary source needs checking against the official copy even once verified; machine or AI reading only until verified.
    if (d.reliability === 'SECONDARY') add('LAW_SECONDARY', d.id, name, 'Dữ liệu từ nguồn thứ cấp, cần đối chiếu nguồn chính thức', link);
    if ((d.reliability === 'MACHINE' || d.reliability === 'AI') && !d.verified) add('LAW_INFERRED', d.id, name, d.reliability === 'AI' ? 'Jessica suy luận, chưa được duyệt' : 'Máy đọc, chưa được duyệt', link);
  }
  for (const d of i.duties) {
    if (d.closed) continue;
    if (!d.basis.trim()) add('DUTY_NO_BASIS', d.id, d.title, 'Chưa ghi căn cứ pháp lý', `/ho-so-phap-ly?duty=${d.id}`);
    if (!d.approved) add('DUTY_PENDING', d.id, d.title, 'Chưa mở kỳ, chưa nhắc hạn', `/ho-so-phap-ly?duty=${d.id}`);
    if (d.approved && d.checklist === 0) add('DUTY_NO_CHECKLIST', d.id, d.title, 'Kỳ chỉ cần một lần nộp, không kiểm từng thành phần', `/ho-so-phap-ly?duty=${d.id}`);
  }
  for (const p of i.periods) {
    if (p.status === 'ACCEPTED' && !p.files) add('PERIOD_NO_FILE', p.id, `${p.title} – kỳ ${p.periodKey}`, 'Chỉ có số biên nhận', `/ky-tuan-thu?id=${p.id}`);
  }
  for (const r of i.records) {
    if (r.revoked) continue;
    if (!r.files) add('RECORD_NO_FILE', r.id, r.name, 'Chưa tải bản scan', '/giay-phep');
    if (LICENCE_KINDS.has(r.kind) && (!r.number.trim() || !r.issuedOn)) add('RECORD_NO_NUMBER', r.id, r.name, !r.number.trim() ? 'Thiếu số' : 'Thiếu ngày cấp', '/giay-phep');
  }
  for (const e of i.entities) {
    const link = `/phap-nhan/${encodeURIComponent(e.code)}`;
    if (!e.hasRep) add('ENTITY_NO_REP', e.code, e.name, 'Hồ sơ pháp nhân chưa ghi người đại diện', link);
    for (const n of e.repsLeft) add('REP_LEFT', `${e.code}:${n}`, e.name, n, link);
  }
  for (const a of i.authorities) {
    if (a.granteeLeft && !a.revokedOn && (!a.validTo || a.validTo >= t)) add('AUTHORITY_LEFT', a.id, `Ủy quyền số ${a.number}`, a.granteeName, `/uy-quyen-nguoi-ky?id=${a.id}`);
  }
  for (const a of i.activities) {
    if (a.retired) continue;
    const link = `/du-lieu-ca-nhan?id=${a.id}`, name = `${a.code} – ${a.title}`;
    if (!a.verified) add('DATA_UNVERIFIED', a.id, name, 'Chưa có người thứ hai xác minh', link);
    if (PERSONAL.has(a.kind) && !a.legalBasis.trim()) add('DATA_NO_BASIS', a.id, name, 'Chưa ghi cơ sở xử lý', link);
    if (a.sensitive && !a.assessments) add('DATA_NO_ASSESSMENT', a.id, name, 'Có dữ liệu nhạy cảm', link);
  }
  return out;
}
