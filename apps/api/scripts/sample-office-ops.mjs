// Operations (Vận hành) sample data for «Dự án mẫu», made through the API as the trial
// accounts would (`npm run accounts:trial` first, and sample-site.mjs for the payment claims), so every approval and
// gate is the app's own. Re-running skips what is already there: each step looks for its own rows first.
//
//   node scripts/sample-office-ops.mjs <API base URL>      e.g. http://localhost:3040
const BASE = (process.argv[2] ?? 'http://localhost:3040').replace(/\/$/, '');
const PASSWORD = process.env.TRIAL_PASSWORD;
const P = '99';
const YEAR = 2026;
// Approvals older than this run are someone else's or were left pending on purpose by an earlier run.
const START = new Date(Date.now() - 5_000).toISOString();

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

const ACCOUNTS = {
  head: ['pmo.truongphong', 'HOME-PMO-01'], legal: ['pmo.phaply', 'HOME-PMO-02'], design: ['pmo.thietke', 'HOME-PMO-03'], qs: ['pmo.qs', 'HOME-PMO-04'],
  site1: ['pmo.giamsat1', 'HOME-PMO-05'], site2: ['pmo.giamsat2', 'HOME-PMO-06'], mep: ['pmo.hate', 'HOME-PMO-07'], director: ['bod.giamdoc', 'HOME-BOD-01'],
  sales: ['kd.truongphong', 'HOME-SAL-01'], finChief: ['tc.ketoantruong', 'HOME-FIN-01'], finClerk: ['tc.thanhtoan', 'HOME-FIN-02'], admHead: ['hc.truongphong', 'HOME-ADM-01'],
  admHr: ['hc.nhansu', 'HOME-ADM-03'], admLegal: ['hc.phapche', 'HOME-ADM-02'], admIt: ['hc.it', 'HOME-ADM-04'], control: ['ks.noibo', 'HOME-IC-01'],
  dealer: ['kd.giaodich', 'HOME-SAL-02'], marketing: ['kd.marketing', 'HOME-SAL-03'],
};
/** Who each seat answers to, as the seat list has it. */
const HEAD_OF = {
  'HOME-PMO-01': 'director', 'HOME-FIN-01': 'director', 'HOME-ADM-01': 'director', 'HOME-SAL-01': 'director', 'HOME-IC-01': 'director',
  'HOME-PMO-02': 'head', 'HOME-PMO-03': 'head', 'HOME-PMO-04': 'head', 'HOME-PMO-05': 'head', 'HOME-PMO-06': 'head', 'HOME-PMO-07': 'head',
  'HOME-FIN-02': 'finChief', 'HOME-ADM-02': 'admHead', 'HOME-ADM-03': 'admHead', 'HOME-ADM-04': 'admHead', 'HOME-SAL-02': 'sales', 'HOME-SAL-03': 'sales',
};

const W = {};
for (const [key, [username, seat]] of Object.entries(ACCOUNTS)) {
  const as = await login(username);
  const me = await as('GET', '/staff/me');
  W[key] = { as, seat, username, id: me.userId, name: me.name };
}
const A = Object.fromEntries(Object.entries(W).map(([k, v]) => [k, v.as]));
const id = Object.fromEntries(Object.entries(W).map(([k, v]) => [k, v.id]));
const done = {};
const count = (k, n = 1) => { done[k] = (done[k] ?? 0) + n; };

