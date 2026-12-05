import { param } from '../../cost/control';
import { usageOf } from '../../finance/budgets';
import type { PrismaService } from '../../prisma.service';
import { addDays, dmy, vnd, type Finding, type StaffJob } from './types';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? 0 : Number(v.toString()));

/** Projects still being built or prepared; a completed or archived project is never checked. */
async function activeProjects(prisma: PrismaService) {
  return (await prisma.project.findMany({ where: { active: true, stage: { not: 'COMPLETED' } }, select: { code: true } })).map((p) => p.code);
}

/** HOME-AI-02 duty 3: clarification requests the consultant has not answered in time, design changes left waiting. */
const designQuestions: StaffJob = {
  staff: 'HOME-AI-02', key: 'design-questions', name: 'Câu hỏi gửi tư vấn thiết kế', hour: 8,
  write: 'Write the draft list of questions to send to the design consultants, grouped by consultant, then by project. For each overdue clarification request restate the question and ask for the answer by a new date; for each design change past its fix date or holding the site, ask for the adjusted drawings. Formal, polite Vietnamese. It is a draft for HOME-PMO-03 to sign, not a sent letter.',
  async gather({ prisma, today }) {
    const codes = await activeProjects(prisma);
    const [rfis, changes] = await Promise.all([
      prisma.rfi.findMany({ where: { projectCode: { in: codes }, status: 'OPEN' }, select: { id: true, projectCode: true, number: true, question: true, answerer: true, dueOn: true, drawing: { select: { code: true, revision: true } } } }),
      prisma.designChange.findMany({ where: { projectCode: { in: codes }, closedAt: null, status: { in: ['PENDING', 'APPROVED'] } }, select: { id: true, projectCode: true, number: true, title: true, status: true, consultant: true, fixDueOn: true, halted: true, haltLiftedAt: true, createdAt: true } }),
    ]);
    const out: Finding[] = [];
    for (const r of rfis.filter((x) => ymd(x.dueOn) < today)) {
      out.push({ text: `${r.projectCode} · RFI số ${r.number} gửi ${r.answerer}${r.drawing ? ` (bản vẽ ${r.drawing.code} rev ${r.drawing.revision})` : ''}: quá hạn trả lời từ ${dmy(r.dueOn)} — ${r.question}`, href: `/yeu-cau-lam-ro?project=${r.projectCode}&rfi=${r.id}`, project: r.projectCode });
    }
    const weekAgo = addDays(today, -7);
    for (const c of changes) {
      const who = c.consultant ? ` (${c.consultant})` : '';
      const href = `/thay-doi-thiet-ke?project=${c.projectCode}&change=${c.id}`;
      if (c.status === 'APPROVED' && c.halted && !c.haltLiftedAt) out.push({ text: `${c.projectCode} · Thay đổi thiết kế số ${c.number} «${c.title}»${who}: công trường đang dừng chờ bản vẽ điều chỉnh`, href, project: c.projectCode });
      else if (c.status === 'APPROVED' && c.fixDueOn && ymd(c.fixDueOn) < today) out.push({ text: `${c.projectCode} · Thay đổi thiết kế số ${c.number} «${c.title}»${who}: quá hạn hoàn thiện hồ sơ từ ${dmy(c.fixDueOn)}`, href, project: c.projectCode });
      else if (c.status === 'PENDING' && ymd(c.createdAt) < weekAgo) out.push({ text: `${c.projectCode} · Thay đổi thiết kế số ${c.number} «${c.title}»: chờ duyệt từ ${dmy(c.createdAt)}`, href, project: c.projectCode });
    }
    return { checked: rfis.length + changes.length, findings: out };
  },
};

