// Sample data for Tài chính (after `npm run accounts:trial` and «Dự án mẫu»), made through the API as the trial accounts
// would: budgets, spending requests paid by bank order, credit lines and term loans, guarantees, the cash plan, MISA
// debts, a statement to a contractor and the month reports. Skipped when the operating budget is already there.
//
//   node scripts/sample-office-finance.mjs <API base URL>      e.g. http://localhost:3040
import { readFileSync, readdirSync } from 'node:fs';
import ExcelJS from 'exceljs';

const BASE = (process.argv[2] ?? 'http://localhost:3040').replace(/\/$/, '');
const PASSWORD = process.env.TRIAL_PASSWORD;
const P = '99';

const vnDay = (d = new Date()) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const TODAY = vnDay();
const day = (n) => vnDay(new Date(Date.now() + n * 86_400_000));
const YEAR = Number(TODAY.slice(0, 4));
const monthOf = (n) => { const d = new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function login(username) {
  const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status} ${await r.text()}`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return async (method, path, body) => {
    const form = body instanceof FormData;
    const res = await fetch(`${BASE}${path}`, { method, headers: { cookie, ...(body && !form && { 'content-type': 'application/json' }) }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${username} ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
}

const S = {
  'HOME-BOD-01': await login('bod.giamdoc'), 'HOME-FIN-01': await login('tc.ketoantruong'), 'HOME-FIN-02': await login('tc.thanhtoan'),
  'HOME-ADM-01': await login('hc.truongphong'), 'HOME-ADM-02': await login('hc.phapche'), 'HOME-ADM-03': await login('hc.nhansu'), 'HOME-ADM-04': await login('hc.it'),
  'HOME-SAL-01': await login('kd.truongphong'), 'HOME-SAL-03': await login('kd.marketing'), 'HOME-PMO-01': await login('pmo.truongphong'), 'HOME-PMO-04': await login('pmo.qs'),
};
const chief = S['HOME-FIN-01'], clerk = S['HOME-FIN-02'], qs = S['HOME-PMO-04'];

async function settle(id) {
  for (let guard = 0; id && guard < 10; guard++) {
    let r;
    for (const s of Object.values(S)) { r = await s('GET', `/approvals/${id}`).catch(() => null); if (r) break; }
    if (!r || r.status !== 'PENDING') return;
    const seat = r.steps[r.currentStep].positionCode;
    if (!S[seat]) throw new Error(`no trial account for ${seat} on ${r.ruleCode}`);
    await S[seat]('POST', `/approvals/${id}/approve`, { note: 'Đồng ý' });
  }
}
const approvalOf = (x) => x?.approvalId ?? x?.approvalRequestId ?? x?.approval?.id;

// A real page of the sample papers stands in for each invoice.
const pdfDir = new URL('./sample-docs/site/', import.meta.url);
const pdf = readFileSync(new URL(readdirSync(pdfDir).find((f) => f.endsWith('.pdf')), pdfDir));
const attach = (as, id, name) => { const f = new FormData(); f.set('ownerType', 'spend'); f.set('ownerId', id); f.set('file', new Blob([pdf], { type: 'application/pdf' }), name); return as('POST', '/files', f); };

const existing = (await chief("GET", `/finance/budgets?scope=OPERATING&year=${YEAR}`)).rows;
if (existing.some((l) => l.name === 'Lương và bảo hiểm khối văn phòng')) { console.log('finance: already loaded'); process.exit(0); }

// ---------------------------------------------------------------- FI-01 budgets
const contracts = (await qs('GET', `/contracts?project=${P}&size=200`)).items.filter((c) => c.kind === 'CONSTRUCTION' && c.lot);
const lines = {};
for (const c of contracts) lines[c.lot.code] = await qs('POST', '/finance/budgets', { scope: 'PROJECT', projectCode: P, lotCode: c.lot.code, costGroupCode: 'XD', name: `Xây lắp gói ${c.lot.code}`, amount: String(Math.round(Number(c.value) * 1.05)) });
lines.QL = await qs('POST', '/finance/budgets', { scope: 'PROJECT', projectCode: P, costGroupCode: 'QL', name: 'Chi phí quản lý dự án', amount: '4500000000' });
lines.TV = await qs('POST', '/finance/budgets', { scope: 'PROJECT', projectCode: P, costGroupCode: 'TV', name: 'Tư vấn giám sát, thí nghiệm', amount: '6800000000' });
await settle(approvalOf(await qs('POST', '/finance/budgets/submit', { scope: 'PROJECT', project: P, reason: 'Ngân sách dự án mẫu theo tổng mức đầu tư điều chỉnh' })));

const OP = [
  ['ADM', 'Nhân sự', 'Lương và bảo hiểm khối văn phòng', 7_800_000_000], ['ADM', 'Hành chính – văn phòng', 'Văn phòng phẩm, in ấn', 180_000_000],
  ['ADM', 'Hành chính – văn phòng', 'Thuê văn phòng, điện nước', 1_440_000_000], ['SAL', 'Marketing và bán hàng', 'Quảng cáo trực tuyến', 900_000_000],
  ['SAL', 'Marketing và bán hàng', 'Sự kiện mở bán, nhà mẫu', 650_000_000], ['ADM', 'Công nghệ – ERP – AI', 'Phần mềm, máy chủ, AI', 420_000_000],
  ['ADM', 'Pháp lý', 'Lệ phí, tư vấn pháp lý', 300_000_000], ['FIN', 'Dự phòng', 'Dự phòng chi phí vận hành', 500_000_000],
];
const op = {};
for (const [dept, category, name, amount] of OP) op[name] = await chief('POST', '/finance/budgets', { scope: 'OPERATING', fiscalYear: YEAR, departmentCode: dept, category, name, amount: String(amount), quarters: [25, 25, 25, 25] });
await settle(approvalOf(await qs('POST', '/finance/budgets/submit', { scope: 'OPERATING', year: YEAR, reason: `Ngân sách vận hành năm ${YEAR}` })));
// A transfer between lines, left with the approvers.
await qs('POST', '/finance/budgets/transfer', { fromId: lines.TV.id, toId: lines.QL.id, amount: '300000000', reason: 'Bổ sung chi phí quản lý cho giai đoạn hoàn thiện' }).catch((e) => console.log(`budget transfer skipped: ${e.message.slice(0, 120)}`));
console.log('finance: budgets');

// ---------------------------------------------------------------- spending requests
const spend = async (as, body, file, { approve = true, pay } = {}) => {
  const s = await as('POST', '/finance/spends', { dueOn: day(5), ...body });
  await attach(as, s.id, file);
  const sent = await as('POST', `/finance/spends/${s.id}/submit`, body.overReason ? { overReason: body.overReason } : {});
  if (approve) await settle(approvalOf(sent));
  if (pay) await clerk('POST', `/finance/spends/${s.id}/pay`, { paidOn: pay.on, amount: pay.amount ?? body.amount, voucherNo: pay.voucher, account: 'BIDV 1251 0000 8899' });
  return s;
};
await spend(S['HOME-ADM-03'], { kind: 'EXPENSE', budgetLineId: op['Văn phòng phẩm, in ấn'].id, payee: 'Công ty TNHH Văn phòng phẩm Hồng Hà', bankAccount: '0021 0004 56789 Vietcombank', purpose: 'Văn phòng phẩm quý 4', amount: '18500000' }, 'hoa-don-vpp.pdf', { pay: { on: day(-12), voucher: 'UNC-1101' } });
await spend(S['HOME-ADM-01'], { kind: 'EXPENSE', budgetLineId: op['Thuê văn phòng, điện nước'].id, payee: 'Công ty CP Tòa nhà Kinh Bắc', bankAccount: '1251 0000 3344 BIDV', purpose: 'Thuê văn phòng tháng 11', amount: '120000000' }, 'hoa-don-thue-vp.pdf', { pay: { on: day(-20), voucher: 'UNC-1102' } });
const ads = await spend(S['HOME-SAL-03'], { kind: 'EXPENSE', budgetLineId: op['Quảng cáo trực tuyến'].id, payee: 'Công ty TNHH Truyền thông Số Sao Việt', bankAccount: '1903 5566 7788 Techcombank', purpose: 'Quảng cáo Facebook mở bán Tòa A', amount: '86000000' }, 'hoa-don-quang-cao.pdf');
const it = await spend(S['HOME-ADM-04'], { kind: 'EXPENSE', budgetLineId: op['Phần mềm, máy chủ, AI'].id, payee: 'Công ty CP Công nghệ Mây Xanh', bankAccount: '0011 0044 5566 Vietcombank', purpose: 'Thuê máy chủ và bản quyền phần mềm năm', amount: '64000000' }, 'hoa-don-phan-mem.pdf');
const adv = await spend(S['HOME-ADM-02'], { kind: 'ADVANCE', budgetLineId: op['Lệ phí, tư vấn pháp lý'].id, payee: 'Chuyên viên Pháp chế (thử)', bankAccount: '1903 1122 3344 Techcombank', purpose: 'Tạm ứng lệ phí gia hạn chứng chỉ năng lực', amount: '15000000' }, 'de-nghi-tam-ung.pdf', { pay: { on: day(-8), voucher: 'UNC-1103' } });
void adv;
await spend(S['HOME-SAL-01'], { kind: 'EXPENSE', budgetLineId: op['Sự kiện mở bán, nhà mẫu'].id, payee: 'Công ty CP Sự kiện Ánh Dương', bankAccount: '1251 0000 7788 BIDV', purpose: 'Tổ chức sự kiện mở nhà mẫu cuối tuần', amount: '45000000' }, 'bao-gia-su-kien.pdf', { approve: false });
// Near the line's limit, split in two: material for the anomaly scan of Kiểm soát nội bộ.
await spend(S['HOME-ADM-03'], { kind: 'EXPENSE', budgetLineId: op['Văn phòng phẩm, in ấn'].id, payee: 'Công ty TNHH In ấn Bắc Ninh', bankAccount: '0021 0009 8765 Vietcombank', purpose: 'In hồ sơ bán hàng đợt 1', amount: '48000000' }, 'hoa-don-in-1.pdf', { pay: { on: day(-3), voucher: 'UNC-1104' } });
await spend(S['HOME-ADM-03'], { kind: 'EXPENSE', budgetLineId: op['Văn phòng phẩm, in ấn'].id, payee: 'Công ty TNHH In ấn Bắc Ninh', bankAccount: '0021 0009 8765 Vietcombank', purpose: 'In hồ sơ bán hàng đợt 2', amount: '47000000' }, 'hoa-don-in-2.pdf', { pay: { on: day(-2), voucher: 'UNC-1105' } });

// Contract payments on the approved claims of the sample project.
const claims = [];
for (const c of contracts) {
  const r = await qs('GET', `/payments/${c.id}`).catch(() => null);
  for (const claim of r?.claims ?? []) if (claim.status === 'APPROVED') claims.push({ c, claim });
}
for (const { c, claim } of claims.slice(0, 2)) {
  const amount = String(Math.round(Number(claim.requested ?? claim.amount ?? c.value * 0.05)));
  await spend(clerk, { kind: 'CONTRACT_PAYMENT', contractId: c.id, paymentClaimId: claim.id, purpose: `Thanh toán đợt ${claim.number} – ${c.number}`, amount }, `ho-so-thanh-toan-${claim.number}.pdf`, { pay: { on: day(-1), amount: String(Math.round(Number(amount) * 0.6)), voucher: 'UNC-1106' } }).catch((e) => console.log(`contract payment skipped: ${e.message.slice(0, 160)}`));
}
console.log('finance: spending requests');

// ---------------------------------------------------------------- bank order for the approved, unpaid requests
const cand = (await clerk('GET', '/finance/transfers')).candidates ?? [];
const pick = cand.filter((x) => [ads.id, it.id].includes(x.id));
if (pick.length) {
  const order = await clerk('POST', '/finance/transfers', { account: 'BIDV 1251 0000 8899', items: pick.map((x) => ({ requestId: x.id })) });
  await settle(approvalOf(await clerk('POST', `/finance/transfers/${order.id}/submit`)));
  await clerk('POST', `/finance/transfers/${order.id}/sent`, { sentOn: TODAY, voucherNo: 'UNC-1120' });
}

// ---------------------------------------------------------------- FI-04 credit line, term loan, guarantees
const limit = await chief('POST', '/finance/loans/limits', { bank: 'BIDV – CN Bắc Ninh', number: `HMTD-01/${YEAR}`, total: '80000000000', initialDrawn: '12000000000', projectShares: [{ projectCode: P, percent: 100 }] });
const met = await chief('POST', '/finance/loans/conditions', { limitId: limit.id, text: 'Đăng ký thế chấp quyền sử dụng đất lô CT-03', dueOn: day(-30) });
await chief('PATCH', `/finance/loans/conditions/${met.id}`, { metOn: day(-35) });
await chief('POST', '/finance/loans/conditions', { limitId: limit.id, text: 'Góp đủ vốn tự có 20% tổng mức đầu tư', dueOn: day(25) });
const tx = (b) => chief('POST', '/finance/loans/transactions', { limitId: limit.id, ...b });
await tx({ kind: 'DRAW', on: day(-90), receiptNo: 'KU-01', amount: '15000000000', dueOn: day(90), rate: '8.2' });
await tx({ kind: 'DRAW', on: day(-40), receiptNo: 'KU-02', amount: '9000000000', dueOn: day(6), rate: '8.0' });
await tx({ kind: 'REPAY', on: day(-10), receiptNo: 'KU-01', amount: '3000000000', interest: '205000000' });
const sched = [];
for (let n = 1; n <= 8; n++) sched.push({ no: n, dueOn: day(-95 + n * 90), principal: '6250000000', interest: String(Math.round((50_000_000_000 - (n - 1) * 6_250_000_000) * 0.09 / 4)) });
const term = await chief('POST', '/finance/loans/terms', { bank: 'Vietcombank – CN Bắc Ninh', number: `TDH-02/${YEAR - 1}`, credit: '60000000000', principal: '50000000000', rate: '9', drawnOn: day(-185), projectCode: P, installments: sched });
const first = (await chief('GET', '/finance/loans/schedule')).items?.find((i) => i.termId === term.id || i.loanId === term.id || i.number === term.number);
if (first?.id) await chief('POST', `/finance/loans/installments/${first.id}/paid`).catch(() => undefined);

const contractOf = (lot) => contracts.find((c) => c.lot.code === lot);
const G = [
  ['ADVANCE', 'BL-TU-0315', 'Vietinbank', contractOf('G03'), '16800000000', day(-300), day(60)],
  ['PERFORMANCE', 'BL-THHD-0316', 'Vietinbank', contractOf('G03'), '16800000000', day(-300), day(20)],
  ['PERFORMANCE', 'BL-THHD-0721', 'MB Bank', contractOf('G07'), '18600000000', day(-700), day(-4)],
  ['WARRANTY', 'BL-BH-0907', 'Techcombank', contractOf('G09'), '3200000000', day(-60), day(670)],
  ['BUYER', 'BL-NMN-0001', 'BIDV', null, '120000000000', day(-150), day(400)],
];
for (const [kind, number, bank, c, amount, issuedOn, expiresOn] of G) await chief('POST', '/finance/guarantees', { kind, number, bank, party: c?.contractor ?? 'Người mua nhà ở hình thành trong tương lai – Tòa A', amount, issuedOn, expiresOn, ...(c && { contractId: c.id }), projectCode: P });
console.log('finance: loans and guarantees');

// ---------------------------------------------------------------- FI-03 cash
for (const [account, amount] of [['BIDV 1251 0000 8899', '18450000000'], ['Vietcombank 0021 0004 1234', '6230000000'], ['Tiền mặt tại quỹ', '185000000']]) await clerk('POST', '/finance/cash/balances', { on: TODAY, account, amount });
for (let m = 0; m < 6; m++) {
  await clerk('POST', '/finance/cash/lines', { month: monthOf(m), direction: 'OUT', category: 'Thuế', amount: String(1_200_000_000 + m * 150_000_000) });
  if (m % 2 === 0) await clerk('POST', '/finance/cash/lines', { month: monthOf(m), direction: 'IN', category: 'Giải ngân vay', amount: '12000000000' });
}
await clerk('POST', '/finance/cash/lines', { month: monthOf(1), direction: 'IN', category: 'Vốn Tập đoàn', amount: '20000000000' });
await clerk('POST', '/finance/cash/lines', { month: monthOf(2), direction: 'OUT', category: 'Chi khác', amount: '3500000000' });

// MISA debts by contract, so the debt screen compares the two books; a statement to one contractor.
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Công nợ');
ws.addRow(['Ngày', 'Số hợp đồng', 'Đối tượng', 'Số tiền']);
for (const [i, c] of contracts.slice(0, 6).entries()) ws.addRow([day(-1).split('-').reverse().join('/'), c.number, c.contractor, String(Math.round(Number(c.value) * (0.08 + i * 0.03)))]);
const f = new FormData();
f.set('file', new Blob([Buffer.from(await wb.xlsx.writeBuffer())]), 'cong-no-misa.xlsx');
await clerk('POST', '/finance/misa/import/debts', f);
const lastMonthEnd = vnDay(new Date(Date.UTC(Number(TODAY.slice(0, 4)), Number(TODAY.slice(5, 7)) - 1, 0, 12)));
await clerk('POST', '/finance/debt-statements', { contractor: contractOf('G03').contractor, asOf: lastMonthEnd }).catch((e) => console.log(`statement skipped: ${e.message.slice(0, 120)}`));

// Month reports: the one before last approved (books closed), last month waiting for the chief accountant.
const before = await clerk('POST', '/finance/reports', { kind: 'MONTH', period: monthOf(-2) });
await chief('POST', `/finance/reports/${before.id}/approve`);
await clerk('POST', '/finance/reports', { kind: 'MONTH', period: monthOf(-1) });
await chief('PATCH', `/finance/cost-of-sales/${P}`, { appraisalIrr: '14.5' }).catch(() => undefined);
console.log('finance: cash, debts, reports — done');
