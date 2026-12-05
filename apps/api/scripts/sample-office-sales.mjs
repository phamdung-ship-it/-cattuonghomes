// Sample data for Bán hàng, Pháp chế and Kiểm soát nội bộ (after `npm run accounts:trial`), made through the API as the
// trial accounts would, so every approval and gate is the app's own. Sales go on «Dự án mẫu» (99). Each part is
// skipped when its data is already there, so the script can run again.
//
//   node scripts/sample-office-sales.mjs <API base URL>      e.g. http://localhost:3040
import ExcelJS from 'exceljs';

const BASE = (process.argv[2] ?? 'http://localhost:3040').replace(/\/$/, '');
const PASSWORD = process.env.TRIAL_PASSWORD;
const P = '99';

const vnDay = (d = new Date()) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const TODAY = vnDay();
const day = (n) => vnDay(new Date(Date.now() + n * 86_400_000));
const YEAR = Number(TODAY.slice(0, 4));

async function login(username) {
  const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status} ${await r.text()}`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const call = async (method, path, body) => {
    const form = body instanceof FormData;
    const res = await fetch(`${BASE}${path}`, { method, headers: { cookie, ...(body && !form && { 'content-type': 'application/json' }) }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${username} ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  call.username = username;
  return call;
}

const S = {
  'HOME-BOD-01': await login('bod.giamdoc'),
  'HOME-SAL-01': await login('kd.truongphong'),
  'HOME-SAL-02': await login('kd.giaodich'),
  'HOME-SAL-03': await login('kd.marketing'),
  'HOME-FIN-01': await login('tc.ketoantruong'),
  'HOME-FIN-02': await login('tc.thanhtoan'),
  'HOME-ADM-01': await login('hc.truongphong'),
  'HOME-ADM-02': await login('hc.phapche'),
  'HOME-ADM-03': await login('hc.nhansu'),
  'HOME-IC-01': await login('ks.noibo'),
  'HOME-PMO-01': await login('pmo.truongphong'),
  'HOME-PMO-03': await login('pmo.thietke'),
  'HOME-PMO-04': await login('pmo.qs'),
};
const boss = S['HOME-BOD-01'], salesHead = S['HOME-SAL-01'], dealer = S['HOME-SAL-02'], mkt = S['HOME-SAL-03'];
const chief = S['HOME-FIN-01'], clerk = S['HOME-FIN-02'], admin = S['HOME-ADM-01'], legal = S['HOME-ADM-02'], ic = S['HOME-IC-01'], qs = S['HOME-PMO-04'];

/** Walks a request through its steps, each approved by the trial account holding the step's seat. */
async function settle(id, note = 'Đồng ý') {
  for (let guard = 0; guard < 10; guard++) {
    let r;
    for (const s of Object.values(S)) { r = await s('GET', `/approvals/${id}`).catch(() => null); if (r) break; }
    if (!r || r.status !== 'PENDING') return r?.status;
    const seat = r.steps[r.currentStep].positionCode;
    if (!S[seat]) throw new Error(`no trial account for ${seat} on ${r.ruleCode}`);
    await S[seat]('POST', `/approvals/${id}/approve`, { note });
  }
}
/** The newest pending request of a rule sent by one account, for endpoints that do not return its id. */
const pendingOf = async (as, rule) => (await as('GET', `/approvals?box=mine&rule=${rule}&status=PENDING&sort=createdAt:desc`)).items[0]?.id;

// ---------------------------------------------------------------- Pháp chế: templates and clauses
const templates = (await legal('GET', '/legal/templates')).items ?? (await legal('GET', '/legal/templates'));
if (!templates.some((t) => t.name === 'Hợp đồng thi công xây dựng trọn gói')) {
  const T = [
    ['B', 'CONSTRUCTION', 'B-THICONG', 'Hợp đồng thi công xây dựng trọn gói', ['HOME-PMO-01', 'HOME-PMO-04']],
    ['B', 'CONSULTING', 'B-TUVAN', 'Hợp đồng tư vấn giám sát thi công', ['HOME-PMO-01', 'HOME-PMO-03', 'HOME-PMO-04']],
    ['B', 'SUPPLY', 'B-CUNGUNG', 'Hợp đồng cung cấp và lắp đặt thiết bị', ['HOME-PMO-04', 'HOME-PMO-07']],
    ['C', 'SERVICE', 'C-DICHVU', 'Hợp đồng dịch vụ vệ sinh, bảo vệ văn phòng', ['HOME-ADM-01', 'HOME-ADM-03']],
    ['D', 'LOAN', 'D-VAY', 'Hợp đồng tín dụng theo dự án', ['HOME-FIN-01']],
  ];
  const body = (name) => [
    `${name.toUpperCase()}`, 'Số: {{so_hop_dong}}', 'Dự án: {{du_an}} – Gói thầu: {{goi_thau}}',
    'Bên A: Công ty Cổ phần Tập đoàn Cát Tường – Khối Home', 'Bên B: {{nha_thau}}, đại diện {{dai_dien}}, mã số thuế {{ma_so_thue}}',
    'Điều 1. Giá trị hợp đồng: {{gia_tri}} đồng ({{loai_gia}}).', 'Điều 2. Tạm ứng {{tam_ung}}, thu hồi dần {{thu_hoi}} qua các lần thanh toán.',
    'Điều 3. Thanh toán: {{dieu_khoan_thanh_toan}}; giữ lại {{giu_lai}} đến hết thời gian bảo hành.',
    'Điều 4. Thời gian thực hiện: từ {{ngay_bat_dau}} đến {{ngay_ket_thuc}}.', 'Điều 5. Phạt chậm tiến độ: {{phat_cham}} giá trị phần việc chậm cho mỗi ngày, tối đa 12% giá trị hợp đồng.',
    'Điều 6. Bảo hành {{bao_hanh}} tháng kể từ ngày nghiệm thu bàn giao.', 'Điều 7. Tranh chấp được giải quyết bằng thương lượng; không thành thì đưa ra Tòa án nhân dân có thẩm quyền.',
  ].join('\n');
  for (const [group, kind, code, name, seats] of T) {
    const t = await legal('POST', '/legal/templates', { group, kind, name, body: body(name), seats, note: 'Ban hành theo Quy chế quản lý hợp đồng' });
    if (code === 'D-VAY') continue; // left as a draft, so the library shows one waiting to be issued
    const sent = await legal('POST', `/legal/templates/${t.id}/submit`);
    await settle(sent.approvalRequestId ?? (await pendingOf(legal, 'LEGAL_TEMPLATE')));
  }
  const clauses = [
    ['Phạt chậm tiến độ', 'Tiến độ', 'Bên B chịu phạt 0,05% giá trị phần việc chậm cho mỗi ngày chậm, tổng mức phạt không quá 12% giá trị hợp đồng.', ['B']],
    ['Bảo lãnh thực hiện hợp đồng', 'Bảo đảm', 'Bên B nộp bảo lãnh thực hiện hợp đồng bằng 10% giá trị hợp đồng, hiệu lực đến khi nghiệm thu bàn giao.', ['B']],
    ['Bất khả kháng', 'Chung', 'Sự kiện bất khả kháng gồm thiên tai, dịch bệnh, chiến tranh và quyết định của cơ quan nhà nước làm không thể thực hiện hợp đồng.', ['A', 'B', 'C', 'D']],
    ['Chậm thanh toán của bên mua', 'Thanh toán', 'Bên mua chậm thanh toán chịu lãi 0,05%/ngày trên số tiền chậm; quá 90 ngày bên bán có quyền đơn phương chấm dứt hợp đồng.', ['A']],
    ['Bảo mật thông tin', 'Chung', 'Các bên giữ bí mật thông tin của nhau trong thời hạn hợp đồng và 02 năm sau khi chấm dứt.', ['B', 'C']],
  ];
  for (const [title, topic, body, groups] of clauses) await legal('POST', '/legal/clauses', { title, topic, body, groups });
  console.log('legal: templates and clauses');
}

// ---------------------------------------------------------------- Pháp chế: reviews of construction contracts
const contracts = (await qs('GET', `/contracts?project=${P}&size=200`)).items;
if (!contracts.some((c) => c.number === 'HĐTV-GS-G05')) {
  const usable = await qs('GET', '/legal/templates/usable');
  const tpl = (code) => (usable.items ?? usable).find((t) => (t.code ?? t.label ?? '').includes(code) || (t.label ?? '').includes(code))?.value;
  const make = (number, name, kind, contractor, value, lotCode) => qs('POST', '/contracts', { projectCode: P, lotCode, number, name, kind, contractor, value });

  // Cleared: drawn from the template, reviewed, the opinion approved, then signed.
  const a = await make('HĐTV-GS-G05', 'Tư vấn giám sát thi công gói G05', 'CONSULTING', 'Công ty CP Tư vấn Xây dựng Sông Đà', '2850000000', 'G05');
  const drawnA = await qs('POST', `/legal/contracts/${a.id}/draw`, { templateId: tpl('tư vấn') ?? (usable.items ?? usable)[0].value });
  const ra = await qs('POST', '/legal/reviews', { subject: '', kind: 'CONTRACT', contractId: a.id, context: 'Đối tác đề nghị tạm ứng 20%' });
  await legal('POST', `/legal/reviews/${ra.id}/conclude`, { result: 'OK', risk: 'LOW', opinion: 'Hợp đồng theo đúng mẫu đã ban hành, đủ điều kiện ký.', checklist: [{ item: 'Tư cách pháp lý của đối tác', ok: true }, { item: 'Điều khoản thanh toán, tạm ứng', ok: true }] });
  await settle(await pendingOf(legal, 'LEGAL_OPINION'));
  await qs('PATCH', `/contracts/${a.id}`, { status: 'ACTIVE', signedOn: day(-2) });

  // Returned with edits, then the second round waiting for Pháp chế.
  const b = await make('HĐCC-TM-G03', 'Cung cấp, lắp đặt thang máy tòa CT-03', 'OTHER', 'Công ty TNHH Thang máy Thiên Nam', '6400000000', 'G03');
  const drawnB = await qs('POST', `/legal/contracts/${b.id}/draw`, { templateId: tpl('thiết bị') ?? (usable.items ?? usable)[0].value });
  const edited = `${drawnB.body ?? ''}\nĐiều 8. Bên A thanh toán 100% giá trị thiết bị khi hàng về công trường.`;
  await qs('PUT', `/legal/contracts/${b.id}/body`, { body: edited });
  const rb = await qs('POST', '/legal/reviews', { subject: '', kind: 'CONTRACT', contractId: b.id, complex: true });
  await legal('POST', `/legal/reviews/${rb.id}/conclude`, { result: 'OK_WITH_EDITS', risk: 'MEDIUM', opinion: 'Điều 8 thanh toán 100% trước khi lắp đặt là rủi ro; đề nghị giảm còn 70%, 30% sau nghiệm thu vận hành.' });
  await qs('PUT', `/legal/contracts/${b.id}/body`, { body: edited.replace('100% giá trị thiết bị khi hàng về công trường', '70% giá trị thiết bị khi hàng về công trường, 30% sau nghiệm thu vận hành') });
  await qs('POST', `/legal/reviews/${rb.id}/resubmit`, { context: 'Đã sửa Điều 8 theo ý kiến Pháp chế' });

  // Still open from earlier in the month, so the desk shows a late one.
  const c = await make('HĐTN-G07', 'Thí nghiệm vật liệu và kiểm định chất lượng gói G07', 'INSPECTION', 'Trung tâm Kiểm định Xây dựng Bắc Ninh', '420000000', 'G07');
  await qs('POST', '/legal/reviews', { subject: '', kind: 'CONTRACT', contractId: c.id }).catch(() => undefined);

  // A document review: an outgoing letter to the authority.
  await S['HOME-PMO-01']('POST', '/legal/reviews', { subject: 'Công văn đề nghị điều chỉnh quy hoạch chi tiết 1/500 lô CT-05', kind: 'DOCUMENT', projectCode: P, draft: 'Kính gửi: Sở Xây dựng tỉnh Bắc Ninh\nCông ty đề nghị điều chỉnh chỉ tiêu tầng cao lô CT-05 từ 12 lên 15 tầng, giữ nguyên mật độ xây dựng...' });
  void drawnA;
  console.log('legal: reviews');
}

// ---------------------------------------------------------------- Pháp chế: records, duties, law changes, cases
const records = (await legal('GET', '/legal/records')).items ?? [];
if (!records.length) {
  const R = [
    ['REGISTRATION', 'Giấy chứng nhận đăng ký doanh nghiệp', '2300123456', 'Sở Kế hoạch và Đầu tư Bắc Ninh', '2015-03-12', null],
    ['CERTIFICATE', 'Chứng chỉ năng lực hoạt động xây dựng hạng I', 'BXD-00456', 'Bộ Xây dựng', '2022-01-10', day(24)],
    ['CERTIFICATE', 'Chứng chỉ năng lực quản lý dự án hạng II', 'BNI-00987', 'Sở Xây dựng Bắc Ninh', '2021-06-01', day(-6)],
    ['LICENSE', 'Giấy phép xây dựng tòa CT-03 Dự án mẫu', '125/GPXD', 'Sở Xây dựng Bắc Ninh', '2024-02-20', day(410)],
    ['RULE', 'Nội quy lao động đã đăng ký', '45/TB-LĐTBXH', 'Sở Lao động – Thương binh và Xã hội', '2023-09-05', null],
    ['SEAL', 'Con dấu pháp nhân Khối Home', null, null, '2015-03-20', null],
  ];
  const made = [];
  for (const [kind, name, number, issuer, issuedOn, expiresOn] of R) made.push(await legal('POST', '/legal/records', { kind, name, ...(number && { number }), ...(issuer && { issuer }), issuedOn, expiresOn, ownerSeat: 'HOME-ADM-02', keeper: kind === 'SEAL' ? 'Trưởng phòng Hành chính – Tổng hợp' : 'Tủ hồ sơ pháp lý P.HC' }));
  const D = [
    ['Báo cáo tình hình triển khai dự án nhà ở', 'REPORT', 'Sở Xây dựng', 'QUARTERLY', day(-3), 'HOME-PMO-01'],
    ['Báo cáo tình hình sử dụng lao động 6 tháng', 'REPORT', 'Sở Lao động – Thương binh và Xã hội', 'YEARLY', day(12), 'HOME-ADM-03'],
    ['Công bố thông tin nhà ở hình thành trong tương lai', 'DISCLOSURE', 'Sở Xây dựng', 'MONTHLY', day(5), 'HOME-SAL-01'],
    ['Gia hạn chứng chỉ năng lực hạng I', 'RENEWAL', 'Bộ Xây dựng', 'ONCE', day(20), 'HOME-ADM-02', made[1].id],
    ['Quyết toán thuế thu nhập doanh nghiệp', 'REPORT', 'Cục Thuế tỉnh Bắc Ninh', 'YEARLY', day(-40), 'HOME-FIN-01'],
  ];
  const duties = [];
  for (const [title, kind, authority, recurrence, dueOn, ownerSeat, recordId] of D) duties.push(await legal('POST', '/legal/duties', { title, kind, authority, recurrence, dueOn, ownerSeat, ...(recordId && { recordId }) }));
  await chief('POST', `/legal/duties/${duties[4].id}/done`, { doneOn: day(-42), note: 'Đã nộp tờ khai quyết toán qua cổng thuế điện tử' });

  const law1 = await legal('POST', '/legal/law-changes', { title: 'Nghị định hướng dẫn Luật Nhà ở về phát triển và quản lý nhà ở xã hội', number: '100/2024/NĐ-CP', issuer: 'Chính phủ', issuedOn: '2024-07-26', effectiveOn: '2024-08-01', status: 'ASSESSING', summary: 'Quy định mới về đối tượng, điều kiện mua nhà ở xã hội; lợi nhuận định mức 10%; trình tự bán nhà ở xã hội.', impact: 'Ảnh hưởng cách lập giá bán NOXH và hồ sơ xét duyệt người mua.' });
  await legal('POST', `/legal/law-changes/${law1.id}/tasks`, { ownerSeat: 'HOME-FIN-01', content: 'Rà soát công thức giá bán NOXH theo lợi nhuận định mức mới', dueOn: day(-2) });
  await legal('POST', `/legal/law-changes/${law1.id}/tasks`, { ownerSeat: 'HOME-SAL-01', content: 'Cập nhật bộ hồ sơ xét duyệt đối tượng mua nhà', dueOn: day(9) });
  const law2 = await legal('POST', '/legal/law-changes', { title: 'Thông tư hướng dẫn quản lý chi phí đầu tư xây dựng', number: '11/2021/TT-BXD', issuer: 'Bộ Xây dựng', issuedOn: '2021-08-31', effectiveOn: '2021-10-15', status: 'NEW' });
  await legal('POST', `/legal/law-changes/${law2.id}/tasks`, { ownerSeat: 'HOME-PMO-04', content: 'Đối chiếu cách lập dự toán gói G05 với thông tư', dueOn: day(14) });

  // Cases: one newly received, one under a plan, one closed with its lessons.
  await legal('POST', '/legal/cases', { title: 'Khách hàng khiếu nại chậm bàn giao căn A-0502', kind: 'CUSTOMER', side: 'RESPONDENT', counterparty: 'Ông Phạm Văn Hùng', value: '180000000', projectCode: P, receivedOn: day(-6), summary: 'Khách yêu cầu bồi thường do bàn giao chậm 45 ngày so với hợp đồng.' });
  const c2 = await legal('POST', '/legal/cases', { title: 'Tranh chấp khối lượng phát sinh gói G07', kind: 'CONTRACTOR', side: 'RESPONDENT', counterparty: 'Công ty TNHH Hạ tầng Đông Đô', value: '850000000', projectCode: P, receivedOn: day(-25), summary: 'Nhà thầu đề nghị thanh toán khối lượng đào đắp phát sinh chưa được nghiệm thu.' });
  await legal('POST', `/legal/cases/${c2.id}/assess`, { assessment: 'Khối lượng phát sinh chưa có biên bản xác nhận của giám sát; căn cứ của nhà thầu yếu. Rủi ro trung bình.' });
  await settle((await legal('POST', `/legal/cases/${c2.id}/plan`, { plan: 'NEGOTIATE', planNote: 'Thương lượng trên cơ sở đo đạc lại hiện trường có giám sát độc lập.', budget: '60000000', lawyer: 'Công ty Luật TNHH Minh Khuê' })).approvalRequestId ?? (await pendingOf(legal, 'DISPUTE_PLAN')));
  await legal('POST', `/legal/cases/${c2.id}/notes`, { text: 'Họp lần 1 với nhà thầu: thống nhất mời đơn vị đo đạc độc lập.' });
  await legal('POST', `/legal/cases/${c2.id}/costs`, { on: day(-10), payee: 'Công ty Luật TNHH Minh Khuê', amount: '25000000', note: 'Phí tư vấn giai đoạn 1' });
  await legal('POST', `/legal/cases/${c2.id}/deadlines`, { title: 'Hạn trả lời văn bản của nhà thầu', dueOn: day(4) });
  const c3 = await legal('POST', '/legal/cases', { title: 'Người lao động khiếu nại chấm dứt hợp đồng lao động', kind: 'EMPLOYEE', side: 'RESPONDENT', counterparty: 'Bà Nguyễn Thị Lan', value: '96000000', receivedOn: day(-120) });
  await legal('POST', `/legal/cases/${c3.id}/assess`, { assessment: 'Quy trình chấm dứt đúng luật nhưng thiếu biên bản họp với công đoàn.' });
  await settle((await legal('POST', `/legal/cases/${c3.id}/plan`, { plan: 'MEDIATE', planNote: 'Hòa giải tại Phòng Lao động, hỗ trợ thêm 1 tháng lương.', budget: '20000000' })).approvalRequestId ?? (await pendingOf(legal, 'DISPUTE_PLAN')));
  const closing = await legal('POST', `/legal/cases/${c3.id}/close`, { outcome: 'Hòa giải thành, hỗ trợ người lao động 1 tháng lương.', outcomeAmount: '-16000000', closedOn: day(-20) });
  await settle(closing.approvalRequestId ?? (await pendingOf(legal, 'DISPUTE_CLOSE')));
  await legal('POST', `/legal/cases/${c3.id}/lessons`, { lessons: 'Bổ sung bước họp với công đoàn vào quy trình chấm dứt hợp đồng lao động và lưu biên bản.' });
  console.log('legal: records, duties, law changes, cases');
}

// ---------------------------------------------------------------- Bán hàng
const units = (await salesHead('GET', `/sale/units?project=${P}&size=5`)).items ?? [];
if (!units.length) {
  await salesHead('PUT', `/sale/settings/${P}`, { holdHours: 48, holdAmount: 50_000_000, graceDays: 10, lateRatePerDay: 0.0005, commissionAfter: 2, staffCommission: 0.5, account: 'BIDV 1251 0000 8899 – Chi nhánh Bắc Ninh' });
  const made = [];
  for (let floor = 3; floor <= 7; floor++) for (let n = 1; n <= 4; n++) {
    const two = n % 2 === 1;
    made.push(await salesHead('POST', '/sale/units', { projectCode: P, block: 'Tòa A', floor, code: `A-${String(floor).padStart(2, '0')}0${n}`, kind: 'Căn hộ', bedrooms: two ? 2 : 3, floorArea: two ? 68.5 : 86.2, direction: ['Đông Nam', 'Tây Bắc', 'Đông Bắc', 'Tây Nam'][n - 1], view: n <= 2 ? 'Hồ điều hòa' : 'Nội khu', listPrice: Math.round((two ? 2_150_000_000 : 2_700_000_000) * (1 + (floor - 3) * 0.01)) }));
  }
  for (let n = 1; n <= 8; n++) made.push(await salesHead('POST', '/sale/units', { projectCode: P, block: 'Liền kề LK01', code: `LK01-${String(n).padStart(2, '0')}`, kind: 'Nhà liền kề', landArea: 90, floorArea: 315, direction: n <= 4 ? 'Đông Nam' : 'Tây Bắc', listPrice: n <= 4 ? 6_200_000_000 : 5_800_000_000 }));

  const list = await salesHead('POST', '/sale/price-lists', { projectCode: P, name: 'Bảng giá mở bán đợt 1' });
  await salesHead('POST', `/sale/price-lists/${list.id}/adjust`, { percent: 3, block: 'Liền kề LK01' });
  const discount = await salesHead('POST', `/sale/price-lists/${list.id}/policies`, { kind: 'DISCOUNT', name: 'Thanh toán sớm 95%', percent: 2 });
  const plan = await salesHead('POST', `/sale/price-lists/${list.id}/policies`, { kind: 'PAYMENT_PLAN', name: 'Tiến độ chuẩn', plan: [{ title: 'Ký hợp đồng', percent: 30, days: 0 }, { title: 'Hoàn thiện thô', percent: 40, days: 60 }, { title: 'Bàn giao', percent: 30, days: 240 }] });
  await salesHead('POST', `/sale/price-lists/${list.id}/policies`, { kind: 'PAYMENT_PLAN', name: 'Vay ngân hàng 70%', plan: [{ title: 'Ký hợp đồng', percent: 30, days: 0 }, { title: 'Ngân hàng giải ngân', percent: 70, days: 30 }] });
  const gift = await salesHead('POST', `/sale/price-lists/${list.id}/policies`, { kind: 'GIFT', name: 'Quà tặng mở bán', gift: 'Gói nội thất bếp 80 triệu đồng' });
  const sent = await salesHead('POST', `/sale/price-lists/${list.id}/submit`);
  await settle(sent.approvalRequestId, 'Nghị quyết HĐQT số 18/2026/NQ-HĐQT');
  await salesHead('POST', '/sale/units/launch', { unitIds: made.slice(0, 26).map((u) => u.id) });
  await salesHead('POST', `/sale/units/${made[19].id}/block`, { blocked: true });

  // SL-02: every condition confirmed by Pháp chế.
  for (const k of (await legal('GET', `/sale/launch/${P}`)).checks) await legal('POST', `/sale/launch-checks/${k.id}/confirm`, { documentRef: 'Văn bản số 2154/SXD-QLN đủ điều kiện bán nhà ở hình thành trong tương lai' });

  // Agents, campaigns, content.
  const agent = await salesHead('POST', '/sale/agents', { name: 'Sàn giao dịch BĐS Đông Á', commissionRate: 2, contractNo: 'HĐĐL-01/2026', contractFrom: '2026-01-01', contractTo: '2027-12-31' });
  await salesHead('POST', '/sale/agents', { name: 'Công ty CP Đất Xanh Miền Bắc', commissionRate: 2.5, contractNo: 'HĐĐL-02/2026', contractFrom: '2026-03-01', contractTo: '2027-02-28' });
  await salesHead('POST', `/sale/agents/${agent.id}/accounts`, { username: 'san.donga', fullName: 'Nhân viên sàn Đông Á', password: 'DongA@2026' }).catch(() => undefined);
  const camp = await mkt('POST', '/sale/campaigns', { name: 'Mở bán đợt 1 – Tòa A', channel: 'FACEBOOK', budget: 120_000_000, fromOn: day(-50), toOn: day(10), goalLeads: 300, projectCode: P });
  await mkt('POST', `/sale/campaigns/${camp.id}/submit`);
  await settle(await pendingOf(mkt, 'MARKETING'));
  await mkt('PATCH', `/sale/campaigns/${camp.id}`, { name: 'Mở bán đợt 1 – Tòa A', channel: 'FACEBOOK', budget: 120_000_000, fromOn: day(-50), toOn: day(10), goalLeads: 300, projectCode: P, spent: 86_000_000 }).catch(() => undefined);
  await mkt('POST', '/sale/campaigns', { name: 'Sự kiện mở nhà mẫu cuối tuần', channel: 'EVENT', budget: 45_000_000, fromOn: day(5), toOn: day(6), goalLeads: 80, projectCode: P });
  const content = await mkt('POST', '/sale/contents', { title: 'Mở bán căn hộ Tòa A – chỉ từ 645 triệu nhận nhà', campaignId: camp.id, body: 'Căn hộ 2–3 phòng ngủ view hồ điều hòa, thanh toán 30% ký hợp đồng, hỗ trợ vay 70%, tặng gói nội thất bếp.' });
  await legal('POST', `/sale/contents/${content.id}/check`);
  await mkt('POST', '/sale/contents', { title: 'Tiến độ xây dựng tháng 11', campaignId: camp.id, body: 'Tòa A đã cất nóc, đang hoàn thiện mặt ngoài; dự kiến bàn giao quý 3 năm sau.' });

  // Leads: from new to converted.
  const L = [
    ['Nguyễn Văn An', '0901234501', 'FACEBOOK', 'QUALIFIED', 2_500_000_000], ['Trần Thị Bình', '0912345602', 'REFERRAL', 'CONTACTED', 6_000_000_000],
    ['Lê Hoàng Cường', '0987654303', 'WEBSITE', 'NEW', 2_200_000_000], ['Phạm Thu Dung', '0934567804', 'ZALO', 'ASSIGNED', 2_800_000_000],
    ['Hoàng Minh Đức', '0945678905', 'EVENT', 'LOST', 3_000_000_000], ['Vũ Thị Hạnh', '0956789006', 'ADS', 'CONTACTED', 2_300_000_000],
    ['Đỗ Quang Huy', '0967890107', 'WALK_IN', 'QUALIFIED', 6_500_000_000], ['Bùi Thị Lan', '0978901208', 'FACEBOOK', 'NEW', 2_100_000_000],
    ['Ngô Văn Minh', '0989012309', 'AGENT', 'CONTACTED', 2_700_000_000], ['Đặng Thị Ngọc', '0390123410', 'REFERRAL', 'QUALIFIED', 2_900_000_000],
  ];
  for (const [name, phone, source, status, budget] of L) {
    const l = await dealer('POST', '/sale/leads', { name, phone, source, projectCode: P, budget, consent: true, interest: budget > 5e9 ? 'Nhà liền kề' : 'Căn hộ 2–3 phòng ngủ', ...(source === 'AGENT' && { agentId: agent.id }), ...(source === 'FACEBOOK' && { campaignId: camp.id }) });
    if (status !== 'NEW') await dealer('POST', `/sale/leads/${l.id}/interactions`, { kind: 'CALL', content: 'Gọi tư vấn sản phẩm và chính sách thanh toán', outcome: status === 'LOST' ? 'Khách đã mua dự án khác' : 'Khách quan tâm, hẹn xem nhà mẫu', nextAt: status === 'LOST' ? null : `${day(2)}T09:00:00+07:00` });
    if (status !== 'NEW' && status !== 'CONTACTED') await dealer('PATCH', `/sale/leads/${l.id}`, { name, phone, source, projectCode: P, budget, consent: true, status, ...(status === 'LOST' && { lostReason: 'Đã mua dự án khác' }) }).catch(() => undefined);
  }

  // Buyers: the deals below, from signed long ago with late money to a hold still waiting.
  const people = [
    ['Nguyễn Thị Mai', '0903111201', '001185012301'], ['Trần Quốc Toản', '0903111202', '001086012302'], ['Lê Thị Thu Hà', '0903111203', '001187012303'],
    ['Phạm Đức Long', '0903111204', '001088012304'], ['Hoàng Văn Nam', '0903111205', '001089012305'], ['Vũ Ngọc Ánh', '0903111206', '001190012306'],
    ['Đinh Công Thành', '0903111207', '001091012307'], ['Mai Thị Phương', '0903111208', '001192012308'], ['Công ty TNHH Đầu tư Phúc Lộc', '0903111209', null],
    ['Lý Văn Tâm', '0903111210', '001094012310'],
  ];
  const buyers = [];
  for (const [name, phone, idNo] of people) buyers.push(await dealer('POST', '/sale/customers', { kind: idNo ? 'PERSON' : 'ORGANIZATION', name, phone, ...(idNo && { idNo }), address: 'Yên Phong, Bắc Ninh', consent: true }));

  const board = made.slice(0, 26);
  const deal = async (i, { depositOn, signedOn, extra, policies = [], buyer = i }) => {
    const b = await dealer('POST', '/sale/bookings', { unitId: board[i].id, customerId: buyers[buyer].id, planId: plan.id, policyIds: policies, ...(extra && { extraDiscount: extra, extraReason: 'Khách mua căn thứ hai trong dự án' }) });
    if (extra) await settle(await pendingOf(dealer, 'SALE_DISCOUNT'));
    if (!depositOn) return { booking: b };
    await dealer('POST', `/sale/bookings/${b.id}/deposit`, { amount: 100_000_000, on: depositOn, method: 'BANK', bankRef: `FT${depositOn.replaceAll('-', '')}${i}` });
    if (!signedOn) return { booking: b };
    const c = await dealer('POST', '/sale/contracts', { bookingId: b.id });
    await dealer('POST', `/sale/contracts/${c.id}/ready`);
    await dealer('POST', `/sale/contracts/${c.id}/sign`, { contractNo: `${String(i + 1).padStart(2, '0')}/${YEAR}/HĐMB-DAM`, signedOn, method: i % 3 ? 'PAPER' : 'DIGITAL' });
    return { booking: b, contract: await dealer('GET', `/sale/contracts/${c.id}`) };
  };
  const pay = (c, no, part, paidOn) => {
    const inst = c.installments.find((x) => x.no === no);
    const owed = Number(inst.amount) - Number(inst.paidAmount);
    return clerk('POST', '/sale/receipts', { contractId: c.id, installmentId: inst.id, amount: Math.round(owed * part), paidOn, method: 'BANK', kind: 'INSTALLMENT', bankRef: `FT-${c.contractNo ?? c.id.slice(0, 6)}-${no}` });
  };

  const d0 = await deal(0, { depositOn: day(-130), signedOn: day(-125), policies: [discount.id, gift.id] });
  await pay(d0.contract, 1, 1, day(-123)); await pay(d0.contract, 2, 1, day(-62));
  const d1 = await deal(1, { depositOn: day(-100), signedOn: day(-96) });
  await pay(d1.contract, 1, 1, day(-95)); await pay(d1.contract, 2, 0.5, day(-20)); // second installment half paid and late
  const d2 = await deal(2, { depositOn: day(-80), signedOn: day(-75), policies: [gift.id] });
  await pay(d2.contract, 1, 0.6, day(-70)); // first installment still short: over 30 days late
  const d3 = await deal(21, { depositOn: day(-45), signedOn: day(-40), extra: 100_000_000, buyer: 8 });
  await pay(d3.contract, 1, 1, day(-38));
  const d4 = await deal(3, { depositOn: day(-20), signedOn: day(-15) });
  await pay(d4.contract, 1, 1, day(-12));
  const d5 = await deal(4, { depositOn: day(-9), signedOn: day(-5) }); // first installment due, unpaid
  await deal(5, { depositOn: day(-6) }); // deposited, no contract after 3 days
  await deal(6, { depositOn: day(-1) });
  await deal(7, {});
  await deal(8, {});
  const cancelled = await deal(9, {});
  await dealer('POST', `/sale/bookings/${cancelled.booking.id}/cancel`, { reason: 'Khách đổi ý chọn căn tầng cao hơn' });

  // A contract edited away from the template: waits for Pháp chế before signing.
  const edited = await dealer('POST', '/sale/bookings', { unitId: board[10].id, customerId: buyers[9].id, planId: plan.id });
  await dealer('POST', `/sale/bookings/${edited.id}/deposit`, { amount: 100_000_000, on: day(-3), method: 'BANK' });
  const ec = await dealer('POST', '/sale/contracts', { bookingId: edited.id });
  const ecBody = (await dealer('GET', `/sale/contracts/${ec.id}`)).body;
  await dealer('PUT', `/sale/contracts/${ec.id}/body`, { body: `${ecBody}\nĐiều bổ sung. Bên bán hỗ trợ khách 50% phí trước bạ.` });
  await dealer('POST', `/sale/contracts/${ec.id}/ready`);

  // Bank statement: one line names a contract, one does not.
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sao kê');
  ws.addRow(['Ngày', 'Số tiền ghi có', 'Nội dung', 'Mã giao dịch']);
  const i5 = d5.contract.installments[0];
  ws.addRow([day(-1), Math.round((Number(i5.amount) - Number(i5.paidAmount)) / 2), `HOANG VAN NAM TT ${d5.contract.contractNo} DOT 1`, 'FT26112201']);
  ws.addRow([day(-1), 15_000_000, 'NOP TIEN GIU CHO', 'FT26112202']);
  const f = new FormData();
  f.set('file', new Blob([Buffer.from(await wb.xlsx.writeBuffer())]), 'sao-ke-bidv.xlsx');
  await clerk('POST', '/sale/bank-lines?account=BIDV 1251 0000 8899', f);
  const line = (await clerk('GET', '/sale/bank-lines')).items.find((l) => l.suggest === d5.contract.id);
  if (line) await clerk('POST', `/sale/bank-lines/${line.id}/match`, { contractId: d5.contract.id });

  // Paid in full: its invoice number typed back from MISA.
  const inv = (await clerk('GET', '/sale/invoices')).items?.[0];
  if (inv) await clerk('PUT', `/sale/installments/${inv.id}/invoice`, { invoiceNo: '0001254', invoiceOn: day(-60) });

  // After-sales: tickets and the hand-over of the first buyer.
  await dealer('POST', '/sale/tickets', { customerId: buyers[0].id, contractId: d0.contract.id, kind: 'WARRANTY', category: 'QUALITY', channel: 'HOTLINE', title: 'Thấm trần nhà vệ sinh căn A-0301' });
  await dealer('POST', '/sale/tickets', { customerId: buyers[1].id, contractId: d1.contract.id, kind: 'REQUEST', category: 'MONEY', channel: 'ZALO', title: 'Xin gia hạn thanh toán đợt 2 thêm 15 ngày' });
  const t3 = await dealer('POST', '/sale/tickets', { customerId: buyers[3].id, contractId: d4.contract.id, kind: 'REQUEST', category: 'LEGAL', channel: 'EMAIL', title: 'Hỏi thủ tục làm sổ hồng' });
  await legal('POST', `/sale/tickets/${t3.id}/answer`, { answer: 'Sổ hồng được làm sau khi bàn giao và quyết toán; Pháp chế sẽ thông báo hồ sơ cần nộp.' }).catch(() => undefined);
  await dealer('PUT', `/sale/handovers/${d0.contract.id}`, { plannedOn: day(30), titleSteps: [] });
  console.log('sales: units, price round, deals, receipts, CRM, marketing, tickets');
}

// ---------------------------------------------------------------- Kiểm soát nội bộ
const plan = await ic('GET', `/control/plans/${YEAR}`).catch(() => null);
if (!plan?.items?.length) {
  const risk = async (as, body) => as('POST', '/control/risks', body);
  const r1 = await risk(chief, { title: 'Mất cân đối dòng tiền khi ngân hàng chậm giải ngân', category: 'FINANCE', ownerPosition: 'HOME-FIN-01', likelihood: 4, severity: 4, impact: 'Chậm thanh toán nhà thầu, phạt hợp đồng', measure: 'Kế hoạch dòng tiền 13 tuần, hạn mức dự phòng', dueOn: day(30) });
  await risk(salesHead, { title: 'Khách hàng chậm thanh toán quá 30 ngày', category: 'FINANCE', projectCode: P, ownerPosition: 'HOME-SAL-01', likelihood: 3, severity: 3, measure: 'Nhắc hạn 7 ngày, 1 ngày; phạt chậm theo hợp đồng' });
  await risk(S['HOME-PMO-01'], { title: 'Chậm tiến độ gói G03 do nhà thầu thiếu nhân lực', category: 'PROJECT', projectCode: P, ownerPosition: 'HOME-PMO-01', likelihood: 4, severity: 3, measure: 'Yêu cầu bổ sung tổ đội, phạt chậm theo Điều 5' });
  await risk(admin, { title: 'Hợp đồng ký khi chưa có ý kiến Pháp chế', category: 'LEGAL', ownerPosition: 'HOME-ADM-02', likelihood: 2, severity: 4, measure: 'Chặn trạng thái hợp đồng khi chưa có ý kiến đủ điều kiện ký' });
  await risk(admin, { title: 'Rò rỉ dữ liệu khách hàng', category: 'TECHNOLOGY', ownerPosition: 'HOME-ADM-04', likelihood: 2, severity: 5, measure: 'Phân quyền theo vị trí, nhật ký truy cập' });
  await risk(ic, { title: 'Chia nhỏ đề nghị chi để tránh cấp duyệt', category: 'FRAUD', ownerPosition: 'HOME-IC-01', likelihood: 3, severity: 4, measure: 'Quét giao dịch bất thường hằng tuần' });
  await ic('POST', `/control/risks/${r1.id}/review`, { likelihood: 4, severity: 5 });

  const pay = await ic('POST', '/control/checklist-templates', { name: 'Kiểm tra hồ sơ thanh toán hợp đồng thi công', area: 'Thanh toán', items: [
    { group: 'Hồ sơ', item: 'Biên bản nghiệm thu khối lượng đủ chữ ký' }, { group: 'Hồ sơ', item: 'Hóa đơn hợp lệ, khớp giá trị' },
    { group: 'Đối chiếu', item: 'Giá trị lũy kế không vượt hợp đồng' }, { group: 'Đối chiếu', item: 'Thu hồi tạm ứng đúng tỷ lệ' }, { group: 'Phê duyệt', item: 'Đúng thẩm quyền theo Quy chế tài chính' },
  ] });
  const sale = await ic('POST', '/control/checklist-templates', { name: 'Kiểm tra giao dịch bán hàng', area: 'Bán hàng', items: [
    { group: 'Giá', item: 'Giá bán đúng bảng giá đang hiệu lực' }, { group: 'Giá', item: 'Chiết khấu ngoài chính sách có phê duyệt' },
    { group: 'Hợp đồng', item: 'Hợp đồng theo mẫu hoặc có ý kiến Pháp chế' }, { group: 'Thu tiền', item: 'Tiền về khớp sao kê ngân hàng' },
  ] });

  await ic('PUT', `/control/plans/${YEAR}`, { note: 'Tập trung thanh toán, bán hàng và tuân thủ hợp đồng.' });
  const items = [];
  for (const [title, area, quarter] of [['Thanh toán hợp đồng thi công', 'Thanh toán', 3], ['Giao dịch bán hàng và chiết khấu', 'Bán hàng', 4], ['Quản lý tài sản, công cụ', 'Hành chính', 4], ['Tuân thủ quy trình mua sắm', 'Mua sắm', 2]]) items.push(await ic('POST', `/control/plans/${YEAR}/items`, { title, area, quarter }));
  await ic('POST', `/control/plans/${YEAR}/submit`);
  await ic('POST', `/control/plans/${YEAR}/approve`, { approvedRef: `05/${YEAR}/QĐ-BKS`, approvedOn: day(-200) });

  // A check done with its findings and actions, one in fieldwork, one notified.
  const c1 = await ic('POST', '/control/checks', { title: 'Kiểm tra thanh toán hợp đồng thi công quý 3', itemId: items[0].id, unitSeat: 'HOME-FIN-01', projectCode: P, startOn: day(6), endOn: day(10), templateId: pay.id });
  await ic('POST', `/control/checks/${c1.id}/notify`);
  await ic('POST', `/control/checks/${c1.id}/start`);
  await ic('POST', `/control/checks/${c1.id}/work`, { workNotes: 'Chọn mẫu 12 hồ sơ thanh toán gói G03, G05, G07.', checklist: [
    { group: 'Hồ sơ', item: 'Biên bản nghiệm thu khối lượng đủ chữ ký', result: 'FAIL', note: '3 biên bản thiếu chữ ký giám sát' }, { group: 'Hồ sơ', item: 'Hóa đơn hợp lệ, khớp giá trị', result: 'PASS', note: '' },
    { group: 'Đối chiếu', item: 'Giá trị lũy kế không vượt hợp đồng', result: 'PASS', note: '' }, { group: 'Đối chiếu', item: 'Thu hồi tạm ứng đúng tỷ lệ', result: 'FAIL', note: 'Gói G07 thu hồi thiếu 1 đợt' }, { group: 'Phê duyệt', item: 'Đúng thẩm quyền theo Quy chế tài chính', result: 'PASS', note: '' },
  ] });
  const f1 = await ic('POST', `/control/checks/${c1.id}/findings`, { title: 'Thanh toán khi biên bản nghiệm thu chưa đủ chữ ký', severity: 'MEDIUM', evidence: 'BBNT-G03-004, 007, 009' });
  const f2 = await ic('POST', `/control/checks/${c1.id}/findings`, { title: 'Thu hồi tạm ứng gói G07 thiếu một đợt', severity: 'HIGH', detail: 'Đợt thanh toán số 4 không trừ tạm ứng 5%.' });
  const a1 = await ic('POST', `/control/checks/${c1.id}/actions`, { content: 'Bổ sung chữ ký giám sát cho 3 biên bản', ownerSeat: 'HOME-PMO-01', dueOn: day(10), findingId: f1.id });
  await ic('POST', `/control/checks/${c1.id}/actions`, { content: 'Trừ bù tạm ứng gói G07 vào đợt thanh toán kế tiếp', ownerSeat: 'HOME-FIN-01', dueOn: day(-3), findingId: f2.id });
  await ic('POST', `/control/checks/${c1.id}/draft`, { text: 'Dự thảo: 3 hồ sơ thiếu chữ ký giám sát; gói G07 thu hồi tạm ứng thiếu một đợt.' });
  await chief('POST', `/control/checks/${c1.id}/feedback`, { text: 'Đồng ý kết quả, sẽ trừ bù tạm ứng ở đợt 5.' });
  await ic('POST', `/control/checks/${c1.id}/conclude`, { conclusion: 'Thanh toán cơ bản đúng giá trị hợp đồng; cần bổ sung chữ ký và trừ bù tạm ứng gói G07.', material: false });
  await S['HOME-PMO-01']('POST', `/control/actions/${a1.id}/done`, { text: 'Đã bổ sung đủ chữ ký giám sát' });
  await ic('POST', `/control/actions/${a1.id}/verify`, { text: 'Đã đối chiếu bản gốc' });

  const c2 = await ic('POST', '/control/checks', { title: 'Kiểm tra giao dịch bán hàng và chiết khấu quý 4', itemId: items[1].id, unitSeat: 'HOME-SAL-01', projectCode: P, startOn: day(7), endOn: day(20), templateId: sale.id });
  await ic('POST', `/control/checks/${c2.id}/notify`);
  await ic('POST', `/control/checks/${c2.id}/start`);
  await ic('POST', '/control/checks', { title: 'Kiểm kê tài sản, công cụ văn phòng', itemId: items[2].id, unitSeat: 'HOME-ADM-01', startOn: day(15), endOn: day(18) });
  console.log('control: risks, checklists, plan, checks');
}

// Anomalies scan whatever finance and sales hold now; a second run adds only new ones.
const scan = await ic('POST', '/control/anomalies/run');
console.log(`control: anomaly scan +${scan.created ?? 0}`);

// A seat's rights changed: waits for the Giám đốc Khối (the access log shows it).
const seat = (await admin('GET', '/positions')).items.find((p) => p.code === 'HOME-SAL-03');
if (!seat.permissions.includes('sale.care')) {
  await admin('PATCH', '/positions/HOME-SAL-03', { title: seat.title, permissions: [...seat.permissions, 'sale.care'] }).catch((e) => { if (!e.message.includes(' 409 ')) throw e; });
}
console.log('done');