/** HOME-AI-02 duty 2: sheets the site may be building from the wrong revision. */
const drawingRevisions: StaffJob = {
  staff: 'HOME-AI-02', key: 'drawing-revisions', name: 'Bản vẽ sai phiên bản', hour: 7,
  async gather({ prisma, today }) {
    const codes = await activeProjects(prisma);
    const [drawings, inspections, rfis] = await Promise.all([
      prisma.drawing.findMany({ where: { projectCode: { in: codes } }, select: { projectCode: true, code: true, name: true, revision: true, status: true, createdAt: true } }),
      prisma.inspection.findMany({ where: { projectCode: { in: codes }, status: 'REQUESTED', drawing: { status: 'SUPERSEDED' } }, select: { id: true, projectCode: true, number: true, activity: true, location: true, drawing: { select: { code: true, revision: true } } } }),
      prisma.rfi.findMany({ where: { projectCode: { in: codes }, status: 'OPEN', drawing: { status: 'SUPERSEDED' } }, select: { id: true, projectCode: true, number: true, drawing: { select: { code: true, revision: true } } } }),
    ]);
    const out: Finding[] = [];
    for (const i of inspections) out.push({ text: `${i.projectCode} · Yêu cầu nghiệm thu số ${i.number} (${i.activity}, ${i.location}) theo bản vẽ ${i.drawing!.code} rev ${i.drawing!.revision} đã bị thay thế`, href: `/nghiem-thu?project=${i.projectCode}&open=${i.id}`, project: i.projectCode });
    for (const r of rfis) out.push({ text: `${r.projectCode} · RFI số ${r.number} hỏi trên bản vẽ ${r.drawing!.code} rev ${r.drawing!.revision} đã bị thay thế`, href: `/yeu-cau-lam-ro?project=${r.projectCode}&rfi=${r.id}`, project: r.projectCode });
    const sheets = new Map<string, typeof drawings>();
    for (const d of drawings) { const k = `${d.projectCode}|${d.code}`; sheets.set(k, [...(sheets.get(k) ?? []), d]); }
    const stale = addDays(today, -3);
    for (const revs of sheets.values()) {
      const issued = revs.filter((d) => d.status === 'ISSUED');
      const latest = revs.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      const href = `/ban-ve?project=${latest.projectCode}`;
      if (issued.length > 1) out.push({ text: `${latest.projectCode} · Bản vẽ ${latest.code} «${latest.name}» có ${issued.length} phiên bản cùng phát hành (${issued.map((d) => `rev ${d.revision}`).join(', ')}); bản cũ chưa đánh dấu thay thế`, href, project: latest.projectCode });
      else if (latest.status === 'DRAFT' && issued.length && ymd(latest.createdAt) < stale) out.push({ text: `${latest.projectCode} · Bản vẽ ${latest.code} rev ${latest.revision} tải lên từ ${dmy(latest.createdAt)} chưa phát hành; công trường vẫn dùng rev ${issued[0]!.revision}`, href, project: latest.projectCode });
    }
    return { checked: drawings.length, findings: out };
  },
};

