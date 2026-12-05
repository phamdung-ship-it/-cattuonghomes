import { randomUUID } from 'crypto';
import { describe, expect, it } from 'vitest';
import { PROJECT_JOBS } from '../src/digital-staff/jobs/project';
import type { JobCtx } from '../src/digital-staff/jobs/types';
import { useApp } from './harness';

const today = '2026-12-03';
const now = new Date('2026-12-03T10:00:00Z');
const day = (s: string) => new Date(s);
const someone = randomUUID();

describe('digital staff: project-side duties', () => {
  const { ctx } = useApp();
  const run = async (key: string) => {
    const job = PROJECT_JOBS.find((j) => j.key === key)!;
    const g = await job.gather({ prisma: ctx.prisma as unknown as JobCtx['prisma'], today, now });
    return { ...g, text: g.findings.map((f) => f.text).join('\n') };
  };
  const projects = () => ctx.prisma.project.createMany({ data: [{ code: '01', name: 'Đang làm', stage: 'IN_PROGRESS' }, { code: '09', name: 'Đã xong', stage: 'COMPLETED' }] });

  it('gives every staff at least two duties', () => {
    const per = new Map<string, number>();
    for (const j of PROJECT_JOBS) per.set(j.staff, (per.get(j.staff) ?? 0) + 1);
    for (const s of ['HOME-AI-02', 'HOME-AI-03', 'HOME-AI-06', 'HOME-AI-07', 'HOME-AI-08']) expect(per.get(s)).toBeGreaterThanOrEqual(2);
  });

  it('HOME-AI-02 lists overdue RFIs and late design changes, only for active projects', async () => {
    await projects();
    await ctx.prisma.rfi.createMany({ data: [
      { projectCode: '01', number: 1, question: 'Cao độ sàn tầng 3?', askedBy: 'NT', answerer: 'TV Alpha', dueOn: day('2026-11-28'), createdById: someone },
      { projectCode: '01', number: 2, question: 'Mác bê tông cột?', askedBy: 'NT', answerer: 'TV Alpha', dueOn: day('2026-12-10'), createdById: someone },
      { projectCode: '09', number: 7, question: 'Dự án đã xong', askedBy: 'NT', answerer: 'TV Alpha', dueOn: day('2026-11-01'), createdById: someone },
    ] });
    await ctx.prisma.designChange.createMany({ data: [
      { projectCode: '01', number: 1, title: 'Đổi cửa', status: 'APPROVED', fixDueOn: day('2026-11-30'), createdById: someone },
      { projectCode: '01', number: 2, title: 'Nháp', status: 'DRAFT', createdById: someone },
    ] });
    const g = await run('design-questions');
    expect(g.text).toContain('RFI số 1');
    expect(g.text).toContain('Thay đổi thiết kế số 1');
    expect(g.text).not.toContain('RFI số 2');
    expect(g.text).not.toContain('số 7');
    expect(g.text).not.toContain('Nháp');
    expect(g.findings[0]!.href).toMatch(/^\/yeu-cau-lam-ro\?project=01&rfi=/);
  });

  it('HOME-AI-02 flags work on superseded sheets and two issued revisions of one sheet', async () => {
    await projects();
    const old = await ctx.prisma.drawing.create({ data: { projectCode: '01', code: 'KC-01', name: 'Móng', discipline: 'KC', revision: '0', status: 'SUPERSEDED' } });
    await ctx.prisma.drawing.createMany({ data: [
      { projectCode: '01', code: 'KC-01', name: 'Móng', discipline: 'KC', revision: '1', status: 'ISSUED' },
      { projectCode: '01', code: 'KT-02', name: 'Mặt bằng', discipline: 'KT', revision: 'A', status: 'ISSUED' },
      { projectCode: '01', code: 'KT-02', name: 'Mặt bằng', discipline: 'KT', revision: 'B', status: 'ISSUED' },
      { projectCode: '01', code: 'ME-03', name: 'Điện', discipline: 'ME', revision: '0', status: 'ISSUED' },
    ] });
    await ctx.prisma.inspection.create({ data: { projectCode: '01', number: 5, lotCode: 'G01', location: 'Block A', activity: 'Cốt thép móng', drawingId: old.id, requestedById: someone } });
    const g = await run('drawing-revisions');
    expect(g.text).toContain('Yêu cầu nghiệm thu số 5');
    expect(g.text).toContain('KT-02');
    expect(g.text).not.toContain('ME-03');
  });

  it('HOME-AI-03 finds zero quantities, double lines, odd prices and unknown codes', async () => {
    await projects();
    const book = await ctx.prisma.priceBook.create({ data: { code: `DM-${randomUUID()}`, kind: 'DM', name: 'Định mức' } });
    await ctx.prisma.normItem.createMany({ data: [{ bookId: book.id, code: 'AF.11111', name: 'Bê tông lót' }, { bookId: book.id, code: 'AF.22222', name: 'Bê tông móng' }] });
    for (const v of [1, 2, 3]) {
      const ref = await ctx.prisma.estimate.create({ data: { projectCode: '01', code: `REF${v}`, name: 'Tham chiếu', status: 'APPROVED' } });
      await ctx.prisma.estimateLine.createMany({ data: [{ estimateId: ref.id, lineNo: 1, code: 'AF.11111', name: 'Bê tông lót', quantity: 10, unitVl: 1000000 }, { estimateId: ref.id, lineNo: 2, code: 'AF.22222', name: 'Bê tông móng', quantity: 10, unitVl: 2000000 }] });
    }
    const e = await ctx.prisma.estimate.create({ data: { projectCode: '01', code: 'DT01', name: 'Dự toán Block A' } });
    await ctx.prisma.estimateLine.createMany({ data: [
      { estimateId: e.id, lineNo: 1, code: 'AF.11111', name: 'Bê tông lót', unit: 'm3', quantity: 5, unitVl: 2000000 },
      { estimateId: e.id, lineNo: 2, code: 'AF.11111', name: 'Bê tông lót lặp', unit: 'm3', quantity: 0 },
      { estimateId: e.id, lineNo: 3, code: 'ZZ.99999', name: 'Mã lạ', unit: 'm3', quantity: 1 },
      { estimateId: e.id, lineNo: 4, code: 'AF.22222', name: 'Bê tông móng', unit: 'm3', quantity: 10, unitVl: 2100000 },
    ] });
    const g = await run('estimate-review');
    expect(g.text).toMatch(/dòng 1 AF\.11111.*lệch 100%/);
    expect(g.text).toMatch(/dòng 2 .*khối lượng 0/);
    expect(g.text).toMatch(/dòng 2 .*lặp lại/);
    expect(g.text).toMatch(/dòng 3 ZZ\.99999.*thư viện định mức/);
    expect(g.text).not.toContain('dòng 4');
    expect(g.text).not.toContain('REF');
    expect(g.findings[0]!.href).toBe(`/du-toan/chi-tiet/${e.id}`);
  });

  it('HOME-AI-03 lists estimates that cannot be priced', async () => {
    await projects();
    await ctx.prisma.estimate.createMany({ data: [
      { projectCode: '01', code: 'DT01', name: 'Thiếu giá', calcStatus: 'BLOCKED', missingPrices: [{ code: 'VL1' }, { code: 'VL2' }] },
      { projectCode: '01', code: 'DT02', name: 'Đủ giá', calcStatus: 'OK' },
    ] });
    const g = await run('estimate-pricing');
    expect(g.text).toContain('DT01');
    expect(g.text).toContain('thiếu 2');
    expect(g.text).not.toContain('DT02');
  });

  it('HOME-AI-06 drafts the day from today\'s logs and names the silent lots', async () => {
    await projects();
    await ctx.prisma.lot.createMany({ data: [{ projectCode: '01', code: 'G01', name: 'Block A', startMonth: 1, endMonth: 12, startOrderedOn: day('2026-10-01') }, { projectCode: '01', code: 'G02', name: 'Block B', startMonth: 1, endMonth: 12, startOrderedOn: day('2026-10-01') }] });
    await ctx.prisma.siteLog.createMany({ data: [
      { projectCode: '01', lotCode: 'G01', on: day(today), activity: 'Đổ bê tông sàn 5', quantity: 42, unit: 'm3', workers: 18, reportedById: someone },
      { projectCode: '01', lotCode: 'G02', on: day('2026-12-02'), activity: 'Hôm qua', reportedById: someone },
    ] });
    const g = await run('daily-site-report');
    expect(g.findings).toHaveLength(1);
    expect(g.text).toContain('Đổ bê tông sàn 5 — 42 m3, 18 công nhân');
    expect(g.findings[0]!.href).toMatch(/^\/nhat-ky-cong-truong\?project=01&on=2026-12-03&log=/);
    expect(g.facts).toContain('01 · G02');
  });

  it('HOME-AI-06 reminds of silent lots, waiting acceptances and bonds running out', async () => {
    await projects();
    await ctx.prisma.lot.createMany({ data: [{ projectCode: '01', code: 'G01', name: 'Block A', startMonth: 1, endMonth: 12, startOrderedOn: day('2026-10-01') }, { projectCode: '01', code: 'G02', name: 'Block B', startMonth: 1, endMonth: 12, startOrderedOn: day('2026-10-01') }] });
    await ctx.prisma.siteLog.createMany({ data: [{ projectCode: '01', lotCode: 'G01', on: day('2026-11-28'), activity: 'Cũ', reportedById: someone }, { projectCode: '01', lotCode: 'G02', on: day('2026-12-02'), activity: 'Mới', reportedById: someone }] });
    await ctx.prisma.inspection.createMany({ data: [
      { projectCode: '01', number: 1, lotCode: 'G01', location: 'Tầng 2', activity: 'Cốp pha', requestedById: someone, createdAt: day('2026-11-29') },
      { projectCode: '01', number: 2, lotCode: 'G01', location: 'Tầng 3', activity: 'Mới gửi', requestedById: someone },
    ] });
    const c = await ctx.prisma.contract.create({ data: { projectCode: '01', number: 'HD-01', name: 'Thi công', contractor: 'NT A', value: 1000, status: 'ACTIVE' } });
    await ctx.prisma.contractBond.createMany({ data: [{ contractId: c.id, kind: 'PERFORMANCE', number: 'BL-SOON', expiresOn: day('2026-12-13') }, { contractId: c.id, kind: 'ADVANCE', number: 'BL-LATER', expiresOn: day('2027-03-01') }] });
    const g = await run('site-reminders');
    expect(g.text).toContain('G01 Block A: 5 ngày chưa có nhật ký');
    expect(g.text).not.toContain('G02');
    expect(g.text).toContain('Yêu cầu nghiệm thu số 1');
    expect(g.text).not.toContain('số 2');
    expect(g.text).toContain('BL-SOON');
    expect(g.text).not.toContain('BL-LATER');
  });

  it('HOME-AI-07 warns of legal steps late or due within 15 days', async () => {
    await projects();
    await ctx.prisma.legalPlanStep.createMany({ data: [
      { projectCode: '01', phase: 'GD1', name: 'Chấp thuận chủ trương', status: 'PREPARING', planSubmit: day('2026-11-20'), planEnd: day('2027-01-30') },
      { projectCode: '01', phase: 'GD2', name: 'Giấy phép xây dựng', status: 'FILED', planEnd: day('2026-12-13') },
      { projectCode: '01', phase: 'GD3', name: 'Còn xa', status: 'TODO', planSubmit: day('2027-02-01'), planEnd: day('2027-03-01') },
      { projectCode: '01', phase: 'GD1', name: 'Đã xong', status: 'DONE', planEnd: day('2026-10-01') },
    ] });
    const g = await run('legal-deadlines');
    expect(g.text).toContain('Chấp thuận chủ trương: quá hạn nộp hồ sơ 13 ngày');
    expect(g.text).toContain('Giấy phép xây dựng: còn 10 ngày đến hạn có kết quả');
    expect(g.text).not.toContain('Còn xa');
    expect(g.text).not.toContain('Đã xong');
    expect(g.findings[0]!.href).toMatch(/^\/phap-ly\/ke-hoach\?project=01&buoc=/);
  });

  it('HOME-AI-07 collects filings the authority has not answered in time', async () => {
    await projects();
    await ctx.prisma.legalPlanStep.create({ data: { projectCode: '01', phase: 'GD2', name: 'Thẩm định TKCS', agency: 'Sở Xây dựng', status: 'FILED', actualSubmit: day('2026-10-01'), planEnd: day('2026-11-15') } });
    const late = await ctx.prisma.scheduleTask.create({ data: { projectCode: '01', track: 'LEGAL', name: 'Giao đất' } });
    const fresh = await ctx.prisma.scheduleTask.create({ data: { projectCode: '01', track: 'LEGAL', name: 'Đánh giá tác động môi trường' } });
    await ctx.prisma.legalStep.createMany({ data: [{ taskId: late.id }, { taskId: fresh.id }] });
    await ctx.prisma.legalFiling.createMany({ data: [
      { taskId: late.id, round: 1, filedOn: day('2026-10-10'), receiptNo: 'BN-77', dueOn: day('2026-11-30'), createdById: someone },
      { taskId: fresh.id, round: 1, filedOn: day('2026-11-25'), dueOn: day('2026-12-20'), createdById: someone },
    ] });
    const g = await run('authority-reminders');
    expect(g.text).toContain('Thẩm định TKCS gửi Sở Xây dựng');
    expect(g.text).toContain('Giao đất');
    expect(g.text).toContain('BN-77');
    expect(g.text).not.toContain('môi trường');
  });

  it('HOME-AI-08 flags late, slipping and imminent milestones', async () => {
    await projects();
    await ctx.prisma.milestoneDef.upsert({ where: { code: 'M-T' }, create: { code: 'M-T', name: 'Mốc thử', phase: 'P1' }, update: {} });
    await ctx.prisma.projectMilestone.createMany({ data: [
      { projectCode: '01', code: 'M1', defCode: 'M-T', displayName: 'Khởi công', status: 'IN_PROGRESS', plannedOn: day('2026-11-23') },
      { projectCode: '01', code: 'M2', defCode: 'M-T', displayName: 'Cất nóc', status: 'IN_PROGRESS', plannedOn: day('2027-02-01'), forecastOn: day('2027-02-21') },
      { projectCode: '01', code: 'M3', defCode: 'M-T', displayName: 'Nghiệm thu móng', status: 'NOT_STARTED', plannedOn: day('2026-12-10') },
      { projectCode: '01', code: 'M4', defCode: 'M-T', displayName: 'Bàn giao', status: 'NOT_STARTED', plannedOn: day('2027-06-01') },
      { projectCode: '01', code: 'M5', defCode: 'M-T', displayName: 'Xong rồi', status: 'DONE', plannedOn: day('2026-10-01') },
    ] });
    const g = await run('milestone-risk');
    expect(g.text).toContain('M1 Khởi công: trễ 10 ngày');
    expect(g.text).toContain('M2 Cất nóc: dự báo 21/02/2027, trễ 20 ngày');
    expect(g.text).toContain('M3 Nghiệm thu móng: đến hạn');
    expect(g.text).not.toContain('M4');
    expect(g.text).not.toContain('M5');
    expect(g.findings[0]!.href).toMatch(/^\/moc\/.+\?project=01$/);
  });

  it('HOME-AI-08 flags commitments over budget and variations over the threshold', async () => {
    await projects();
    const over = await ctx.prisma.budgetLine.create({ data: { scope: 'PROJECT', projectCode: '01', lotCode: 'G01', name: 'Gói G01', amount: 100 } });
    const fine = await ctx.prisma.budgetLine.create({ data: { scope: 'PROJECT', projectCode: '01', lotCode: 'G02', name: 'Gói G02', amount: 1000 } });
    await ctx.prisma.contract.createMany({ data: [
      { projectCode: '01', number: 'HD-1', name: 'G01', contractor: 'A', value: 150, budgetLineId: over.id, status: 'ACTIVE' },
      { projectCode: '01', number: 'HD-2', name: 'G02', contractor: 'B', value: 500, budgetLineId: fine.id, status: 'ACTIVE' },
    ] });
    await ctx.prisma.designChange.create({ data: { projectCode: '01', number: 1, title: 'Thêm tầng hầm', status: 'APPROVED', costImpact: 100, createdById: someone } });
    const g = await run('cost-overrun');
    expect(g.text).toContain('«Gói G01» (G01): cam kết');
    expect(g.text).not.toContain('Gói G02');
    expect(g.text).toMatch(/Phát sinh .* 15\.4% giá trị cam kết/);
  });

  it('HOME-AI-08 writes the Monday report from a summary per project plus the warnings', async () => {
    await projects();
    await ctx.prisma.milestoneDef.upsert({ where: { code: 'M-T' }, create: { code: 'M-T', name: 'Mốc thử', phase: 'P1' }, update: {} });
    await ctx.prisma.projectMilestone.create({ data: { projectCode: '01', code: 'M1', defCode: 'M-T', displayName: 'Khởi công', status: 'IN_PROGRESS', plannedOn: day('2026-11-23') } });
    const job = PROJECT_JOBS.find((j) => j.key === 'weekly-project-report')!;
    expect(job).toMatchObject({ weekday: 1 });
    expect(job.write).toBeTruthy();
    const g = await run('weekly-project-report');
    expect(g.text).toContain('01 · Tổng hợp: mốc xong 0/1');
    expect(g.text).toContain('M1 Khởi công: trễ');
    expect(g.text).not.toContain('09 ·');
  });
});