/** Approves every request of these rules made in this run, step by step as whoever holds the step, unless `hold` keeps it. */
async function drain(rules, hold = () => false) {
  for (let pass = 0; pass < 12; pass++) {
    let moved = 0;
    for (const w of Object.values(W)) {
      const box = await w.as('GET', `/approvals?box=waiting&rule=${rules.join(',')}&size=100`);
      for (const a of box.items) {
        if (a.createdAt < START || hold(a)) continue;
        await w.as('POST', `/approvals/${a.id}/approve`, { note: 'Đồng ý' });
        moved++;
      }
    }
    if (!moved) return;
  }
}
const at = (a, seat) => a.steps?.[0]?.positionCode === seat;

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
/** A one-page PDF reading as the paper it stands for, so an attachment never opens blank. */
function pdf(lines) {
  const text = ['Tai lieu mau minh hoa - ERP Khoi Home (khong co gia tri phap ly)', '', ...lines]
    .map((l, i) => `BT /F1 ${i ? 12 : 9} Tf 56 ${790 - i * 20} Td (${fold(l).replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const at0 = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at0; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
const upload = (as, ownerType, ownerId, name, lines) => {
  const f = new FormData();
  f.set('ownerType', ownerType);
  f.set('ownerId', ownerId);
  f.set('file', new Blob([pdf(lines)], { type: 'application/pdf' }), name);
  return as('POST', '/files', f);
};
const files = (as, ownerType, ownerId) => as('GET', `/files?ownerType=${ownerType}&ownerId=${ownerId}`).then((r) => r.items ?? r);
// Deterministic spread so a re-run computes the same figures.
const spread = (seed, lo, hi) => { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return lo + ((h % 1000) / 1000) * (hi - lo); };

// ── Staff files (OP-01) ──────────────────────────────────────────────────────────────────────────────────────────
const STAFF = {
  head: ['1984-03-12', 'Nam', 'Thành phố Bắc Ninh, Bắc Ninh', 'Kỹ sư xây dựng dân dụng – ĐH Xây dựng (2006); Thạc sĩ quản lý dự án', '2019-04-01'],
  legal: ['1990-07-25', 'Nữ', 'Phường Võ Cường, TP Bắc Ninh', 'Cử nhân Luật – ĐH Luật Hà Nội (2012)', '2021-03-15'],
  design: ['1988-11-02', 'Nam', 'Từ Sơn, Bắc Ninh', 'Kiến trúc sư – ĐH Kiến trúc Hà Nội (2011)', '2020-06-01'],
  qs: ['1991-01-18', 'Nam', 'Yên Phong, Bắc Ninh', 'Kỹ sư kinh tế xây dựng – ĐH Xây dựng (2013)', '2020-09-01'],
  site1: ['1987-05-30', 'Nam', 'Quế Võ, Bắc Ninh', 'Kỹ sư xây dựng – ĐH Thủy lợi (2010)', '2019-10-01'],
  site2: ['1993-09-09', 'Nam', 'Tiên Du, Bắc Ninh', 'Kỹ sư xây dựng – ĐH Giao thông vận tải (2016)', '2022-02-14'],
  mep: ['1989-12-21', 'Nam', 'Long Biên, Hà Nội', 'Kỹ sư điện – ĐH Bách khoa Hà Nội (2012)', '2021-08-02'],
  director: ['1978-06-15', 'Nam', 'Thành phố Bắc Ninh, Bắc Ninh', 'Kỹ sư xây dựng; Thạc sĩ quản trị kinh doanh', '2018-01-02'],
  sales: ['1986-02-08', 'Nữ', 'Cầu Giấy, Hà Nội', 'Cử nhân Quản trị kinh doanh – ĐH Kinh tế Quốc dân (2008)', '2020-03-02'],
  finChief: ['1983-10-10', 'Nữ', 'Thành phố Bắc Ninh, Bắc Ninh', 'Cử nhân Kế toán – Học viện Tài chính (2005); chứng chỉ Kế toán trưởng', '2018-05-02'],
  finClerk: ['1994-04-04', 'Nữ', 'Thuận Thành, Bắc Ninh', 'Cử nhân Kế toán – ĐH Thương mại (2016)', '2022-07-01'],
  admHead: ['1985-08-19', 'Nữ', 'Thành phố Bắc Ninh, Bắc Ninh', 'Cử nhân Quản trị nhân lực – ĐH Lao động – Xã hội (2007)', '2019-02-11'],
  admHr: ['1995-12-01', 'Nữ', 'Võ Cường, Bắc Ninh', 'Cử nhân Quản trị nhân lực – ĐH Công đoàn (2017)', '2023-03-01'],
  admLegal: ['1992-03-27', 'Nam', 'Gia Lâm, Hà Nội', 'Cử nhân Luật kinh tế – ĐH Luật Hà Nội (2014)', '2024-05-06'],
  admIt: ['1996-06-06', 'Nam', 'Từ Sơn, Bắc Ninh', 'Kỹ sư công nghệ thông tin – ĐH Công nghệ, ĐHQGHN (2018)', '2025-01-02'],
  control: ['1988-01-14', 'Nữ', 'Hoàn Kiếm, Hà Nội', 'Cử nhân Kiểm toán – ĐH Kinh tế Quốc dân (2010); CIA', '2025-01-02'],
  dealer: ['1997-10-22', 'Nữ', 'Yên Phong, Bắc Ninh', 'Cử nhân Marketing – ĐH Thương mại (2019)', '2024-08-01'],
  marketing: ['1998-05-17', 'Nam', '', 'Cử nhân Truyền thông – Học viện Báo chí và Tuyên truyền (2020)', '2025-06-02'],
};
// A fixed-term contract lapsing within the month lands on the «hợp đồng sắp hết hạn» card.
const FIXED_ONLY = { admIt: ['2025-01-02', '2026-12-31'], control: ['2025-01-02', '2026-12-15'], marketing: ['2025-06-02', '2027-06-01'], dealer: ['2024-08-01', '2026-07-31'] };
const CERTS = {
  site1: [['Chứng chỉ hành nghề giám sát thi công xây dựng hạng II', 'BAN-00012345', 'Sở Xây dựng Bắc Ninh', '2022-08-10', '2027-08-10', true]],
  site2: [['Chứng chỉ huấn luyện an toàn lao động nhóm 2', 'ATLĐ-2024-0815', 'Trung tâm huấn luyện ATVSLĐ Bắc Ninh', '2024-12-10', '2026-12-10', true]],
  mep: [['Chứng chỉ hành nghề thiết kế hệ thống điện công trình hạng II', 'HAN-00054321', 'Sở Xây dựng Hà Nội', '2023-03-01', '2028-03-01', true]],
  qs: [['Chứng chỉ hành nghề định giá xây dựng hạng II', 'BAN-00023456', 'Sở Xây dựng Bắc Ninh', '2021-11-20', '2026-11-20', true]],
  finChief: [['Chứng chỉ Kế toán trưởng', 'KTT-2015-1102', 'Bộ Tài chính', '2015-09-30', null, true]],
  admLegal: [['Chứng chỉ hành nghề luật sư', 'LS-2019-0456', 'Bộ Tư pháp', '2019-06-20', null, false]],
  head: [['Chứng chỉ quản lý dự án đầu tư xây dựng hạng I', 'BXD-00009876', 'Bộ Xây dựng', '2021-04-05', '2031-04-05', true]],
};

async function staffFiles() {
  const accounts = (await A.admIt('GET', '/accounts?size=100')).items;
  let next = Math.max(0, ...accounts.map((a) => Number(/^NV(\d+)$/.exec(a.employeeCode ?? '')?.[1] ?? 0))) + 1;
  for (const [key, [username]] of Object.entries(ACCOUNTS)) {
    const a = accounts.find((x) => x.username === username);
    if (!a || (a.employeeCode && a.phone)) continue;
    const n = Object.keys(ACCOUNTS).indexOf(key);
    await A.admIt('PATCH', `/accounts/${a.id}`, { ...(!a.employeeCode && { employeeCode: `NV${String(next++).padStart(4, '0')}` }), ...(!a.phone && { phone: `0912 000 ${String(100 + n).padStart(3, '0')}` }), ...(!a.email && { email: `${username}@example.com` }) });
  }
  for (const [key, [birthDate, gender, address, education, joinedOn]] of Object.entries(STAFF)) {
    const f = await A.admHr('GET', `/staff/${id[key]}`);
    if (f.record.joinedOn) continue;
    const n = Object.keys(STAFF).indexOf(key);
    await A.admHr('PUT', `/staff/${id[key]}`, {
      birthDate, gender, idNumber: `0270${birthDate.slice(2, 4)}00${String(1000 + n * 37).slice(-4)}`, idIssuedOn: '2021-07-15', idIssuedBy: 'Cục Cảnh sát quản lý hành chính về trật tự xã hội',
      address, personalEmail: `${W[key].username.replace('.', '_')}@example.com`, emergencyContact: `Người thân (mẫu) – 0988 000 ${String(200 + n)}`, education,
      ...(key !== 'marketing' && { socialInsuranceNo: `27${String(10_000_000 + n * 7919).slice(-8)}` }), joinedOn, note: 'Hồ sơ mẫu minh hoạ', reason: 'Bổ sung hồ sơ theo bản giấy',
    });
    if (FIXED_ONLY[key]) {
      const [s, e] = FIXED_ONLY[key];
      await A.admHr('POST', `/staff/${id[key]}/contracts`, { kind: 'FIXED', number: `${String(n + 1).padStart(3, '0')}/${s.slice(0, 4)}/HĐLĐ-HOME`, signedOn: s, startsOn: s, endsOn: e, position: W[key].seat });
    } else {
      const fixedEnd = `${Number(joinedOn.slice(0, 4)) + 2}${joinedOn.slice(4)}`;
      await A.admHr('POST', `/staff/${id[key]}/contracts`, { kind: 'FIXED', number: `${String(n + 1).padStart(3, '0')}/${joinedOn.slice(0, 4)}/HĐLĐ-HOME`, signedOn: joinedOn, startsOn: joinedOn, endsOn: fixedEnd, note: 'Hợp đồng lần đầu' });
      await A.admHr('POST', `/staff/${id[key]}/contracts`, { kind: 'INDEFINITE', number: `${String(n + 1).padStart(3, '0')}/${fixedEnd.slice(0, 4)}/HĐLĐ-HOME`, signedOn: fixedEnd, startsOn: fixedEnd, endsOn: null });
    }
    for (const [name, number, issuer, issuedOn, expiresOn, required] of CERTS[key] ?? []) await A.admHr('POST', `/staff/${id[key]}/certificates`, { name, number, issuer, issuedOn, expiresOn, required });
    count('staffFiles');
  }
}

// ── Pay profiles ─────────────────────────────────────────────────────────────────────────────────────────────────
const BANKS = ['Vietcombank – CN Bắc Ninh', 'BIDV – CN Bắc Ninh', 'VietinBank – CN Bắc Ninh', 'Techcombank – CN Từ Sơn', 'MB Bank – CN Bắc Ninh'];
const offerGrade = {};
async function payProfiles() {
  for (const p of await A.admHr('GET', '/payroll/profiles/all')) {
    if (p.profile || !p.suggest) continue;
    const n = p.code ? Number(p.code.slice(2)) : 7;
    const g = offerGrade[p.userId] ?? { grade: p.suggest.grade, step: p.suggest.step };
    await A.admHr('PUT', `/payroll/profiles/${p.userId}`, {
      grade: g.grade, step: g.step, p3Percent: p.suggest.p3Percent, dependants: n % 3, insured: true, leaveCarried: n % 4 === 0 ? 2 : 0,
      taxCode: `80${String(31_000_000 + n * 104_729).slice(-8)}`, bankAccount: `10${String(2_000_000_000 + n * 7_654_321).slice(-10)}`, bankName: BANKS[n % BANKS.length], allowances: p.suggest.allowances,
    });
    count('payProfiles');
  }
}

async function grades() {
  const f = await A.admHr('GET', `/staff/${id.qs}`);
  if (f.grades.length) return;
  const p = (await A.admHr('GET', '/payroll/profiles/all')).find((x) => x.userId === id.qs)?.profile;
  if (!p || p.step >= 5) return;
  await A.admHead('POST', `/staff/${id.qs}/grades`, { grade: p.grade, step: p.step + 1, effectiveOn: '2026-07-01', decision: '27/2026/QĐ-HOME', reason: 'Nâng bậc theo kết quả đánh giá năng lực năm 2025 (mẫu)' });
  count('grades');
}

// ── KPI quarters (OP-03) ─────────────────────────────────────────────────────────────────────────────────────────
const gradeOf = (s) => (s === null || s === undefined ? 'MEETS' : s >= 120 ? 'EXCELLENT' : s >= 100 ? 'GOOD' : s >= 85 ? 'MEETS' : s >= 70 ? 'IMPROVE' : 'FAIL');
const seatKey = Object.fromEntries(Object.entries(W).map(([k, w]) => [w.seat, k]));
async function kpiCycle(quarter, publish) {
  const code = `${YEAR}-Q${quarter}`;
  const cycles = await A.admHead('GET', '/ops/cycles');
  if (!cycles.some((c) => c.code === code)) await A.admHead('POST', '/ops/cycles', { year: YEAR, quarter });
  let d = await A.admHead('GET', `/ops/cycles/${code}`);
  if (d.cycle.status === 'OPEN') {
    const read = new Set(d.readings.filter((r) => r.actual !== null).map((r) => r.kpiId));
    const typed = d.kpis.filter((k) => !k.metric && !read.has(k.id));
    // The open quarter gets a first third of its typed figures once; later runs leave it as it is.
    for (const k of publish ? typed : read.size ? [] : typed.filter((_, i) => i % 3 === 0)) {
      const target = Number(k.target);
      const f = spread(`${k.id}${code}`, 0.8, k.qualitative ? 1.15 : 1.22);
      const actual = target === 0 ? (f > 1.1 ? 1 : 0) : k.direction === 'DOWN' ? target / f : target * f;
      await A.admHead('PUT', `/ops/cycles/${code}/readings/${k.id}`, { actual: String(Math.round(actual * 100) / 100), evidence: `Số liệu theo báo cáo quý ${quarter} của phòng (mẫu)` });
      count('kpiReadings');
    }
    if (!publish) return;
    await A.admHead('POST', `/ops/cycles/${code}/close`);
    d = await A.admHead('GET', `/ops/cycles/${code}`);
  }
  if (d.cycle.status === 'SCORING') {
    const scores = Object.fromEntries((d.scores.seats ?? []).map((s) => [s.code, s.score]));
    let top = 0;
    for (const r of d.ratings.filter((x) => !x.proposed)) {
      let grade = gradeOf(scores[r.positionCode] ?? r.score);
      if (grade === 'EXCELLENT' && ++top > d.excellentCap) grade = 'GOOD';
      const boss = HEAD_OF[r.positionCode];
      await A[boss]('POST', `/ops/cycles/${code}/ratings/${r.positionCode}/propose`, { grade, note: grade === 'EXCELLENT' ? 'Vượt chỉ tiêu, chủ động đề xuất cải tiến' : grade === 'IMPROVE' ? 'Cần bám sát tiến độ báo cáo hơn' : 'Hoàn thành nhiệm vụ quý' });
    }
    await A.admHead('PUT', `/ops/cycles/${code}/summary`, {
      causes: `Quý ${quarter}: chỉ tiêu tiến độ gói G07 chậm do mặt bằng tuyến N2 bàn giao muộn; giải ngân vay đạt thấp vì hồ sơ điều kiện giải ngân bổ sung lần hai.`,
      lessons: 'Chốt mặt bằng trước khi giao thầu; lập lịch hồ sơ giải ngân cùng kế hoạch dòng tiền; giữ nhịp họp điều hành tuần để theo dõi kết luận.',
    });
    await A.admHead('POST', `/ops/cycles/${code}/submit`);
    await drain(['KPI_RATING']);
    count('kpiPublished');
  }
  if (quarter === 2) {
    d = await A.site2('GET', `/ops/cycles/${code}`);
    const mine = d.ratings.find((r) => r.positionCode === 'HOME-PMO-06');
    if (d.cycle.status === 'PUBLISHED' && mine && mine.userId === id.site2 && !mine.complaint) {
      await A.site2('POST', `/ops/cycles/${code}/ratings/HOME-PMO-06/complain`, { text: 'Chỉ tiêu nghiệm thu đúng hạn bị tính cả hai hạng mục chậm do thiết kế điều chỉnh, đề nghị xem xét lại.' });
      await A.director('POST', `/ops/cycles/${code}/ratings/HOME-PMO-06/answer`, { answer: 'Đã xem biên bản thay đổi thiết kế; giữ xếp loại vì phần chậm còn lại thuộc trách nhiệm giám sát. Quý sau tách chỉ tiêu này.' });
      count('kpiComplaint');
    }
  }
}

// ── Hiring, probation (QT-NS-01) ─────────────────────────────────────────────────────────────────────────────────
const HIRES = [
  { seat: 'HOME-PMO-04', asker: 'head', headcount: 1, reason: 'Bổ sung chuyên viên QS cho gói G01, G02 dự án mẫu (dữ liệu mẫu)', neededBy: '2026-06-01', budget: 16_000_000,
    cand: { fullName: 'Đỗ Minh Khoa', phone: '0912 000 301', email: 'khoa.do.mau@example.com', source: 'Giới thiệu nội bộ' }, grade: 'N4', step: 1, startOn: '2026-06-01', leaves: true },
  { seat: 'HOME-PMO-06', asker: 'head', headcount: 1, reason: 'Thêm kỹ sư giám sát cho gói G03, G05 khi thi công phần thân (dữ liệu mẫu)', neededBy: '2026-09-01', budget: 18_000_000,
    cand: { fullName: 'Phạm Văn Hưng', phone: '0912 000 302', email: 'hung.pham.mau@example.com', source: 'TopCV' }, grade: 'N4', step: 2, startOn: '2026-09-01', probation: 'approved',
    other: { fullName: 'Nguyễn Hữu Tâm', phone: '0912 000 303', email: 'tam.nguyen.mau@example.com', source: 'TopCV', note: 'Kinh nghiệm hạ tầng, chưa có giám sát nhà cao tầng' } },
  { seat: 'HOME-SAL-02', asker: 'sales', headcount: 1, reason: 'Chuẩn bị mở bán đợt 1 tòa A dự án mẫu (dữ liệu mẫu)', neededBy: '2026-10-01', budget: 14_000_000,
    cand: { fullName: 'Ngô Thị Lan', phone: '0912 000 304', email: 'lan.ngo.mau@example.com', source: 'Website tuyển dụng' }, grade: 'N4', step: 1, startOn: '2026-10-01', probation: 'pending' },
];
const OPEN_HIRE = { seat: 'HOME-PMO-07', asker: 'head', headcount: 1, reason: 'Kỹ sư M&E thứ hai cho giai đoạn hoàn thiện tòa OXH-03 (dữ liệu mẫu)', neededBy: '2027-01-15', budget: 20_000_000 };
const PENDING_HIRE = { seat: 'HOME-SAL-03', asker: 'sales', headcount: 1, reason: 'Chuyên viên nội dung số cho chiến dịch mở bán đợt 2 (dữ liệu mẫu)', neededBy: '2027-02-01', budget: 13_000_000 };
const hired = {};

async function hiringRows() {
  const list = await A.admHr('GET', '/hiring');
  return Promise.all(list.rows.map((r) => A.admHr('GET', `/hiring/${r.id}`)));
}
async function interviewPass(c, h, note) {
  await A.admHr('PUT', `/hiring/candidates/${c}/interview`, { on: '2026-05-20', panel: 'Trưởng phòng QLDA, Trưởng phòng HC-TH', levels: h.competencies.map((x) => ({ competencyId: x.id, level: x.required })), note });
}
async function hiring() {
  let rows = await hiringRows();
  for (const x of HIRES) {
    let h = rows.find((r) => r.reason === x.reason);
    if (!h) {
      const { id: hid } = await A[x.asker]('POST', '/hiring', { positionCode: x.seat, headcount: x.headcount, reason: x.reason, budget: x.budget, neededBy: x.neededBy });
      await drain(['HIRING']);
      h = await A.admHr('GET', `/hiring/${hid}`);
    }
    let c = h.candidates.find((k) => k.fullName === x.cand.fullName);
    if (!c && h.state === 'APPROVED') {
      if (x.other) {
        const o = await A.admHr('POST', `/hiring/${h.id}/candidates`, x.other);
        await A.admHr('PUT', `/hiring/candidates/${o.id}`, { ...x.other, stage: 'REJECTED' });
      }
      c = { id: (await A.admHr('POST', `/hiring/${h.id}/candidates`, x.cand)).id, stage: 'NEW' };
    }
    if (!c) continue;
    if (c.stage === 'NEW') {
      await interviewPass(c.id, h, 'Đạt đủ năng lực chuyên môn yêu cầu');
      await A.admHr('POST', `/hiring/candidates/${c.id}/offer`, { grade: x.grade, step: x.step, startOn: x.startOn, backgroundChecked: true, conflictChecked: true });
      await drain(['OFFER']);
      c = await A.admHr('GET', `/hiring/candidates/${c.id}`);
    }
    if (c.stage === 'OFFER' && c.offerApproved) c = { ...c, userId: (await A.admHr('POST', `/hiring/candidates/${c.id}/hire`)).userId, stage: 'HIRED' };
    if (c.userId) { hired[x.cand.fullName] = c.userId; offerGrade[c.userId] = { grade: x.grade, step: x.step }; }
  }
  rows = await hiringRows();
  if (!rows.some((r) => r.reason === OPEN_HIRE.reason)) {
    const { id: hid } = await A.head('POST', '/hiring', { positionCode: OPEN_HIRE.seat, headcount: 1, reason: OPEN_HIRE.reason, budget: OPEN_HIRE.budget, neededBy: OPEN_HIRE.neededBy });
    await drain(['HIRING']);
    const h = await A.admHr('GET', `/hiring/${hid}`);
    const add = (fullName, n, source, note) => A.admHr('POST', `/hiring/${hid}/candidates`, { fullName, phone: `0912 000 3${n}`, email: `${fold(fullName).split(' ').at(-1).toLowerCase()}.${n}.mau@example.com`, source, note }).then((r) => r.id);
    const viet = await add('Trần Quốc Việt', 11, 'LinkedIn', 'Năm năm M&E chung cư');
    await upload(A.admHr, 'candidate', viet, 'CV-Tran-Quoc-Viet.pdf', ['SO YEU LY LICH', 'Tran Quoc Viet - Ky su dien', '5 nam thi cong M&E chung cu cao tang', 'Chung chi hanh nghe thiet ke dien hang III']);
    const nhung = await add('Lê Thị Hồng Nhung', 12, 'TopCV', 'Kỹ sư cấp thoát nước');
    await A.admHr('PUT', `/hiring/candidates/${nhung}`, { fullName: 'Lê Thị Hồng Nhung', phone: '0912 000 312', email: 'nhung.12.mau@example.com', source: 'TopCV', note: 'Kỹ sư cấp thoát nước', stage: 'SHORTLIST' });
    const anh = await add('Hoàng Đức Anh', 13, 'Giới thiệu nội bộ', 'Đang làm cho nhà thầu M&E tại KCN Yên Phong');
    await interviewPass(anh, h, 'Đạt, kinh nghiệm thi công tốt');
    await A.admHr('POST', `/hiring/candidates/${anh}/offer`, { grade: 'N4', step: 2, startOn: '2026-12-15', backgroundChecked: true, conflictChecked: true });
    const mai = await add('Vũ Thị Mai', 14, 'Website tuyển dụng', 'Kinh nghiệm chưa phù hợp');
    await A.admHr('PUT', `/hiring/candidates/${mai}`, { fullName: 'Vũ Thị Mai', phone: '0912 000 314', email: 'mai.14.mau@example.com', source: 'Website tuyển dụng', note: 'Kinh nghiệm chưa phù hợp', stage: 'REJECTED' });
    count('openHiring');
  }
  if (!rows.some((r) => r.reason === PENDING_HIRE.reason)) {
    await A.sales('POST', '/hiring', { positionCode: PENDING_HIRE.seat, headcount: 1, reason: PENDING_HIRE.reason, budget: PENDING_HIRE.budget, neededBy: PENDING_HIRE.neededBy });
    count('pendingHiring');
  }
}

async function probation() {
  const all = await A.admHr('GET', '/hiring');
  for (const x of HIRES.filter((h) => h.probation)) {
    const u = hired[x.cand.fullName];
    const p = all.probation.find((r) => r.userId === u);
    if (!p) continue;
    if (!Object.values(p.onboarding).some(Boolean)) {
      const full = x.probation === 'approved';
      await A.admHr('PUT', `/hiring/onboarding/${u}`, { rules: true, erp: true, ai: full, safety: true, account: true, device: full });
    }
    if (p.review) continue;
    await A[x.asker]('POST', `/hiring/probation/${u}`, { result: 'PASS', note: 'Hoàn thành tốt công việc được giao trong thời gian thử việc; chủ động, đúng hạn.', grade: x.grade, step: x.step });
    count('probation');
  }
  await drain(['PROBATION'], (a) => a.title.includes('Ngô Thị Lan'));
}

// ── Attendance and leave (OP-02) ─────────────────────────────────────────────────────────────────────────────────
const OFFICE = { name: 'Văn phòng Khối Home – 25 Lý Thái Tổ, TP Bắc Ninh', lat: 21.1861, lng: 106.0763, radiusM: 200 };
const SITE = { name: 'Công trường dự án mẫu – Yên Phong', lat: 21.212, lng: 105.948, radiusM: 500 };
const LEAVES = [
  ['site1', 'ANNUAL_LEAVE', '2026-09-14', '2026-09-15', null, 'Việc gia đình'],
  ['qs', 'TRIP', '2026-09-22', '2026-09-24', null, 'Làm việc với Sở Xây dựng Bắc Ninh về hồ sơ quyết toán gói G01'],
  ['admLegal', 'ANNUAL_LEAVE', '2026-09-28', '2026-09-28', 'PM', 'Đi khám sức khỏe định kỳ'],
  ['dealer', 'SICK_LEAVE', '2026-10-06', '2026-10-07', null, 'Sốt virus, có giấy ra viện'],
  ['legal', 'ANNUAL_LEAVE', '2026-10-19', '2026-10-19', 'AM', 'Đưa con đi tiêm phòng'],
  ['mep', 'OVERTIME', '2026-10-10', '2026-10-10', null, 'Giám sát đổ bê tông sàn tầng 5 tòa OXH-03 gói G03', 4],
  ['design', 'TRIP', '2026-10-27', '2026-10-28', null, 'Làm việc với đơn vị tư vấn thiết kế tại Hà Nội'],
  ['marketing', 'CORRECTION', '2026-10-15', '2026-10-15', null, 'Quên chấm công ra do họp với đối tác truyền thông đến 19h'],
  ['finClerk', 'ANNUAL_LEAVE', '2026-11-12', '2026-11-12', null, 'Việc cá nhân'],
  ['site2', 'ANNUAL_LEAVE', '2026-11-26', '2026-11-27', null, 'Về quê dự đám cưới em trai'],
  ['dealer', 'UNPAID_LEAVE', '2026-11-30', '2026-11-30', null, 'Giải quyết thủ tục nhà đất ở quê'],
  ['site1', 'OVERTIME', '2026-11-21', '2026-11-21', null, 'Nghiệm thu móng trục 8-16 tòa OXH-03 ngày thứ Bảy', 6],
];
async function attendance() {
  const { places } = await A.admHr('GET', '/attendance/places');
  for (const pl of [OFFICE, SITE]) if (!places.some((p) => p.name === pl.name)) await A.admHr('POST', '/attendance/places', pl);
  for (const [who, kind, fromDay, toDay, half, reason, hours] of LEAVES) {
    const me = await A[who]('GET', `/attendance/me?month=${fromDay.slice(0, 7)}`);
    if (me.closed || me.requests.some((r) => r.kind === kind && r.fromDay === fromDay && r.status !== 'CANCELLED')) continue;
    await A[who]('POST', '/attendance/requests', { kind, fromDay, toDay, half, reason, ...(hours && { hours }) });
    count('leaveRequests');
  }
  await drain(['ATTENDANCE'], (a) => a.title.includes('26/11') || a.title.includes('30/11'));
  // Today's punches: office staff at the office, the site engineers on site, one punch from Hà Nội flagged off-site.
  const where = { site1: SITE, site2: SITE, mep: SITE, dealer: { lat: 21.0285, lng: 105.8542 } };
  for (const who of ['head', 'qs', 'site1', 'site2', 'mep', 'finChief', 'finClerk', 'admHead', 'admHr', 'admIt', 'dealer', 'control', 'legal']) {
    const me = await A[who]('GET', '/attendance/me');
    if (me.today.some((p) => p.kind === 'IN')) continue;
    const pl = where[who] ?? OFFICE;
    await A[who]('POST', '/attendance/punch', { kind: 'IN', lat: pl.lat + spread(who, -0.0004, 0.0004), lng: pl.lng + spread(`${who}x`, -0.0004, 0.0004), accuracyM: 15 });
    count('punches');
  }
}

// ── Payroll (QT-NS-02) ───────────────────────────────────────────────────────────────────────────────────────────
const CONFIRMERS = ['director', 'head', 'finChief', 'admHead', 'sales', 'admHr'];
async function payroll(month, finish) {
  const periods = (await A.admHr('GET', '/payroll/periods')).periods;
  let period = periods.find((p) => p.month === month);
  if (!period) { await A.admHr('POST', `/payroll/${month}/open`); period = { status: 'CONFIRMING' }; }
  if (period.status === 'CONFIRMING') {
    const t = await A.admHr('GET', `/payroll/${month}/timesheets`);
    const std = t.period.standardDays;
    for (const r of t.rows.filter((x) => !x.edited && !x.confirmedAt)) {
      const worked = Math.max(0, std - r.trip - r.paidLeave - r.unpaidLeave);
      await A.admHr('PUT', `/payroll/${month}/timesheets/${r.id}`, { worked, trip: r.trip, paidLeave: r.paidLeave, unpaidLeave: r.unpaidLeave, otWeekday: r.otWeekday, otWeekend: r.otWeekend, otHoliday: r.otHoliday, note: 'Đối chiếu sổ chấm công giấy tại văn phòng (dữ liệu mẫu)' });
    }
    for (const k of CONFIRMERS) {
      const rows = (await A[k]('GET', `/payroll/${month}/timesheets`)).rows.filter((r) => r.canConfirm && !r.confirmedAt && r.userId !== id[k]);
      if (rows.length) await A[k]('POST', `/payroll/${month}/timesheets/confirm`, { ids: rows.map((r) => r.id) });
    }
    const pay = await A.admHr('GET', `/payroll/${month}`);
    if (month === '2026-10' && !pay.adjustments.length) {
      await A.admHr('POST', `/payroll/${month}/adjustments`, { userId: id.site1, label: 'Thưởng hoàn thành nghiệm thu móng tòa OXH-03', amount: 3_000_000, taxable: true });
      await A.admHr('POST', `/payroll/${month}/adjustments`, { userId: id.sales, label: 'Thưởng ra mắt dự án mẫu', amount: 5_000_000, taxable: true });
    }
    await A.admHr('POST', `/payroll/${month}/calculate`);
    period.status = 'CALCULATED';
  }
  if (period.status === 'CALCULATED') {
    await A.admHr('POST', `/payroll/${month}/submit`);
    count('payrollSubmitted');
  }
  await drain(['PAYROLL'], (a) => !finish && at(a, 'HOME-BOD-01'));
  if (finish && (await A.admHr('GET', `/payroll/${month}`)).period.status === 'APPROVED') { await A.finClerk('POST', `/payroll/${month}/paid`); count('payrollPaid'); }
}

// ── Leaving (QT-NS-05) ───────────────────────────────────────────────────────────────────────────────────────────
async function separation() {
  const u = hired['Đỗ Minh Khoa'];
  if (!u) return;
  let f = await A.admHr('GET', `/staff/${u}`);
  if (!f.leaving) {
    await A.admHr('POST', `/staff/${u}/leave`, {
      kind: 'RESIGN', noticeOn: '2026-10-20', leftOn: '2026-11-20', reason: 'Chuyển về TP Hồ Chí Minh theo gia đình', receiverId: id.qs,
      plan: 'Bàn giao hồ sơ khối lượng, thanh toán gói G01, G02 cho Hoàng Minh Tuấn; bàn giao máy tính và tài liệu dự toán; thu hồi tài khoản ERP ngày 20/11.',
    });
    await drain(['LEAVING']);
    await A.admHr('PUT', `/staff/${u}/handover`, { work: true, records: true, assets: true, access: true });
    await A.head('POST', `/staff/${u}/handover/confirm`);
    f = await A.admHr('GET', `/staff/${u}`);
  }
  if (!f.leaving.settlementTotal && !f.leaving.settlementApproved) {
    await A.admHr('PUT', `/staff/${u}/settlement`, { salaryDays: 14, salary: 7_850_000, leaveDays: 2.5, leave: 1_420_000, advance: 0, trainingRefund: 0, other: 0, note: 'Lương 14 ngày tháng 11 và phép năm chưa nghỉ', insuranceClosed: true });
    await drain(['SETTLEMENT']);
    f = await A.admHr('GET', `/staff/${u}`);
  }
  if (f.leaving.settlementApproved && !f.leaving.paidAt) await A.finClerk('POST', `/staff/${u}/settlement/paid`);
  if (f.leaving.exit) return;
  await A.admHr('PUT', `/staff/${u}/exit`, { reasons: 'Chuyển nơi ở theo gia đình', feedback: 'Môi trường làm việc tốt, quy trình rõ; mong có thêm đào tạo phần mềm dự toán.', wouldReturn: true, successor: 'Hoàng Minh Tuấn tạm kiêm; đã có đề nghị tuyển bổ sung' });
  count('separation');
}

// ── Competency review, development goals, succession (Phụ lục A) ────────────────────────────────────────────────
async function competency() {
  const r0 = await A.admHr('GET', '/competency/reviews');
  if (!r0.rounds.some((r) => r.year === YEAR)) await A.admHr('POST', '/competency/rounds', { year: YEAR, selfDue: '2026-12-05', managerDue: '2026-12-15' });
  // Two people have not rated themselves yet, so the round shows work still open.
  for (const k of Object.keys(W).filter((x) => !['marketing', 'dealer'].includes(x))) {
    const mine = (await A[k]('GET', '/competency/reviews')).mine.find((r) => r.year === YEAR && r.state === 'SELF');
    if (!mine) continue;
    const r = await A[k]('GET', `/competency/reviews/${mine.id}`);
    await A[k]('PUT', `/competency/reviews/${mine.id}/self`, { submit: true, rows: r.rows.map((x, i) => ({ competencyId: x.competencyId, level: Math.max(1, Math.min(5, x.required + (i % 4 === 1 ? 1 : 0))), evidence: i % 3 ? '' : 'Minh chứng trong hồ sơ dự án mẫu và báo cáo tháng' })) });
    count('competencySelf');
  }
  for (const k of ['director', 'head', 'finChief', 'admHead', 'sales', 'admHr']) {
    for (const t of (await A[k]('GET', '/competency/reviews')).team.filter((x) => x.year === YEAR && x.state === 'MANAGER')) {
      if (t.name.includes('Pháp chế')) continue;
      const r = await A[k]('GET', `/competency/reviews/${t.id}`);
      if (!r.can.manager) continue;
      await A[k]('PUT', `/competency/reviews/${t.id}/manager`, { submit: true, note: 'Đã trao đổi 1–1; thống nhất mục tiêu phát triển năm sau', rows: r.rows.map((x, i) => ({ competencyId: x.competencyId, level: Math.max(1, (x.self ?? x.required) - (i === 2 ? 1 : 0)) })) });
      count('competencyManager');
    }
  }
  for (const [k, title, method, dueOn] of [['qs', 'Thành thạo bóc khối lượng trên mô hình BIM', 'COURSE', '2027-05-31'], ['site2', 'Kèm cặp giám sát kết cấu nhà cao tầng', 'COACHING', '2027-04-30'], ['dealer', 'Nắm chắc quy định bán nhà ở xã hội', 'ON_JOB', '2027-03-31']]) {
    const goals = await A.admHr('GET', `/competency/idp/${id[k]}`);
    if ((goals.goals ?? goals).length) continue;
    await A.admHr('POST', `/competency/idp/${id[k]}`, { title, method, dueOn });
    count('idpGoals');
  }
  for (const [seat, k, readiness, note] of [['HOME-PMO-01', 'qs', 'ONE_YEAR', 'Nắm chắc hợp đồng, chi phí; cần thêm kinh nghiệm điều hành hiện trường'], ['HOME-PMO-01', 'site1', 'TWO_YEARS', 'Giỏi hiện trường; cần bồi dưỡng quản lý chi phí'], ['HOME-FIN-01', 'finClerk', 'TWO_YEARS', 'Cần chứng chỉ Kế toán trưởng'], ['HOME-ADM-01', 'admHr', 'ONE_YEAR', 'Đã kèm cặp các việc tổng hợp, báo cáo']]) {
    await A.admHead('PUT', '/ops/succession', { positionCode: seat, userId: id[k], readiness, note });
  }
}

// ── Training plan and courses held (QT-NS-04) ───────────────────────────────────────────────────────────────────
const COURSES = [
  ['Ứng dụng AI trong công việc văn phòng – mức 2', 'INTERNAL', 1, [], 'Nhân sự số AI-04 và phòng HC-TH', 8, 0],
  ['Quản lý dự án theo chuẩn PMP', 'EXTERNAL', 2, ['head', 'qs'], 'Viện Quản lý dự án Việt Nam', 40, 24_000_000],
  ['Cập nhật Luật Đất đai, Luật Nhà ở 2024 và văn bản hướng dẫn', 'EXTERNAL', 2, ['legal', 'admLegal'], 'Đoàn Luật sư tỉnh Bắc Ninh', 8, 6_000_000],
  ['Gia hạn chứng chỉ huấn luyện an toàn lao động nhóm 2', 'CERTIFICATE', 3, ['site2'], 'Trung tâm huấn luyện ATVSLĐ Bắc Ninh', 16, 2_500_000],
  ['Kế toán quản trị và lập dòng tiền dự án bất động sản', 'EXTERNAL', 3, ['finChief', 'finClerk'], 'Hội Kế toán và Kiểm toán Việt Nam', 24, 12_000_000],
  ['Kỹ năng tư vấn bán nhà ở xã hội', 'INTERNAL', 3, ['sales', 'dealer', 'marketing'], 'Phòng Kinh doanh', 12, 0],
];
async function training() {
  let plan = await A.admHr('GET', `/training/plans/${YEAR}`);
  if (!plan.items.length) {
    for (const [title, kind, quarter, who, provider, hours, cost] of COURSES) await A.admHr('POST', `/training/plans/${YEAR}/items`, { title, kind, quarter, userIds: who.map((k) => id[k]), provider, hours, cost });
    await A.admHr('POST', `/training/plans/${YEAR}/submit`);
    await drain(['TRAINING_PLAN']);
    plan = await A.admHr('GET', `/training/plans/${YEAR}`);
    count('trainingPlan');
  }
  const item = (t) => plan.items.find((i) => i.title === t)?.id ?? null;
  const HELD = [
    ...['head', 'qs', 'site1', 'finClerk', 'admHr', 'dealer'].map((k) => [k, COURSES[0][0], '2026-04-16', '2026-04-17', 8, 0, null, 'Hoàn thành, đạt bài kiểm tra mức 2']),
    ['head', COURSES[1][0], '2026-07-06', '2026-08-14', 40, 12_000_000, '2028-08-31', 'Đạt, có chứng nhận hoàn thành'],
    ['legal', COURSES[2][0], '2026-06-12', '2026-06-12', 8, 3_000_000, null, 'Nắm các điểm mới về giao đất, cho thuê đất'],
    ['admLegal', COURSES[2][0], '2026-06-12', '2026-06-12', 8, 3_000_000, null, 'Nắm các điểm mới về giao đất, cho thuê đất'],
    ['finClerk', COURSES[4][0], '2026-09-07', '2026-09-25', 24, 6_000_000, null, 'Đạt'],
  ];
  for (const [k, course, fromDay, toDay, hours, cost, committedUntil, result] of HELD) {
    const f = await A.admHr('GET', `/staff/${id[k]}`);
    if (f.trainings.some((t) => t.course === course)) continue;
    await A.admHr('POST', `/staff/${id[k]}/trainings`, { course, provider: COURSES.find((c) => c[0] === course)[4], fromDay, toDay, hours, cost, committedUntil, result, planItemId: item(course) });
    count('trainings');
  }
  await drain(['TRAINING_CONTRACT']);
  const ev = (await A.admHr('GET', '/training/evaluations')).rows.find((r) => r.userId === id.head && r.course === COURSES[1][0]);
  if (ev) await A.director('PUT', `/training/evaluations/${ev.id}`, { evaluation: 'Áp dụng tốt vào lập kế hoạch tổng thể dự án mẫu; báo cáo tiến độ rõ ràng hơn.' });
}

// ── Department year plans and monthly work plans (Phụ lục L) ────────────────────────────────────────────────────
const DEPT_HEAD = { PMO: 'head', FIN: 'finChief', ADM: 'admHead', SAL: 'sales', IC: 'control' };
async function deptPlans() {
  for (const [dept, k] of Object.entries(DEPT_HEAD)) {
    const p = await A[k]('GET', `/dept-plans/${dept}/${YEAR}`);
    if (!p.exists || p.actions.some((a) => a.done)) continue;
    for (const a of p.actions.filter((x) => x.quarter === 1 || x.quarter === 2)) await A[k]('POST', `/dept-plans/actions/${a.id}/done`, { done: true });
    count('deptPlans');
  }
}

const GOALS = {
  qs: ['Hồ sơ thanh toán gói G01, G03 trình đúng hạn', 'Cập nhật dự toán điều chỉnh gói G07'],
  site1: ['Nghiệm thu đúng kế hoạch phần móng tòa OXH-03', 'Không để tồn hồ sơ chất lượng quá 3 ngày'],
  site2: ['Giám sát phần thân tòa OXH-03 đúng tiến độ', 'Đủ nhật ký công trường hằng ngày'],
  mep: ['Hoàn thành thiết kế điều chỉnh cấp điện tuyến N1', 'Nghiệm thu cống D800 tuyến D2'],
  design: ['Phê duyệt bản vẽ thi công tầng điển hình', 'Đóng 100% yêu cầu làm rõ kỹ thuật tồn'],
  legal: ['Nộp hồ sơ điều chỉnh quy hoạch 1/500', 'Báo cáo Sở Xây dựng quý IV đúng hạn'],
  head: ['Bám tiến độ tổng thể dự án mẫu trong ±5 điểm', 'Chốt nhà thầu gói G08'],
  finChief: ['Khoá sổ tháng 10 đúng ngày 10', 'Hồ sơ giải ngân đợt 4 hạn mức BIDV'],
  sales: ['Chuẩn bị mở bán đợt 1 tòa A', 'Tuyển đủ chuyên viên kinh doanh'],
  dealer: ['Chăm sóc 120 khách hàng tiềm năng', 'Soạn bộ hồ sơ mẫu hợp đồng mua bán'],
  marketing: ['Ra mắt trang dự án mẫu', 'Chạy chiến dịch quảng cáo mở bán đợt 1'],
  admHead: ['Chốt công, lương đúng lịch', 'Hoàn thành kiểm kê tài sản cuối năm'],
  admLegal: ['Rà soát 100% hợp đồng theo ngưỡng', 'Cập nhật sổ tuân thủ pháp luật mới'],
  admIt: ['Đưa phân hệ Vận hành vào dùng', 'Sao lưu dữ liệu hằng tuần'],
  control: ['Kiểm tra quy trình thanh toán quý IV', 'Cập nhật sổ rủi ro Khối'],
};
const WORK = {
  qs: ['Lập hồ sơ thanh toán đợt 3 gói G03', 'Đối chiếu khối lượng phát sinh gói G07 với nhà thầu', 'Cập nhật bảng theo dõi hợp đồng tư vấn'],
  site1: ['Nghiệm thu móng trục 8-16 tòa OXH-03', 'Kiểm tra biện pháp an toàn giàn giáo tầng 6', 'Tổng hợp hồ sơ chất lượng tháng'],
  site2: ['Giám sát đổ bê tông sàn tầng 6', 'Lập báo cáo tuần phần thân', 'Kiểm tra vật liệu thép đầu vào'],
  mep: ['Duyệt bản vẽ shop cấp điện tuyến N1', 'Nghiệm thu cống D800 đoạn 2', 'Lập kế hoạch thử áp đường ống cấp nước'],
  design: ['Trình phê duyệt bản vẽ tầng điển hình', 'Trả lời 6 yêu cầu làm rõ của nhà thầu G03', 'Rà soát thiết kế cảnh quan khu A'],
  legal: ['Nộp hồ sơ điều chỉnh quy hoạch tại Sở Xây dựng', 'Soạn báo cáo tình hình triển khai dự án quý IV', 'Theo dõi văn bản trả lời của UBND huyện'],
  head: ['Chủ trì họp dự án tháng 11', 'Duyệt kế hoạch thi công phần thân tháng 12', 'Đánh giá nhà thầu gói G05'],
  finChief: ['Khoá sổ và duyệt báo cáo tài chính tháng 10', 'Hoàn thiện hồ sơ giải ngân đợt 4', 'Rà soát kế hoạch dòng tiền 6 tháng'],
  sales: ['Duyệt kịch bản mở bán đợt 1', 'Phỏng vấn ứng viên kinh doanh', 'Họp đại lý phân phối'],
  dealer: ['Gọi lại khách hàng đăng ký tham quan', 'Cập nhật bảng hàng tòa A', 'Chuẩn bị hồ sơ mẫu hợp đồng'],
  marketing: ['Thiết kế trang đích dự án mẫu', 'Lên lịch bài đăng mạng xã hội tháng 12', 'Đo hiệu quả quảng cáo tuần'],
  admHead: ['Duyệt bảng công tháng 10', 'Lập kế hoạch kiểm kê tài sản', 'Tổ chức đào tạo AI mức 2 đợt 2'],
  admLegal: ['Rà soát hợp đồng tư vấn giám sát G05', 'Cập nhật sổ văn bản pháp luật mới tháng 11', 'Soạn quy chế bảo vệ dữ liệu cá nhân'],
  admIt: ['Cấu hình ma trận duyệt Vận hành', 'Đào tạo dùng chấm công trên điện thoại', 'Kiểm tra sao lưu'],
  control: ['Kiểm tra chọn mẫu 20 đề nghị chi', 'Cập nhật sổ rủi ro quý IV', 'Theo dõi kiến nghị sau kiểm soát'],
};
async function workPlan(k, month, flow) {
  const mine = await A[k]('GET', `/work-plans/mine?month=${month}`);
  if (mine.plan && flow !== 'resume') return mine.plan;
  const planId = mine.plan?.id ?? (await A[k]('POST', '/work-plans', { month })).id;
  let plan = await A[k]('GET', `/work-plans/${planId}`);
  if (plan.state === 'DRAFT' && !plan.items.length) {
    await A[k]('PUT', `/work-plans/${planId}`, { goals: GOALS[k].map((text) => ({ text })), aiUses: [{ text: 'Nhân sự số soạn báo cáo tuần', hours: 3 }], risks: k === 'mep' ? [{ text: 'Thiết bị thử áp về chậm', help: 'Phòng QLDA đôn đốc nhà cung cấp' }] : [] });
    const actions = await A[k]('GET', `/work-plans/dept-actions?month=${month}`);
    const last = month === '2026-10' ? 31 : 30;
    for (const [i, title] of WORK[k].entries()) {
      const due = `${month}-${String(Math.min(last, 8 + i * 9)).padStart(2, '0')}`;
      await A[k]('POST', '/work-plans/items', { month, title, result: 'Biên bản, hồ sơ hoặc báo cáo đính kèm', dueOn: due, week: Math.min(5, 1 + Math.floor((8 + i * 9) / 7)), goal: i % GOALS[k].length, ...(i === 0 && actions[0] && { actionId: actions[0].value }) });
    }
    plan = await A[k]('GET', `/work-plans/${planId}`);
  }
  if (flow === 'draft') return plan;
  if (plan.state === 'DRAFT') await A[k]('POST', `/work-plans/${planId}/submit`);
  count(`workPlans${month}`);
  return plan;
}
async function workItems(k, planId, month) {
  const boss = HEAD_OF[W[k].seat];
  const plan = await A[k]('GET', `/work-plans/${planId}`);
  if (plan.state !== 'APPROVED') return;
  const items = plan.items.filter((i) => i.state === 'TODO');
  if (items.length < plan.items.length) return;
  for (const [i, it] of items.entries()) {
    const closing = month === '2026-10' || i === 0;
    if (!closing && i === 2) continue;
    await A[k]('POST', `/work-plans/items/${it.id}/state`, { state: 'DOING' });
    if (!closing) continue;
    await A[k]('POST', `/work-plans/items/${it.id}/state`, { state: 'REVIEW', note: 'Đã hoàn thành, hồ sơ đính kèm trong thư mục dự án' });
    if (month === '2026-11' && k === 'site2') continue;
    await A[boss]('POST', `/work-plans/items/${it.id}/state`, { state: 'DONE', note: 'Đạt' });
  }
  if (month === '2026-10') {
    await A[k]('POST', `/work-plans/${planId}/review`, { score: Math.round(spread(k, 80, 95)), note: 'Hoàn thành các việc phải xong trong tháng' });
    await A[boss]('POST', `/work-plans/${planId}/confirm`, { score: Math.round(spread(k, 78, 92)), note: 'Thống nhất kết quả tháng' });
  }
}
async function workPlans() {
  const october = ['qs', 'site1', 'mep', 'legal', 'dealer', 'admLegal'];
  const november = ['head', 'qs', 'site1', 'site2', 'mep', 'design', 'legal', 'finChief', 'sales', 'dealer', 'marketing', 'admHead', 'admLegal', 'control'];
  // October is closed before November starts, or November would carry October's open work over.
  for (const k of october) await workPlan(k, '2026-10');
  await drain(['WORK_PLAN']);
  for (const k of october) await workItems(k, (await A[k]('GET', '/work-plans/mine?month=2026-10')).plan.id, '2026-10');
  for (const k of november) await workPlan(k, '2026-11');
  await workPlan('admIt', '2026-11', 'draft');
  await drain(['WORK_PLAN'], (a) => a.title.includes('11/2026') && (a.title.includes('Lê Quang Huy') || a.title.includes('Marketing')));
  for (const k of november) await workItems(k, (await A[k]('GET', '/work-plans/mine?month=2026-11')).plan.id, '2026-11');
  // The head hands a deliverable down to an engineer: it lands in that person's plan.
  const s2 = await A.site2('GET', '/work-plans/mine?month=2026-11');
  if (s2.plan && !(await A.site2('GET', `/work-plans/${s2.plan.id}`)).items.some((i) => i.title.startsWith('Kiểm tra hồ sơ hoàn công'))) {
    await A.head('POST', '/work-plans/items', { month: '2026-11', userId: id.site2, title: 'Kiểm tra hồ sơ hoàn công phần móng tòa OXH-03', result: 'Danh mục hồ sơ còn thiếu', dueOn: '2026-11-28', week: 4 });
  }
}

// ── Khối meetings and their conclusions (OP-07) ─────────────────────────────────────────────────────────────────
const MEETING_NOTES = {
  EXECUTIVE: ['Giao ban điều hành tuần', ['Tiến độ gói G03 đạt kế hoạch, G07 chậm 6 ngày do mặt bằng tuyến N2', 'Dòng tiền tháng tới đủ chi theo kế hoạch', 'Tuyển dụng kỹ sư M&E đang phỏng vấn']],
  PROJECT: ['Họp dự án tháng – dự án mẫu', ['Rà soát tiến độ và chi phí các gói G01–G08', 'Điều chỉnh kế hoạch thi công phần thân', 'Phát sinh trong thẩm quyền gói G07']],
  BSC: ['Họp BSC quý 2 năm tài chính 2026', ['Kết quả BSC quý 2: Khối đạt 96 điểm', 'Xếp loại KPI và đề xuất P3', 'Kế hoạch quý 3']],
  OTHER: ['Họp rủi ro – tuân thủ quý', ['Rủi ro chậm bàn giao mặt bằng tuyến N2', 'Tuân thủ quy định bảo vệ dữ liệu cá nhân', 'Kế hoạch kiểm soát quý IV']],
};
const CONCLUSIONS = {
  EXECUTIVE: [['Đôn đốc nhà thầu G07 bổ sung nhân lực tuyến N2', 'head', 7], ['Cập nhật kế hoạch dòng tiền 6 tháng trước họp tuần sau', 'finChief', 5], ['Hoàn tất phỏng vấn kỹ sư M&E', 'admHr', 10]],
  PROJECT: [['Trình phê duyệt điều chỉnh cao độ nút giao N3', 'design', 14], ['Lập hồ sơ thanh toán đợt 3 gói G03', 'qs', 10], ['Kiểm tra an toàn giàn giáo toàn công trường', 'site1', 5]],
  BSC: [['Công bố xếp loại KPI quý 2 cho từng người', 'admHead', 5], ['Rà soát lại chỉ tiêu nghiệm thu của giám sát', 'head', 20]],
  OTHER: [['Cập nhật sổ rủi ro Khối sau họp', 'control', 7], ['Hoàn thiện quy chế bảo vệ dữ liệu cá nhân', 'admLegal', 30]],
};
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
async function meetings() {
  const today = new Date().toISOString().slice(0, 10);
  for (const month of ['2026-10', '2026-11']) {
    const cal = await A.admHr('GET', `/ops-meetings?month=${month}`);
    const picks = cal.planned.filter((p) => p.kind !== 'EXECUTIVE' || ['2026-10-12', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].includes(p.date)).filter((p) => p.date <= today);
    for (const p of picks) {
      const [title, agenda] = MEETING_NOTES[p.kind];
      const chair = p.kind === 'OTHER' ? 'control' : 'director';
      const actions = (CONCLUSIONS[p.kind] ?? []).map(([content, owner, days]) => ({ content, ownerId: id[owner], dueOn: addDay(p.date, days) }));
      actions.push({ content: 'Phòng Kế toán – Tài chính báo cáo số dư tiền và hạn mức còn lại', unit: 'FIN', dueOn: addDay(p.date, 3) });
      actions.push({ content: p.kind === 'PROJECT' ? 'Thống nhất giữ mốc cất nóc tòa OXH-03 ngày 30/01/2027' : 'Thống nhất ưu tiên vốn cho gói G03, G07', decision: true });
      const m = await A.admHr('POST', '/ops-meetings', {
        kind: p.kind, seriesId: p.seriesId, ...(p.kind === 'PROJECT' && { projectCode: P }), heldOn: p.date, startsAt: p.startsAt, durationMin: p.durationMin, chairId: id[chair],
        title, attendees: 'Ban Giám đốc Khối, trưởng các phòng', agenda: agenda.map((x, i) => `${i + 1}. ${x}`).join('\n'),
        notes: `${agenda.join('. ')}. Các phòng báo cáo, Giám đốc Khối kết luận như dưới.`, actions,
      });
      if (p.date < today) await A[chair]('POST', `/ops-meetings/${m.id ?? m}/confirm`);
      count('meetings');
    }
  }
  // Owners report what they finished; what is left past its date becomes the overdue follow-up list.
  const reg = await A.admHr('GET', '/ops-meetings/register');
  for (const t of reg.tasks.filter((x) => !x.doneAt && x.dueOn < '2026-11-10')) {
    const owner = Object.keys(W).find((k) => W[k].name === t.owner);
    if (!owner || spread(t.id, 0, 1) < 0.25) continue;
    await A[owner]('POST', `/meetings/actions/${t.id}/done`, { note: 'Đã xong, báo cáo tại họp tuần' });
    count('meetingTasksDone');
  }
}

// ── Assets and vehicles (OP-05) ─────────────────────────────────────────────────────────────────────────────────
const ASSETS = [
  ['VEHICLE', 'Ô tô Toyota Fortuner 2.4AT 7 chỗ', { plate: '99A-686.88', purchasedOn: '2024-03-15', cost: 1_150_000_000, fuelNorm: 9.5, serviceEveryDays: 180, nextServiceOn: '2026-12-05', misaCode: '2113-0001' }],
  ['VEHICLE', 'Ô tô Ford Transit 16 chỗ', { plate: '99B-022.45', purchasedOn: '2023-08-10', cost: 950_000_000, fuelNorm: 12, serviceEveryDays: 120, nextServiceOn: '2026-11-18', misaCode: '2113-0002' }],
  ['IT', 'Máy tính xách tay Dell Latitude 5440', { serial: 'DL5440-7HX21', purchasedOn: '2025-02-20', cost: 23_500_000, holder: 'qs' }],
  ['IT', 'Máy tính xách tay Dell Latitude 5440', { serial: 'DL5440-7HX22', purchasedOn: '2025-02-20', cost: 23_500_000, holder: 'site1', unconfirmed: true }],
  ['IT', 'MacBook Air M3 13 inch', { serial: 'C02MBA-M3-018', purchasedOn: '2025-06-12', cost: 28_900_000, holder: 'director' }],
  ['IT', 'Máy tính để bàn HP ProDesk 400 G9', { serial: 'HP400G9-5521', purchasedOn: '2024-09-05', cost: 16_800_000, holder: 'finClerk' }],
  ['IT', 'Máy in đa năng Canon imageRUNNER 2425', { serial: 'CNR2425-0091', purchasedOn: '2024-01-18', cost: 32_000_000, serviceEveryDays: 90, nextServiceOn: '2026-11-20', location: 'Phòng Hành chính – Tổng hợp' }],
  ['FIXED', 'Máy phát điện dự phòng Denyo 45kVA', { serial: 'DCA-45SPI-3318', purchasedOn: '2022-05-10', cost: 285_000_000, serviceEveryDays: 180, nextServiceOn: '2027-01-10', location: 'Tầng hầm văn phòng', misaCode: '2112-0003' }],
  ['FIXED', 'Máy toàn đạc điện tử Leica TS07', { serial: 'LTS07-110245', purchasedOn: '2023-04-02', cost: 165_000_000, holder: 'site2', misaCode: '2112-0004' }],
  ['TOOL', 'Máy chiếu Epson EB-X51', { serial: 'EBX51-4410', purchasedOn: '2024-11-11', cost: 11_900_000, location: 'Phòng họp tầng 3' }],
  ['TOOL', 'Bộ bàn ghế phòng họp 12 chỗ', { purchasedOn: '2023-02-01', cost: 18_000_000, location: 'Phòng họp tầng 3' }],
  ['TOOL', 'Máy hủy tài liệu Silicon PS-812C', { serial: 'PS812C-0021', purchasedOn: '2019-03-01', cost: 4_500_000, location: 'Kho văn phòng', dispose: true }],
  ['SOFTWARE', 'Bản quyền Microsoft 365 Business Standard (20 người)', { purchasedOn: '2026-04-01', cost: 62_400_000, location: 'Quản lý trên cổng Microsoft' }],
  ['SOFTWARE', 'Phần mềm dự toán G8 (bản quyền 1 máy)', { purchasedOn: '2025-03-10', cost: 9_500_000, holder: 'qs' }],
];
async function assets() {
  let list = await A.admHr('GET', '/assets');
  const rows = list.items ?? list.rows ?? list;
  if (!rows.length) {
    for (const [kind, name, o] of ASSETS) {
      const { holder, unconfirmed, dispose, ...data } = o;
      const a = await A.admHr('POST', '/assets', { kind, name, departmentCode: 'ADM', location: data.location ?? 'Văn phòng Khối Home', note: 'Tài sản mẫu', ...data });
      if (holder) {
        await A.admHr('POST', `/assets/${a.id}/handover`, { toUserId: id[holder], on: '2026-03-02', note: 'Bàn giao kèm sạc, túi' });
        if (!unconfirmed) {
          const ev = (await A.admHr('GET', `/assets/${a.id}`)).events.find((e) => e.kind === 'HANDOVER');
          await A[holder]('POST', `/assets/events/${ev.id}/confirm`);
        }
      }
      if (kind === 'VEHICLE') await A.admHr('POST', `/assets/${a.id}/service`, { kind: 'SERVICE', on: '2026-06-05', cost: 4_800_000, note: 'Bảo dưỡng định kỳ 40.000 km tại đại lý' });
      if (name.includes('Transit')) await A.admHr('POST', `/assets/${a.id}/service`, { kind: 'REPAIR', on: '2026-09-20', cost: 12_500_000, note: 'Thay má phanh, bảo dưỡng hộp số' });
      if (name.includes('Canon')) await A.admHr('POST', `/assets/${a.id}/service`, { kind: 'SERVICE', on: '2026-08-20', cost: 850_000, note: 'Vệ sinh, thay trống mực' });
      if (dispose) {
        await upload(A.admHr, 'asset', a.id, 'BB-danh-gia-thanh-ly-may-huy-tai-lieu.pdf', ['BIEN BAN DANH GIA TAI SAN DE NGHI THANH LY', 'May huy tai lieu Silicon PS-812C', 'Hong motor, chi phi sua cao hon gia tri con lai', 'Gia tri thu hoi de nghi: 300.000 dong']);
        await A.admHr('POST', `/assets/${a.id}/dispose`, { value: 300_000, reason: 'Hỏng motor, sửa chữa không kinh tế' });
      }
      count('assets');
    }
    await drain(['ASSET'], (a) => at(a, 'HOME-ADM-01'));
    list = await A.admHr('GET', '/assets');
  }
  const all = list.items ?? list.rows ?? list;
  const fortuner = all.find((a) => a.name.includes('Fortuner'));
  const transit = all.find((a) => a.name.includes('Transit'));
  const trips = await A.admHr('GET', '/assets/trips');
  const have = new Set((trips.items ?? trips.rows ?? trips).map((t) => t.purpose));
  const TRIPS = [
    ['site1', 'Kiểm tra hiện trường gói G03 cùng tư vấn giám sát', 'Công trường dự án mẫu – Yên Phong', P, false, '2026-11-05T07:30', '2026-11-05T17:00', 3, fortuner, [24_310, 24_430, 12.5, 310_000, 70_000]],
    ['legal', 'Nộp hồ sơ điều chỉnh quy hoạch 1/500 tại Sở Xây dựng', 'Sở Xây dựng Bắc Ninh', P, true, '2026-11-12T08:00', '2026-11-12T11:30', 2, fortuner, [24_430, 24_488, 7.8, 195_000, 0]],
    ['head', 'Đưa đoàn kiểm tra chất lượng của Sở Xây dựng thăm công trường', 'Công trường dự án mẫu – Yên Phong', P, true, '2026-11-18T08:00', '2026-11-18T16:00', 12, transit, [86_100, 86_196, 13.1, 325_000, 40_000]],
    ['director', 'Họp với UBND tỉnh về tiến độ dự án mẫu', 'UBND tỉnh Bắc Ninh', P, true, '2026-11-25T08:00', '2026-11-25T11:30', 3, fortuner, null],
    ['sales', 'Đưa khách hàng tham quan nhà mẫu', 'Nhà mẫu dự án – Yên Phong', P, false, '2026-11-26T09:00', '2026-11-26T12:00', 10, null, null],
    ['marketing', 'Chụp ảnh tiến độ dự án cho trang bán hàng', 'Công trường dự án mẫu – Yên Phong', P, false, '2026-11-20T13:30', '2026-11-20T17:00', 2, 'reject', null],
  ];
  for (const [who, purpose, destination, projectCode, stateBody, s, e, passengers, car, log] of TRIPS) {
    if (have.has(purpose)) continue;
    const t = await A[who]('POST', '/assets/trips', { purpose, destination, projectCode, stateBody, startsAt: `${s}:00+07:00`, endsAt: `${e}:00+07:00`, passengers });
    if (car === 'reject') await A.admHr('POST', `/assets/trips/${t.id}/reject`, { note: 'Hai xe đều đã điều đi công trường chiều 20/11' });
    else if (car) {
      await A.admHr('POST', `/assets/trips/${t.id}/dispatch`, { assetId: car.id, driver: car === transit ? 'Trần Văn Lợi (lái xe)' : 'Nguyễn Văn Tài (lái xe)' });
      if (log) await A[who]('POST', `/assets/trips/${t.id}/log`, { startKm: log[0], endKm: log[1], fuelLiters: log[2], fuelCost: log[3], otherCost: log[4] });
    }
    count('trips');
  }
  const c = await A.admHr('GET', `/assets/counts/${YEAR}`).catch(() => null);
  if (!c?.lines?.length && !c?.state) {
    await A.admHr('POST', `/assets/counts/${YEAR}`);
    const fresh = await A.admHr('GET', `/assets/counts/${YEAR}`);
    for (const [i, l] of fresh.lines.entries()) {
      if (i >= fresh.lines.length - 3) break;
      await A[i % 2 ? 'finClerk' : 'admHr']('PUT', `/assets/counts/${YEAR}/${l.assetId}`, { found: true, condition: i === 4 ? 'Trầy vỏ, hoạt động bình thường' : 'Tốt' });
    }
    count('assetCount');
  }
}

// ── Office purchases (OP-06) ────────────────────────────────────────────────────────────────────────────────────
const PURCHASES = [
  ['dealer', 'SAL', 'Mua văn phòng phẩm quý IV phòng Kinh doanh', '2026-11-05', [['Giấy A4 Double A 70gsm', 'ram', 40, 75_000], ['Bút bi Thiên Long TL-027', 'hộp', 5, 85_000], ['Sổ tay bìa da A5', 'quyển', 20, 45_000]],
    'billed', { procureRef: 'CTG-PROCURE-2026-0412', orderNo: 'PO-HTQT-2026-1188', supplier: 'Công ty TNHH Văn phòng phẩm Hồng Hà (mẫu)', supplierTaxCode: '0100100001', quotes: 1, orderedOn: '2026-11-04', receivedOn: '2026-11-07', rate: [4, 5, 4] }],
  ['qs', 'PMO', 'Mua 2 màn hình Dell 27 inch phục vụ bóc khối lượng', '2026-11-15', [['Màn hình Dell P2723DE 27 inch', 'chiếc', 2, 6_490_000]],
    'received', { procureRef: 'CTG-PROCURE-2026-0431', orderNo: 'PO-HTQT-2026-1203', supplier: 'Công ty CP Thế giới số Trần Anh (mẫu)', supplierTaxCode: '0101234567', quotes: 2, orderedOn: '2026-11-10', receivedOn: '2026-11-13', rate: [5, 4, 4] }],
  ['admLegal', 'ADM', 'Mua tủ hồ sơ chống cháy cho hồ sơ pháp lý dự án', '2026-11-30', [['Tủ hồ sơ chống cháy Hòa Phát KS-C 3 ngăn', 'chiếc', 1, 18_500_000]],
    'ordered', { procureRef: 'CTG-PROCURE-2026-0447', orderNo: 'PO-HTQT-2026-1231', supplier: 'Công ty TNHH Nội thất Hòa Phát Bắc Ninh (mẫu)', supplierTaxCode: '2300456789', quotes: 2, orderedOn: '2026-11-19' }],
  ['design', 'PMO', 'Mua máy in khổ A3 cho in bản vẽ thi công', '2026-12-05', [['Máy in laser A3 HP LaserJet M706n', 'chiếc', 1, 32_000_000]], 'approved', {}],
  ['marketing', 'SAL', 'Mua 3 ghế công thái học cho phòng Kinh doanh', '2026-12-10', [['Ghế công thái học Sihoo M57', 'chiếc', 3, 4_200_000]], 'pending', {}],
];
async function purchases() {
  const list = await A.admHr('GET', '/purchases');
  const have = (list.items ?? list.rows ?? list).map((p) => p.reason);
  for (const [who, dept, reason, neededBy, lines, until, o] of PURCHASES) {
    if (have.some((r) => r?.startsWith(reason))) continue;
    const p = await A[who]('POST', '/purchases', { reason, neededBy, lines: lines.map(([item, unit, qty, price]) => ({ item, unit, qty, price })) });
    await A[who]('POST', `/purchases/${p.id}/submit`);
    await drain(['PURCHASE'], (a) => until === 'pending' && a.title.includes(reason.slice(0, 30)));
    if (until === 'pending' || until === 'approved') { count('purchases'); continue; }
    const amount = lines.reduce((s, [, , q, pr]) => s + q * pr, 0);
    await A.admHr('POST', '/purchases/send', { ids: [p.id], procureRef: o.procureRef });
    await A.admHr('POST', `/purchases/${p.id}/order`, { orderNo: o.orderNo, supplier: o.supplier, supplierTaxCode: o.supplierTaxCode, amount, quotes: o.quotes, orderedOn: o.orderedOn });
    if (o.receivedOn) {
      await A[who]('POST', `/purchases/${p.id}/receive`, { receivedOn: o.receivedOn, ok: true, note: 'Đủ số lượng, đúng chủng loại' });
      await A.admHr('POST', `/purchases/${p.id}/rate`, { quality: o.rate[0], delivery: o.rate[1], price: o.rate[2] });
    }
    // The drafted spend request is left for finance to take on; this script does not touch finance.
    if (until === 'billed') await A.admHr('POST', `/purchases/${p.id}/bill`);
    count('purchases');
  }
}

// ── Records office (OP-04) ──────────────────────────────────────────────────────────────────────────────────────
async function letters() {
  const all = async () => (await A.admHr('GET', '/office/letters')).letters;
  let rows = await all();
  const find = (subject) => rows.find((l) => l.subject === subject);
  const IN = [
    [{ receivedOn: '2026-11-16', issuedOn: '2026-11-13', number: '1520/SXD-QLN', counterpart: 'Sở Xây dựng tỉnh Bắc Ninh', subject: 'V/v báo cáo tình hình triển khai dự án nhà ở xã hội quý IV/2026', kind: 'LETTER', projectCode: P, fromState: true, urgent: true },
      { assigneeId: id.legal, helperIds: [id.admLegal], due: '2026-11-28', note: 'Phối hợp phòng QLDA lấy số liệu tiến độ' }],
    [{ receivedOn: '2026-11-05', issuedOn: '2026-11-04', number: '215/CV-HBM', counterpart: 'Công ty CP Xây dựng Hòa Bình Minh', subject: 'Đề nghị thanh toán đợt 1 gói G03', kind: 'SUBMISSION', projectCode: P },
      { assigneeId: id.qs, helperIds: [id.finClerk], due: '2026-11-25' }, ['qs', 'Đã kiểm tra hồ sơ, chuyển Kế toán – Tài chính lập đề nghị chi; phần vượt thẩm quyền chờ Tập đoàn.']],
    [{ receivedOn: '2026-11-09', issuedOn: '2026-11-06', number: '3381/BIDV.BN-KHDN', counterpart: 'Ngân hàng BIDV – CN Bắc Ninh', subject: 'Thông báo điều chỉnh lãi suất cho vay từ 01/12/2026', kind: 'NOTICE' },
      { assigneeId: id.finChief, helperIds: [], due: '2026-11-24', note: 'Tính lại chi phí lãi vay trong kế hoạch dòng tiền' }],
    [{ receivedOn: '2026-11-23', issuedOn: '2026-11-20', number: '842/GM-UBND', counterpart: 'UBND huyện Yên Phong', subject: 'Giấy mời họp bàn giao hạ tầng kỹ thuật khu dân cư', kind: 'INVITATION', projectCode: P, fromState: true }],
  ];
  for (const [b, assign, close] of IN) {
    let l = find(b.subject);
    if (!l) { await A.admHr('POST', '/office/letters/in', { fromState: false, urgent: false, confidential: false, ...b }); count('letters'); rows = await all(); l = find(b.subject); }
    if (assign && !l.assignee) await A.director('POST', `/office/letters/${l.id}/assign`, assign);
    if (close && !['DONE', 'ANSWERED'].includes(l.status)) await A[close[0]]('POST', `/office/letters/${l.id}/done`, { result: close[1] }).catch((e) => { if (!String(e).includes(' 409 ')) throw e; });
  }
  rows = await all();
  const sxd = find(IN[0][0].subject);
  const OUT = [
    ['legal', { kind: 'REPORT', counterpart: 'Sở Xây dựng tỉnh Bắc Ninh', subject: 'Báo cáo tình hình triển khai dự án mẫu quý IV/2026', body: 'Kính gửi Sở Xây dựng tỉnh Bắc Ninh. Công ty báo cáo tiến độ, vốn đầu tư và kế hoạch bán nhà ở xã hội của dự án mẫu như sau...', projectCode: P, replyToId: sxd.id, urgent: true, confidential: false, legalReview: false }, true],
    ['qs', { kind: 'LETTER', counterpart: 'Công ty TNHH Hạ tầng Đông Đô', subject: 'Đề nghị bổ sung hồ sơ khối lượng phát sinh gói G07', body: 'Đề nghị nhà thầu bổ sung bản vẽ hoàn công và nhật ký thi công đoạn tuyến N2.', projectCode: P, urgent: false, confidential: false, legalReview: false }, false],
  ];
  for (const [who, b, issue] of OUT) {
    let l = find(b.subject);
    if (!l) {
      const o = await A[who]('POST', '/office/letters/out', b);
      await A[who]('POST', `/office/letters/${o.id}/submit`);
      count('letters');
      if (issue) {
        await drain(['LETTER_OUT']);
        await A.admHr('POST', `/office/letters/${o.id}/issue`, { issuedOn: '2026-11-23', stamped: true, copies: 2 });
      }
    }
  }
  const seal = await A.admHr('GET', `/office/seal?year=${YEAR}`);
  if (!seal.some((x) => x.document?.startsWith('Biên bản nghiệm thu móng'))) await A.admHr('POST', '/office/seal', { usedOn: '2026-11-18', document: 'Biên bản nghiệm thu móng tòa OXH-03 (3 bản)', signer: 'Giám đốc Khối Home', copies: 3 });
  const recs = await A.admHr('GET', `/office/records?year=${YEAR}`);
  if (!recs.records.length) {
    const rec = await A.admHr('POST', '/office/records', { year: YEAR, title: 'Hồ sơ công văn đi, đến năm 2026', department: 'ADM', retentionYears: 10, place: 'Tủ 02 – Phòng Hành chính – Tổng hợp' });
    const prj = await A.admHr('POST', '/office/records', { year: YEAR, title: 'Hồ sơ pháp lý, báo cáo cơ quan nhà nước – dự án mẫu', department: 'PMO', projectCode: P, place: 'Tủ chống cháy – Phòng Pháp chế' });
    rows = await all();
    await A.admHr('PUT', `/office/letters/${find(IN[1][0].subject).id}/record`, { recordId: rec.id });
    const out = find(OUT[0][1].subject);
    if (out) await A.admHr('PUT', `/office/letters/${out.id}/record`, { recordId: prj.id });
    count('recordFiles', 2);
  }
}

// ── Staff reports and the weekly executive report ───────────────────────────────────────────────────────────────
async function reports() {
  for (const [kind, period, send] of [['MONTH', '2026-09', true], ['QUARTER', '2026-Q2', true], ['MONTH', '2026-10', false]]) {
    const list = await A.admHr('GET', `/ops/staff-reports?kind=${kind}`);
    let r = list.rows.find((x) => x.period === period);
    if (r?.approvedAt || (r && !send)) continue;
    if (!r) r = await A.admHr('POST', '/ops/staff-reports', { kind, period });
    else await A.admHr('POST', `/ops/staff-reports/${r.id}/refresh`);
    await A.admHr('PATCH', `/ops/staff-reports/${r.id}`, { note: period === '2026-10' ? 'Tháng 10: tuyển 1 chuyên viên kinh doanh, 1 người nộp đơn nghỉ việc; chờ trưởng phòng bổ sung nhận xét.' : 'Nhân sự ổn định; công, lương chốt đúng lịch; không có vi phạm nội quy nghiêm trọng.' });
    if (send) await A.admHead('POST', `/ops/staff-reports/${r.id}/approve`);
    count('staffReports');
  }
  const weeks = await A.admHr('GET', '/ops/exec-reports');
  for (const [week, send] of [['2026-11-09', true], ['2026-11-16', true], ['2026-11-23', false]]) {
    const r = weeks.find((x) => x.week === week);
    if (r?.sentAt || (r && !send)) continue;
    await A.admHr('PATCH', `/ops/exec-reports/${week}`, {
      decisions: '1. Phê duyệt điều chỉnh cao độ nút giao N3 (phòng QLDA trình).\n2. Chọn phương án vốn cho gói G07: dùng hạn mức BIDV (Kế toán – Tài chính trình).\n3. Duyệt tuyển kỹ sư M&E thứ hai.',
      risks: 'Mặt bằng tuyến N2 bàn giao chậm có thể làm G07 trễ 2 tuần. Hạn mức Vietcombank đến hạn 15/12, cần hồ sơ tái tục.',
    });
    if (send) await A.admHr('POST', `/ops/exec-reports/${week}/send`);
    count('execReports');
  }
}

const STEPS = [
  ['staffFiles', staffFiles], ['payProfiles', payProfiles], ['grades', grades],
  ['kpi Q1', () => kpiCycle(1, true)], ['kpi Q2', () => kpiCycle(2, true)], ['kpi Q3', () => kpiCycle(3, false)],
  ['hiring', hiring], ['payProfiles (new hires)', payProfiles], ['probation', probation], ['attendance', attendance],
  ['payroll 09', () => payroll('2026-09', true)], ['payroll 10', () => payroll('2026-10', false)], ['separation', separation],
  ['competency', competency], ['training', training], ['deptPlans', deptPlans], ['workPlans', workPlans], ['meetings', meetings],
  ['assets', assets], ['purchases', purchases], ['letters', letters], ['reports', reports],
];
for (const [name, fn] of STEPS) {
  process.stdout.write(`${name}… `);
  await fn();
  console.log('ok');
}
console.log(done);