/** HOME-AI-03 duties 2 and 3: estimates under review with impossible quantities, double counting, odd prices and unknown codes. */
const estimateReview: StaffJob = {
  staff: 'HOME-AI-03', key: 'estimate-review', name: 'Báo cáo thẩm tra dự toán', hour: 8,
  write: 'Write the draft estimate review report («Báo cáo thẩm tra dự toán»), one section per estimate: a short table of exceptions (line, code, problem, estimated money impact where given), then the questions the estimator must answer. Close with the total estimated impact. HOME-PMO-04 decides; do not change or approve the estimate.',
  async gather({ prisma }) {
    const codes = await activeProjects(prisma);
    const estimates = await prisma.estimate.findMany({ where: { projectCode: { in: codes }, status: { in: ['DRAFT', 'PENDING', 'RETURNED'] } }, select: { id: true, projectCode: true, code: true, version: true } });
    const lines = await prisma.estimateLine.findMany({ where: { estimateId: { in: estimates.map((e) => e.id) } }, select: { estimateId: true, lineNo: true, code: true, name: true, storey: true, unit: true, quantity: true, unitVl: true, unitNc: true, unitM: true } });
    const workCodes = [...new Set(lines.map((l) => l.code.trim()).filter(Boolean))];
    const [peers, norms] = await Promise.all([
      prisma.estimateLine.findMany({ where: { code: { in: workCodes }, estimate: { status: { not: 'REPLACED' } } }, select: { estimateId: true, code: true, unitVl: true, unitNc: true, unitM: true } }),
      prisma.normItem.findMany({ where: { code: { in: workCodes } }, select: { code: true }, distinct: ['code'] }),
    ]);
    const known = new Set(norms.map((n) => n.code));
    const normBook = (await prisma.normItem.count()) > 0;
    type Money = Parameters<typeof num>[0];
    const price = (l: { unitVl: Money; unitNc: Money; unitM: Money }) => num(l.unitVl) + num(l.unitNc) + num(l.unitM);
    const pricesOf = new Map<string, { estimateId: string; p: number }[]>();
    for (const l of peers) { const p = price(l); if (p > 0) pricesOf.set(l.code, [...(pricesOf.get(l.code) ?? []), { estimateId: l.estimateId, p }]); }
    const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
    const est = new Map(estimates.map((e) => [e.id, e]));
    const out: Finding[] = [];
    let impact = 0;
    const seen = new Map<string, number>();
    for (const l of lines) {
      const e = est.get(l.estimateId)!;
      const at = `${e.projectCode} · ${e.code} v${e.version} dòng ${l.lineNo} ${l.code || '(không mã)'} «${l.name}»`;
      const f = (text: string) => out.push({ text: `${at}: ${text}`, href: `/du-toan/chi-tiet/${e.id}`, project: e.projectCode });
      const qty = num(l.quantity);
      if (qty <= 0) f(`khối lượng ${qty} ${l.unit}`);
      const code = l.code.trim();
      if (!code) continue;
      const key = `${l.estimateId}|${code}|${l.storey}|${l.unit}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      if (seen.get(key) === 2) f(`mã công việc lặp lại trong cùng dự toán${l.storey ? ` (tầng ${l.storey})` : ''}, nguy cơ tính trùng`);
      if (normBook && !known.has(code)) f('mã công việc không có trong thư viện định mức');
      const others = (pricesOf.get(code) ?? []).filter((x) => x.estimateId !== l.estimateId).map((x) => x.p);
      const p = price(l);
      if (p > 0 && others.length >= 3) {
        const m = median(others);
        if (Math.abs(p - m) / m > 0.3) {
          const gap = Math.round((p - m) * qty);
          impact += gap;
          f(`đơn giá ${vnd(Math.round(p))}/${l.unit} lệch ${Math.round(((p - m) / m) * 100)}% so với trung vị ${vnd(Math.round(m))} của ${others.length} dòng cùng mã; tác động ước tính ${vnd(gap)}`);
        }
      }
    }
    return { checked: lines.length, findings: out, facts: `Dự toán đang thẩm tra: ${estimates.length}; tổng tác động ước tính do đơn giá lệch: ${vnd(impact)}.${normBook ? '' : ' Thư viện định mức trống nên chưa soát mã lạ.'}` };
  },
};

/** HOME-AI-03 duty 3: estimates that cannot be priced yet, missing norms, prices or rates. */
const estimatePricing: StaffJob = {
  staff: 'HOME-AI-03', key: 'estimate-pricing', name: 'Dự toán thiếu định mức, đơn giá', hour: 7,
  async gather({ prisma }) {
    const codes = await activeProjects(prisma);
    const estimates = await prisma.estimate.findMany({ where: { projectCode: { in: codes }, status: { in: ['DRAFT', 'PENDING', 'RETURNED'] } }, select: { id: true, projectCode: true, code: true, version: true, name: true, calcStatus: true, missingPrices: true, coveragePct: true } });
    const out: Finding[] = [];
    for (const e of estimates) {
      const missing = Array.isArray(e.missingPrices) ? e.missingPrices.length : 0;
      if (e.calcStatus === 'OK' && !missing) continue;
      const why = e.calcStatus === 'NOT_RUN' ? 'chưa tính giá' : missing ? `thiếu ${missing} định mức, đơn giá hoặc hệ số` : 'tính giá bị chặn';
      out.push({ text: `${e.projectCode} · ${e.code} v${e.version} «${e.name}»: ${why}${e.coveragePct !== null ? `, độ phủ ${num(e.coveragePct)}%` : ''}`, href: `/du-toan/chi-tiet/${e.id}`, project: e.projectCode });
    }
    return { checked: estimates.length, findings: out };
  },
};

/** HOME-AI-06 duty 1: today's site logs as the draft daily report, at the end of the working day. */
const dailySiteReport: StaffJob = {
  staff: 'HOME-AI-06', key: 'daily-site-report', name: 'Báo cáo hiện trường trong ngày', hour: 17,
  write: 'Write the draft daily site report for today, one section per project and lot: work done with quantities, workforce, weather, notable notes. List the lots with no log today at the end. The site engineer signs it; do not confirm quantities.',
  async gather({ prisma, today }) {
    const codes = await activeProjects(prisma);
    const [logs, lots] = await Promise.all([
      prisma.siteLog.findMany({ where: { projectCode: { in: codes }, on: new Date(today) }, select: { id: true, projectCode: true, lotCode: true, activity: true, location: true, quantity: true, unit: true, workers: true, labour: true, weather: true, note: true }, orderBy: [{ projectCode: 'asc' }, { lotCode: 'asc' }] }),
      prisma.lot.findMany({ where: { projectCode: { in: codes }, startOrderedOn: { lte: new Date(today) } }, select: { projectCode: true, code: true } }),
    ]);
    const findings = logs.map((l) => ({
      text: `${l.projectCode} · ${l.lotCode}: ${l.activity}${l.location ? ` tại ${l.location}` : ''}${l.quantity !== null ? ` — ${num(l.quantity)} ${l.unit}` : ''}${(l.workers ?? l.labour) ? `, ${l.workers ?? l.labour} công nhân` : ''}${l.weather ? `, ${l.weather}` : ''}${l.note ? `. ${l.note}` : ''}`,
      href: `/nhat-ky-cong-truong?project=${l.projectCode}&on=${today}&log=${l.id}`, project: l.projectCode,
    }));
    const logged = new Set(logs.map((l) => `${l.projectCode}|${l.lotCode}`));
    const silent = lots.filter((l) => !logged.has(`${l.projectCode}|${l.code}`)).map((l) => `${l.projectCode} · ${l.code}`);
    return { checked: logs.length, findings, facts: `Ngày ${dmy(today)}: ${logs.length} dòng nhật ký.${silent.length ? ` Gói đã khởi công chưa có nhật ký hôm nay: ${silent.join(', ')}.` : ''}` };
  },
};

/** HOME-AI-06 duty 4 and the «nhật ký đủ 100% ngày» KPI: silent lots, waiting acceptances, open nonconformities, bonds running out. */
const siteReminders: StaffJob = {
  staff: 'HOME-AI-06', key: 'site-reminders', name: 'Nhắc việc hiện trường', hour: 7,
  async gather({ prisma, today, now }) {
    const codes = await activeProjects(prisma);
    const [lots, handed, last, waiting, ncrs, bonds] = await Promise.all([
      prisma.lot.findMany({ where: { projectCode: { in: codes }, startOrderedOn: { lte: new Date(addDays(today, -3)) } }, select: { projectCode: true, code: true, name: true, startOrderedOn: true } }),
      prisma.contract.findMany({ where: { projectCode: { in: codes }, kind: 'CONSTRUCTION', handedOverOn: { not: null } }, select: { projectCode: true, lotCode: true } }),
      prisma.siteLog.groupBy({ by: ['projectCode', 'lotCode'], where: { projectCode: { in: codes } }, _max: { on: true } }),
      prisma.inspection.findMany({ where: { projectCode: { in: codes }, status: 'REQUESTED', checkedAt: null, createdAt: { lt: new Date(now.getTime() - 2 * 86_400_000) } }, select: { id: true, projectCode: true, number: true, lotCode: true, activity: true, location: true, createdAt: true } }),
      prisma.inspection.findMany({ where: { projectCode: { in: codes }, ncrNumber: { not: null }, ncrClosedAt: null, ncrDue: { lte: new Date(addDays(today, 3)) } }, select: { id: true, projectCode: true, ncrNumber: true, ncrDue: true, activity: true, location: true } }),
      prisma.contractBond.findMany({ where: { expiresOn: { lte: new Date(addDays(today, 30)) }, contract: { projectCode: { in: codes }, status: 'ACTIVE' } }, select: { id: true, kind: true, number: true, issuer: true, expiresOn: true, contract: { select: { projectCode: true, number: true, name: true } } } }),
    ]);
    const out: Finding[] = [];
    const done = new Set(handed.map((c) => `${c.projectCode}|${c.lotCode}`));
    const lastOn = new Map(last.map((g) => [`${g.projectCode}|${g.lotCode}`, g._max.on ? ymd(g._max.on) : null]));
    for (const l of lots.filter((x) => !done.has(`${x.projectCode}|${x.code}`))) {
      const seen = lastOn.get(`${l.projectCode}|${l.code}`) ?? null;
      const since = seen ?? ymd(l.startOrderedOn!);
      if (daysBetween(since, today) >= 3) out.push({ text: `${l.projectCode} · ${l.code} ${l.name}: ${seen ? `${daysBetween(seen, today)} ngày chưa có nhật ký (gần nhất ${dmy(seen)})` : `chưa có nhật ký nào từ lệnh khởi công ${dmy(since)}`}`, href: `/nhat-ky-cong-truong?project=${l.projectCode}`, project: l.projectCode });
    }
    for (const i of waiting) out.push({ text: `${i.projectCode} · Yêu cầu nghiệm thu số ${i.number} (${i.lotCode}, ${i.activity}, ${i.location}): chờ kiểm tra từ ${dmy(i.createdAt)}`, href: `/nghiem-thu?project=${i.projectCode}&open=${i.id}`, project: i.projectCode });
    for (const i of ncrs) out.push({ text: `${i.projectCode} · NCR ${i.ncrNumber} (${i.activity}, ${i.location}): ${ymd(i.ncrDue!) < today ? 'quá hạn khắc phục' : 'đến hạn khắc phục'} ${dmy(i.ncrDue)}`, href: `/nghiem-thu?project=${i.projectCode}&open=${i.id}`, project: i.projectCode });
    const kinds = { PERFORMANCE: 'Bảo lãnh thực hiện', ADVANCE: 'Bảo lãnh tạm ứng', WARRANTY: 'Bảo lãnh bảo hành', INSURANCE: 'Bảo hiểm' } as const;
    for (const b of bonds) out.push({ text: `${b.contract.projectCode} · ${kinds[b.kind]} ${b.number || ''} (${b.issuer || 'chưa ghi nơi phát hành'}) của HĐ ${b.contract.number ?? b.contract.name}: ${ymd(b.expiresOn) < today ? 'đã hết hạn' : 'hết hạn'} ${dmy(b.expiresOn)}`, href: `/giu-lai-bao-lanh?project=${b.contract.projectCode}&bond=${b.id}`, project: b.contract.projectCode });
    return { checked: lots.length + waiting.length + ncrs.length + bonds.length, findings: out };
  },
};

const OPEN_STEP = ['TODO', 'PREPARING', 'FILED'] as const;

/** HOME-AI-07 duty 3: legal plan steps late or due within the 15 days the KPI asks to warn ahead. */
const legalDeadlines: StaffJob = {
  staff: 'HOME-AI-07', key: 'legal-deadlines', name: 'Hạn mốc pháp lý', hour: 8,
  async gather({ prisma, today }) {
    const codes = await activeProjects(prisma);
    const steps = await prisma.legalPlanStep.findMany({ where: { projectCode: { in: codes }, status: { in: [...OPEN_STEP] } }, select: { id: true, projectCode: true, seq: true, name: true, agency: true, status: true, planSubmit: true, planEnd: true, actualSubmit: true }, orderBy: [{ projectCode: 'asc' }, { sortOrder: 'asc' }] });
    const soon = addDays(today, 15);
    const out: Finding[] = [];
    for (const s of steps) {
      const notFiled = s.status !== 'FILED' && !s.actualSubmit && s.planSubmit;
      const [what, due] = notFiled ? ['nộp hồ sơ', ymd(s.planSubmit!)] : s.planEnd ? ['có kết quả', ymd(s.planEnd)] : [null, null];
      if (!due || due > soon) continue;
      const when = due < today ? `quá hạn ${what} ${daysBetween(due, today)} ngày (hạn ${dmy(due)})` : `còn ${daysBetween(today, due)} ngày đến hạn ${what} (${dmy(due)})`;
      out.push({ text: `${s.projectCode} · ${s.seq ? `${s.seq}. ` : ''}${s.name}${s.agency ? ` — ${s.agency}` : ''}: ${when}`, href: `/phap-ly/ke-hoach?project=${s.projectCode}&buoc=${s.id}`, project: s.projectCode });
    }
    return { checked: steps.length, findings: out };
  },
};

/** HOME-AI-07 duties 2 and 3: filings the authority has not answered in time, as draft reminder letters. */
const authorityReminders: StaffJob = {
  staff: 'HOME-AI-07', key: 'authority-reminders', name: 'Công văn nhắc cơ quan quá hạn', hour: 9,
  write: 'For each authority, write one draft reminder letter («công văn đề nghị xem xét, giải quyết hồ sơ») in the usual Vietnamese administrative style: the project, the procedure, the filing date and receipt number where given, the time limit that has passed, and a polite request to settle or say what is missing. Leave the letter number, date and signer blank for HOME-PMO-02. Do not submit anything.',
  async gather({ prisma, today }) {
    const codes = await activeProjects(prisma);
    const [steps, filings] = await Promise.all([
      prisma.legalPlanStep.findMany({ where: { projectCode: { in: codes }, status: 'FILED', actualEnd: null, planEnd: { lt: new Date(today) } }, select: { id: true, projectCode: true, name: true, agency: true, planEnd: true, actualSubmit: true } }),
      prisma.legalFiling.findMany({ where: { status: 'WAITING', dueOn: { lt: new Date(today) }, step: { task: { projectCode: { in: codes } } } }, select: { round: true, filedOn: true, receiptNo: true, dueOn: true, step: { select: { procedure: { select: { name: true, authority: true } }, task: { select: { projectCode: true, name: true } } } } } }),
    ]);
    const out: Finding[] = [];
    for (const s of steps) out.push({ text: `${s.projectCode} · ${s.name} gửi ${s.agency || 'cơ quan chưa ghi'}${s.actualSubmit ? `, nộp ngày ${dmy(s.actualSubmit)}` : ''}: quá hạn trả kết quả từ ${dmy(s.planEnd)}`, href: `/phap-ly/ke-hoach?project=${s.projectCode}&buoc=${s.id}`, project: s.projectCode });
    for (const f of filings) {
      const p = f.step.task.projectCode;
      out.push({ text: `${p} · ${f.step.procedure?.name ?? f.step.task.name} gửi ${f.step.procedure?.authority ?? 'cơ quan chưa ghi'}, lần nộp ${f.round} ngày ${dmy(f.filedOn)}${f.receiptNo ? ` (biên nhận ${f.receiptNo})` : ''}: quá hạn trả lời từ ${dmy(f.dueOn)}`, href: `/tien-do/ho-so-co-quan?project=${p}`, project: p });
    }
    return { checked: steps.length + filings.length, findings: out };
  },
};

/** HOME-AI-08 duty 2, milestones: late, forecast to slip, or due within two weeks and not started (KPI: warn ≥ 2 weeks ahead). */
const milestoneRisk: StaffJob = {
  staff: 'HOME-AI-08', key: 'milestone-risk', name: 'Mốc trễ hoặc có nguy cơ', hour: 8,
  async gather({ prisma, today }) {
    const codes = await activeProjects(prisma);
    const rows = await prisma.projectMilestone.findMany({ where: { projectCode: { in: codes }, applicable: true, actualOn: null, status: { notIn: ['DONE', 'NOT_APPLICABLE', 'PAUSED'] } }, select: { id: true, projectCode: true, code: true, displayName: true, status: true, plannedOn: true, forecastOn: true, commitmentOn: true }, orderBy: [{ projectCode: 'asc' }, { sortOrder: 'asc' }] });
    const out: Finding[] = [];
    const soon = addDays(today, 14);
    for (const m of rows) {
      const planned = m.plannedOn ? ymd(m.plannedOn) : null, forecast = m.forecastOn ? ymd(m.forecastOn) : null, commit = m.commitmentOn ? ymd(m.commitmentOn) : null;
      const why: string[] = [];
      if (planned && planned < today) why.push(`trễ ${daysBetween(planned, today)} ngày so với kế hoạch ${dmy(planned)}`);
      else if (planned && forecast && forecast > planned) why.push(`dự báo ${dmy(forecast)}, trễ ${daysBetween(planned, forecast)} ngày so với kế hoạch`);
      else if (planned && planned <= soon && m.status === 'NOT_STARTED') why.push(`đến hạn ${dmy(planned)} mà chưa bắt đầu`);
      if (commit && (forecast ?? planned ?? '') > commit) why.push(`vượt hạn cam kết pháp lý ${dmy(commit)}`);
      if (why.length) out.push({ text: `${m.projectCode} · Mốc ${m.code} ${m.displayName}: ${why.join('; ')}`, href: `/moc/${m.id}?project=${m.projectCode}`, project: m.projectCode });
    }
    return { checked: rows.length, findings: out };
  },
};

/** HOME-AI-08 duty 2, money: commitments above the approved budget line, design changes adding up past the threshold. */
const costOverrun: StaffJob = {
  staff: 'HOME-AI-08', key: 'cost-overrun', name: 'Cam kết vượt ngân sách, phát sinh vượt ngưỡng', hour: 8,
  async gather({ prisma }) {
    const codes = await activeProjects(prisma);
    const [lines, changes, limit] = await Promise.all([
      prisma.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: { in: codes } } }),
      prisma.designChange.findMany({ where: { projectCode: { in: codes }, status: { in: ['PENDING', 'APPROVED'] } }, select: { projectCode: true, costImpact: true } }),
      // Percent of the project's commitments; a parameter like every threshold in the Quy chế tài chính.
      param(prisma, 'TS-AI-PHATSINH-NGUONG-PCT', 10),
    ]);
    const usage = await usageOf(prisma, lines);
    const out: Finding[] = [];
    const committedOf = new Map<string, number>();
    for (const l of lines) {
      const u = usage.get(l.id)!, amount = num(l.amount), committed = Number(u.committed);
      committedOf.set(l.projectCode!, (committedOf.get(l.projectCode!) ?? 0) + committed);
      if (committed > amount) out.push({ text: `${l.projectCode} · Dòng ngân sách «${l.name}»${l.lotCode ? ` (${l.lotCode})` : ''}: cam kết ${vnd(committed)} vượt ngân sách ${vnd(amount)} là ${vnd(committed - amount)}`, href: `/ngan-sach?project=${l.projectCode}`, project: l.projectCode });
    }
    const variation = new Map<string, number>();
    for (const c of changes) variation.set(c.projectCode, (variation.get(c.projectCode) ?? 0) + num(c.costImpact));
    for (const [p, v] of variation) {
      const base = committedOf.get(p) ?? 0;
      if (base > 0 && (v / base) * 100 >= limit) out.push({ text: `${p} · Phát sinh do thay đổi thiết kế (đã và đang duyệt) ${vnd(v)} bằng ${Math.round((v / base) * 1000) / 10}% giá trị cam kết, vượt ngưỡng ${limit}%`, href: `/thay-doi-thiet-ke?project=${p}`, project: p });
    }
    return { checked: lines.length + changes.length, findings: out };
  },
};

/** HOME-AI-08 duty 3: the project report draft each Monday, figures per project plus the warnings of the two checks. */
const weeklyProjectReport: StaffJob = {
  staff: 'HOME-AI-08', key: 'weekly-project-report', name: 'Báo cáo dự án tuần', hour: 7, weekday: 1,
  write: 'Write the draft project report (BC-M-01 layout) for HOME-PMO-01, one section per project: 1) schedule (milestones done, late, at risk), 2) cost (budget, committed, paid, overruns, variations), 3) site activity and open design questions, 4) the decisions or actions the warnings call for. Use only the figures given. Do not change any baseline.',
  async gather(ctx) {
    const { prisma, today } = ctx;
    const codes = await activeProjects(prisma);
    const weekAgo = new Date(addDays(today, -7));
    const [risk, cost, milestones, budget, logs, rfis] = await Promise.all([
      milestoneRisk.gather(ctx), costOverrun.gather(ctx),
      prisma.projectMilestone.groupBy({ by: ['projectCode', 'status'], where: { projectCode: { in: codes }, applicable: true }, _count: true }),
      prisma.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: { in: codes } } }),
      prisma.siteLog.groupBy({ by: ['projectCode'], where: { projectCode: { in: codes }, on: { gte: weekAgo } }, _count: true }),
      prisma.rfi.groupBy({ by: ['projectCode'], where: { projectCode: { in: codes }, status: 'OPEN' }, _count: true }),
    ]);
    const usage = await usageOf(prisma, budget);
    const sum = new Map<string, { amount: number; committed: number; spent: number }>();
    for (const l of budget) {
      const s = sum.get(l.projectCode!) ?? { amount: 0, committed: 0, spent: 0 }, u = usage.get(l.id)!;
      sum.set(l.projectCode!, { amount: s.amount + num(l.amount), committed: s.committed + Number(u.committed), spent: s.spent + Number(u.spent) });
    }
    const count = <T extends { projectCode: string; _count: number }>(rows: T[], p: string, f: (r: T) => boolean = () => true) => rows.filter((r) => r.projectCode === p && f(r)).reduce((t, r) => t + r._count, 0);
    const summary: Finding[] = [];
    for (const p of codes) {
      const total = count(milestones, p), done = count(milestones, p, (r) => r.status === 'DONE'), s = sum.get(p), log = count(logs, p), open = count(rfis, p);
      if (!total && !s && !log && !open) continue;
      summary.push({ text: `${p} · Tổng hợp: mốc xong ${done}/${total}${s ? `; ngân sách ${vnd(s.amount)}, cam kết ${vnd(s.committed)}, đã chi ${vnd(s.spent)}` : ''}; ${log} dòng nhật ký 7 ngày qua; ${open} RFI đang mở`, href: `/tong-quan?project=${p}`, project: p });
    }
    return { checked: risk.checked + cost.checked + summary.length, findings: [...summary, ...risk.findings, ...cost.findings], facts: `Tuần đến ngày ${dmy(today)}; ${codes.length} dự án đang hoạt động.` };
  },
};

/** HOME-AI-02, 03, 06, 07, 08: the project side. */
export const PROJECT_JOBS: StaffJob[] = [designQuestions, drawingRevisions, estimateReview, estimatePricing, dailySiteReport, siteReminders, legalDeadlines, authorityReminders, milestoneRisk, costOverrun, weeklyProjectReport];
