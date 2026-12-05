import { docxText } from '../src/common/docx';
import { seedChecklistTemplates } from '../src/control/plans.controller';
import { DocumentReader } from '../src/intake/reader';
import { controlReminders } from '../src/control/reminders';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { addDays } from '../src/schedule/plan';
import { writeSheet } from '../src/finance/sheets';
import { eventually, useApp } from './harness';
import { auditSettled } from '../src/audit/audit.interceptor';

const { ctx, http, createUser, signInAs } = useApp();
const today = vnDay(new Date());
const M = 1_000_000;

const inbox = (userId: string) => ctx.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });

describe('internal control: IC-01 risk register', () => {
  it('scores risks, sends a high one to the director at once and keeps it flagged until reported', async () => {
    const { cookie: fin } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: sale } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const { cookie: boss, user: bossUser } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-SAL-02']);

    const low = (await http().post('/control/risks').set('Cookie', fin).send({ title: 'Thiếu chứng từ chi phí', category: 'FINANCE', likelihood: 2, severity: 3, measure: 'Đối chiếu tuần' }).expect(201)).body;
    expect(low).toMatchObject({ department: 'FIN', score: 6, level: 'LOW', high: false, highSince: null });
    expect(await inbox(bossUser.id)).toEqual([]);

    const high = (await http().post('/control/risks').set('Cookie', fin).send({ title: 'Mất cân đối dòng tiền quý 1', category: 'FINANCE', likelihood: 4, severity: 4 }).expect(201)).body;
    expect(high).toMatchObject({ score: 16, level: 'HIGH', high: true, reportDue: addDays(today, 2) });
    expect((await inbox(bossUser.id)).map((n) => n.title)).toEqual(['Rủi ro cao: Mất cân đối dòng tiền quý 1']);

    // A department head files and edits only its own department's risks; someone without the right is refused.
    await http().post('/control/risks').set('Cookie', fin).send({ title: 'Rủi ro khác phòng', category: 'FINANCE', department: 'SAL', likelihood: 1, severity: 1 }).expect(403);
    await http().patch(`/control/risks/${high.id}`).set('Cookie', sale).send({ title: 'Đổi', category: 'FINANCE', likelihood: 1, severity: 1 }).expect(403);
    await http().get('/control/risks').set('Cookie', staff).expect(403);
    expect((await http().get('/control/risks').set('Cookie', sale).expect(200)).body.total).toBe(0);

    const list = (await http().get('/control/risks?status=OPEN').set('Cookie', ic).expect(200)).body;
    expect(list.items.map((r: { title: string }) => r.title)).toEqual(['Mất cân đối dòng tiền quý 1', 'Thiếu chứng từ chi phí']);
    expect(list.kpi).toMatchObject({ open: 2, high: 1, highNoMeasure: 1, unreported: 1, unreviewed: 2 });

    // IC-01's independent review re-scores; BOD-01 records the group report.
    await http().post(`/control/risks/${low.id}/review`).set('Cookie', ic).send({ likelihood: 3, severity: 3 }).expect(200);
    await http().post(`/control/risks/${high.id}/reported`).set('Cookie', fin).expect(403);
    await http().post(`/control/risks/${high.id}/reported`).set('Cookie', boss).expect(200);
    const after = (await http().get('/control/risks?high=true').set('Cookie', ic).expect(200)).body;
    expect(after.items).toEqual([expect.objectContaining({ id: high.id, reportDue: null })]);
    expect(after.kpi).toMatchObject({ unreported: 0, unreviewed: 1 });

    // An old project risk with only a level keeps it on the Khối register.
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.risk.create({ data: { projectCode: '08', title: 'Chọn thầu chậm', level: 'MEDIUM' } });
    const project = (await http().get('/control/risks?scope=PROJECT').set('Cookie', ic).expect(200)).body;
    expect(project.items).toEqual([expect.objectContaining({ title: 'Chọn thầu chậm', score: null, level: 'MEDIUM' })]);
    await http().delete(`/control/risks/${low.id}`).set('Cookie', fin).expect(200);
  });
});

describe('internal control: IC-02 alerts', () => {
  it('raises split requests and shared owners once, notifies IC-01, and concludes them', async () => {
    const { cookie: ic, user: icUser } = await signInAs('ksnb', ['HOME-IC-01']);
    const { user: clerk } = await signInAs('kt', ['HOME-FIN-02']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const request = (title: string, amount: number, daysAgo: number) =>
      ctx.prisma.approvalRequest.create({ data: { ruleCode: 'ADMIN_EXPENSE', docRef: title, title, amount, ruledAmount: amount, partnerKey: 'Công ty Văn phòng phẩm A', createdById: clerk.id, createdAt: new Date(Date.now() - daysAgo * 86_400_000) } });
    await request('Mua văn phòng phẩm đợt 1', 8 * M, 10);
    await request('Mua văn phòng phẩm đợt 2', 7 * M, 2);
    await ctx.prisma.partner.createMany({
      data: [
        { taxCode: '0101', name: 'Nhà thầu Một', role: 'CONTRACTOR', phone: '0901 234 567', bank: 'VCB', accountNo: '111' },
        { taxCode: '0202', name: 'Nhà thầu Hai', role: 'CONTRACTOR', phone: '+84 901234567', bank: 'BIDV', accountNo: '222' },
      ],
    });

    await http().post('/control/anomalies/run').set('Cookie', boss).expect(403);
    const run = (await http().post('/control/anomalies/run').set('Cookie', ic).expect(200)).body;
    expect(run.created).toBeGreaterThanOrEqual(2);
    expect((await http().post('/control/anomalies/run').set('Cookie', ic).expect(200)).body.created).toBe(0);

    const list = (await http().get('/control/anomalies').set('Cookie', ic).expect(200)).body;
    const split = list.items.find((a: { rule: string }) => a.rule === 'SPLIT');
    const owner = list.items.find((a: { rule: string }) => a.rule === 'SHARED_OWNER');
    expect(split).toMatchObject({ amount: String(15 * M), ruleLabel: 'Chia nhỏ giao dịch', stale: false });
    expect(owner.detail).toContain('Nhà thầu Một');
    expect((await http().get('/control/anomalies').set('Cookie', boss).expect(200)).body.canWork).toBe(false);
    const told = (await inbox(icUser.id)).filter((n) => n.title.startsWith('Cảnh báo kiểm soát'));
    expect(told).toHaveLength(run.created);

    await http().post(`/control/anomalies/${owner.id}/check`).set('Cookie', ic).expect(200);
    await http().post(`/control/anomalies/${owner.id}/conclude`).set('Cookie', ic).send({ result: 'CLEARED', conclusion: 'Hai công ty cùng tập đoàn, đã khai báo' }).expect(200);
    const v = (await http().post(`/control/anomalies/${split.id}/conclude`).set('Cookie', ic).send({ result: 'VIOLATION', conclusion: 'Chia nhỏ để tránh bước Trưởng phòng Hành chính duyệt', severity: 'HIGH' }).expect(200)).body;
    expect(v.status).toBe('VIOLATION');
    const check = (await http().get(`/control/checks/${v.checkId}`).set('Cookie', ic).expect(200)).body;
    expect(check).toMatchObject({ adHoc: true, status: 'FIELDWORK', findings: [expect.objectContaining({ severity: 'HIGH', anomalyId: split.id })] });
    await http().post(`/control/anomalies/${split.id}/conclude`).set('Cookie', ic).send({ result: 'CLEARED', conclusion: 'Không vi phạm' }).expect(409);

    // An alert left three days without a conclusion turns the KPI yellow.
    await ctx.prisma.controlAnomaly.updateMany({ where: { status: 'NEW' }, data: { detectedAt: new Date(Date.now() - 4 * 86_400_000) } });
    const dash = (await http().get('/control/dashboard').set('Cookie', ic).expect(200)).body;
    expect(dash.kpi.staleAlerts).toBe(run.created - 2);
    expect(dash.trend).toHaveLength(6);
    expect(dash.trend.reduce((n: number, m: { detected: number }) => n + m.detected, 0)).toBe(await ctx.prisma.controlAnomaly.count());
  });
});

describe('internal control: IC-03 plan, check, recommendation', () => {
  it('runs a check from the plan to a verified fix and chases a late one', async () => {
    await seedChecklistTemplates(ctx.prisma);
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const { cookie: fin, user: finUser } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-SAL-02']);
    const { user: bossUser } = await signInAs('gd', ['HOME-BOD-01']);
    const year = Number(today.slice(0, 4));

    await http().post(`/control/plans/${year}/submit`).set('Cookie', ic).expect(409);
    const item = (await http().post(`/control/plans/${year}/items`).set('Cookie', ic).send({ title: 'Thanh toán hợp đồng thi công', area: 'Thanh toán', quarter: 4 }).expect(201)).body;
    await http().post(`/control/plans/${year}/items`).set('Cookie', fin).send({ title: 'X', area: 'Y', quarter: 1 }).expect(403);
    await http().post(`/control/plans/${year}/submit`).set('Cookie', ic).expect(200);
    await http().post(`/control/plans/${year}/approve`).set('Cookie', ic).send({ approvedRef: '12/QĐ-BKS', approvedOn: today }).expect(200);
    expect((await http().get(`/control/plans/${year}`).set('Cookie', ic).expect(200)).body).toMatchObject({ status: 'APPROVED', approvedRef: '12/QĐ-BKS', items: [expect.objectContaining({ id: item.id })] });

    const templates = (await http().get('/control/checklist-templates').set('Cookie', ic).expect(200)).body;
    expect(templates.total).toBe(3);
    const payment = templates.items.find((t: { area: string }) => t.area === 'Thanh toán');
    const near = addDays(today, 2);
    const created = (await http().post('/control/checks').set('Cookie', ic).send({ title: 'Kiểm tra thanh toán quý 4', itemId: item.id, unitSeat: 'HOME-FIN-01', startOn: near, endOn: addDays(today, 4), templateId: payment.id }).expect(201)).body;
    expect(created.code).toMatch(/^KT-\d{4}-0001$/);
    expect(created.checklist).toHaveLength(payment.items.length);
    // Two days' notice is not five: refused until the check starts later.
    await http().post(`/control/checks/${created.id}/notify`).set('Cookie', ic).expect(409);
    await http().patch(`/control/checks/${created.id}`).set('Cookie', ic).send({ title: 'Kiểm tra thanh toán quý 4', itemId: item.id, unitSeat: 'HOME-FIN-01', startOn: addDays(today, 6), endOn: addDays(today, 8) }).expect(200);
    await http().post(`/control/checks/${created.id}/notify`).set('Cookie', ic).expect(200);
    expect((await inbox(finUser.id)).map((n) => n.title)).toContain('Thông báo kiểm tra: Kiểm tra thanh toán quý 4');
    await http().post(`/control/checks/${created.id}/start`).set('Cookie', ic).expect(200);
    await http().post(`/control/checks/${created.id}/work`).set('Cookie', ic).send({ checklist: [{ group: 'Hồ sơ', item: 'Biên bản nghiệm thu', result: 'FAIL', note: 'Thiếu chữ ký giám sát' }], workNotes: 'Chọn mẫu 10 hồ sơ' }).expect(200);
    // L51: one check's results come in from Excel, each row checked by the checklist's own rules.
    await http().get(`/control/checks/${created.id}/import/template`).set('Cookie', ic).expect(200);
    const results = await writeSheet('Kết quả', ['Nhóm', 'Nội dung kiểm tra', 'Kết quả', 'Ghi chú'].map((h) => ({ header: h, key: h })), [
      { 'Nhóm': 'Hồ sơ', 'Nội dung kiểm tra': 'Biên bản nghiệm thu', 'Kết quả': 'Không đạt', 'Ghi chú': 'Thiếu 3 chữ ký' },
      { 'Nhóm': 'Hồ sơ', 'Nội dung kiểm tra': 'Hoá đơn khớp giá trị', 'Kết quả': 'Đạt', 'Ghi chú': '' },
      { 'Nhóm': 'Hồ sơ', 'Nội dung kiểm tra': 'Bảo lãnh tạm ứng', 'Kết quả': 'Tốt', 'Ghi chú': '' },
      { 'Nhóm': 'Hồ sơ', 'Nội dung kiểm tra': '', 'Kết quả': 'Đạt', 'Ghi chú': 'không có nội dung' },
    ]);
    await http().post(`/control/checks/${created.id}/import/preview`).set('Cookie', fin).attach('file', results, 'kq.xlsx').expect(403);
    const preview = (await http().post(`/control/checks/${created.id}/import/preview`).set('Cookie', ic).attach('file', results, 'kq.xlsx').expect(200)).body.rows;
    expect(preview.map((r: { status: string }) => r.status)).toEqual(['ok', 'ok', 'error', 'error']);
    expect((await http().post(`/control/checks/${created.id}/import/commit`).set('Cookie', ic).field('rows', '2,3,4').attach('file', results, 'kq.xlsx').expect(200)).body).toMatchObject({ created: 2, failed: [{ row: 4 }] });
    expect((await http().get(`/control/checks/${created.id}`).set('Cookie', ic).expect(200)).body.checklist).toEqual([
      { group: 'Hồ sơ', item: 'Biên bản nghiệm thu', result: 'FAIL', note: 'Thiếu 3 chữ ký' },
      { group: 'Hồ sơ', item: 'Hoá đơn khớp giá trị', result: 'PASS', note: '' },
    ]);
    // L52: once the unit was told, the start day stays; the screen locks the field instead of letting the save fail.
    await http().patch(`/control/checks/${created.id}`).set('Cookie', ic).send({ title: 'Kiểm tra thanh toán quý 4', itemId: item.id, unitSeat: 'HOME-FIN-01', startOn: addDays(today, 7), endOn: addDays(today, 8) }).expect(409);
    const finding = (await http().post(`/control/checks/${created.id}/findings`).set('Cookie', ic).send({ title: 'Thanh toán khi biên bản chưa đủ chữ ký', severity: 'MEDIUM' }).expect(201)).body;
    const action = (await http().post(`/control/checks/${created.id}/actions`).set('Cookie', ic).send({ content: 'Bổ sung chữ ký giám sát cho 3 biên bản', ownerSeat: 'HOME-FIN-01', dueOn: addDays(today, 10), findingId: finding.id }).expect(201)).body;
    // Before the conclusion the owner does not see the draft recommendation.
    expect((await http().get('/control/actions').set('Cookie', fin).expect(200)).body.total).toBe(0);

    await http().post(`/control/checks/${created.id}/draft`).set('Cookie', ic).send({ text: 'Dự thảo: 3 hồ sơ thiếu chữ ký' }).expect(200);
    await http().post(`/control/checks/${created.id}/conclude`).set('Cookie', ic).send({ conclusion: 'Kết luận' }).expect(409);
    const unitView = (await http().get(`/control/checks/${created.id}`).set('Cookie', fin).expect(200)).body;
    expect(unitView).toMatchObject({ canAnswer: true, workNotes: '', checklist: [] });
    await http().get(`/control/checks/${created.id}`).set('Cookie', staff).expect(403);
    await http().post(`/control/checks/${created.id}/feedback`).set('Cookie', fin).send({ text: 'Đồng ý, sẽ bổ sung' }).expect(200);
    await http().post(`/control/checks/${created.id}/conclude`).set('Cookie', ic).send({ conclusion: 'Thanh toán đúng giá trị; 3 hồ sơ cần bổ sung chữ ký.', material: false }).expect(200);
    expect((await inbox(finUser.id)).map((n) => n.title)).toContain('Kiến nghị cần khắc phục: Bổ sung chữ ký giám sát cho 3 biên bản');

    const mine = (await http().get('/control/actions').set('Cookie', fin).expect(200)).body;
    expect(mine.items).toEqual([expect.objectContaining({ id: action.id, mine: true, ownerTitle: 'Kế toán trưởng kiêm Trưởng phòng Kế toán – Tài chính' })]);
    expect((await http().get('/control/actions').set('Cookie', staff).expect(200)).body.total).toBe(0);
    await http().post(`/control/actions/${action.id}/done`).set('Cookie', staff).send({ text: 'Đã xong' }).expect(404);
    await http().post(`/control/actions/${action.id}/done`).set('Cookie', ic).send({ text: 'Đã xong' }).expect(403);
    await http().post(`/control/actions/${action.id}/remind`).set('Cookie', fin).expect(403);
    await http().post(`/control/actions/${action.id}/remind`).set('Cookie', ic).expect(200);
    expect((await inbox(finUser.id)).map((n) => n.title)).toContain('Nhắc khắc phục kiến nghị: Bổ sung chữ ký giám sát cho 3 biên bản');
    // L50: internal control records follow-up on the recommendation from the check too.
    await http().post(`/control/actions/${action.id}/update`).set('Cookie', ic).send({ text: 'Đã làm việc với Kế toán trưởng' }).expect(200);
    await http().post(`/control/actions/${action.id}/update`).set('Cookie', fin).send({ text: 'Đã bổ sung 2/3' }).expect(200);
    await http().post(`/control/actions/${action.id}/done`).set('Cookie', fin).send({ text: 'Đã bổ sung đủ' }).expect(200);
    // L52: a recommendation reported done is followed up, not edited; the «Sửa» button is greyed out for it.
    await http().patch(`/control/checks/${created.id}/actions/${action.id}`).set('Cookie', ic).send({ content: 'Sửa sau khi xong', ownerSeat: 'HOME-FIN-01', dueOn: addDays(today, 10) }).expect(409);
    await http().post(`/control/actions/${action.id}/verify`).set('Cookie', fin).send({}).expect(403);
    await http().post(`/control/actions/${action.id}/verify`).set('Cookie', ic).send({ text: 'Đã đối chiếu bản gốc' }).expect(200);
    const closed = (await http().get(`/control/actions/${action.id}`).set('Cookie', ic).expect(200)).body;
    expect(closed).toMatchObject({ status: 'VERIFIED', verifiedBy: 'ksnb' });
    expect(closed.updates.map((u: { text: string }) => u.text)).toEqual(['Đã nhắc người chịu trách nhiệm', 'Đã làm việc với Kế toán trưởng', 'Đã bổ sung 2/3', 'Đã bổ sung đủ', 'Đã đối chiếu bản gốc']);

    // A late recommendation goes to its owner, then to the director, each once.
    const late = (await http().post(`/control/checks/${created.id}/actions`).set('Cookie', ic).send({ content: 'Ban hành quy trình đối chiếu', ownerSeat: 'HOME-FIN-01', dueOn: addDays(today, -4) }).expect(201)).body;
    const notifications = ctx.app.get(NotificationsService);
    const prisma = ctx.app.get(PrismaService);
    await controlReminders(prisma, notifications, new Date());
    await controlReminders(prisma, notifications, new Date());
    expect((await inbox(finUser.id)).filter((n) => n.title.startsWith('Kiến nghị quá hạn'))).toHaveLength(1);
    expect((await inbox(bossUser.id)).filter((n) => n.title.startsWith('Kiến nghị quá hạn'))).toEqual([expect.objectContaining({ link: `/theo-doi-kien-nghi?id=${late.id}` })]);

    const report = (await http().get(`/control/reports?kind=MONTH&period=${today.slice(0, 7)}`).set('Cookie', ic).expect(200)).body;
    expect(report.now.checks.concluded).toBe(1);
    expect(report.now.findings.total).toBe(1);
    expect(report.plan).toMatchObject({ year, items: 1, done: 1 });
  });
});

describe('internal control: IC-04 log and rights', () => {
  it('applies a seat rights change at once while the approval switch is off', async () => {
    await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: admin } = await signInAs('tphc', ['HOME-ADM-01']);
    const res = await http().patch('/positions/HOME-ADM-03').set('Cookie', admin).send({ permissions: ['ops.staff'] }).expect(200);
    expect(res.body.accessChange).toMatchObject({ status: 'APPLIED' });
    expect((await ctx.prisma.position.findUniqueOrThrow({ where: { code: 'HOME-ADM-03' } })).permissions).toEqual(['ops.staff']);
    expect((await http().get('/access-matrix').set('Cookie', admin).expect(200)).body.direct).toBe(true);
  });

  it('holds a seat rights change for the director, then applies it on approval', async () => {
    await ctx.prisma.parameter.update({ where: { code: 'TS-QUYEN-CAN-DUYET' }, data: { value: 'true' } });
    const { cookie: admin } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const pending = await http().patch('/positions/HOME-ADM-03').set('Cookie', admin).send({ title: 'Chuyên viên Hành chính – Nhân sự', permissions: ['ops.staff'] }).expect(202);
    expect(pending.body.accessChange).toMatchObject({ status: 'PENDING' });
    expect((await ctx.prisma.position.findUniqueOrThrow({ where: { code: 'HOME-ADM-03' } })).permissions).not.toEqual(['ops.staff']);
    await http().patch('/positions/HOME-ADM-03').set('Cookie', admin).send({ approvalRole: 'NEVER' }).expect(409);
    // Fields other than rights are saved at once.
    await http().patch('/positions/HOME-ADM-03').set('Cookie', admin).send({ level: 'L4' }).expect(200);

    await http().post(`/approvals/${pending.body.accessChange.approvalId}/approve`).set('Cookie', boss).send({}).expect(200);
    expect((await ctx.prisma.position.findUniqueOrThrow({ where: { code: 'HOME-ADM-03' } })).permissions).toEqual(['ops.staff']);
    // The director's own change applies directly, and is still recorded.
    const { cookie: director } = await signInAs('gd2', ['HOME-BOD-01', 'HOME-ADM-01']);
    await http().patch('/positions/HOME-SAL-03').set('Cookie', director).send({ approvalRole: 'NEVER' }).expect(200);

    const report = (await http().get('/control/access').set('Cookie', ic).expect(200)).body;
    expect(report.changes.map((c: { status: string; seat: string }) => [c.seat, c.status])).toEqual([
      ['Chuyên viên Marketing số & Dữ liệu khách hàng', 'APPLIED'],
      ['Chuyên viên Hành chính – Nhân sự', 'APPLIED'],
    ]);
    expect(report.changes[1].added).toEqual([]);
    expect(report.changes[1].removed.length).toBeGreaterThan(0);
  });

  it('logs sensitive reads and refused calls, and never lets the log be changed', async () => {
    const { cookie: hr, user: hrUser } = await signInAs('hcns', ['HOME-ADM-03']);
    const { cookie: staff, user: staffUser } = await signInAs('nv', ['HOME-SAL-02']);
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    await http().get('/staff').set('Cookie', hr).expect(200);
    await http().get('/staff').set('Cookie', staff).expect(403);
    await http().get('/control/anomalies').set('Cookie', staff).expect(403);
    await http().get('/positions/options').set('Cookie', hr).expect(200);
    await auditSettled();
    const rows = await eventually(() => ctx.prisma.auditLog.findMany({ where: { kind: 'READ' }, orderBy: { id: 'asc' } }), (r) => r.length >= 3);
    expect(rows.map((r) => [r.userId, r.path, r.status])).toEqual([
      [hrUser.id, '/staff', 200],
      [staffUser.id, '/staff', 403],
      [staffUser.id, '/control/anomalies', 403],
    ]);
    const report = (await http().get('/control/access').set('Cookie', ic).expect(200)).body;
    expect(report.totals).toMatchObject({ sensitiveReads: 1, denied: 2 });
    expect(report.denied.map((d: { name: string }) => d.name)).toEqual(['nv', 'nv']);
    await http().get('/control/access').set('Cookie', staff).expect(403);

    await expect(ctx.prisma.$executeRawUnsafe(`UPDATE "audit_log" SET "status" = 200 WHERE "status" = 403`)).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.$executeRawUnsafe(`DELETE FROM "audit_log"`)).rejects.toThrow(/append-only/);
  });
});

describe('internal control: the plan of a check (customer log L28–L30)', () => {
  it('keeps the full plan, tells every unit concerned and the team, drafts it with the AI and prints it in Word', async () => {
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const { cookie: saleHead, user: saleHeadUser } = await signInAs('tpkd', ['HOME-SAL-01']);
    const { user: seller } = await signInAs('nvkd', ['HOME-SAL-02']);
    const { user: designer } = await signInAs('kstk', ['HOME-PMO-03']);
    const { cookie: pmoHead, user: pmoHeadUser } = await signInAs('tppmo', ['HOME-PMO-01']);
    const { cookie: outsider, user: outsiderUser } = await signInAs('ktth', ['HOME-FIN-02']);
    const leader = await createUser('truongdoan', { fullName: 'Nguyễn Văn Thử' });
    const member = await createUser('thanhvien', { fullName: 'Lê Thị Mẫu' });
    const risk = (await http().post('/control/risks').set('Cookie', saleHead).send({ title: 'Chiết khấu vượt thẩm quyền', category: 'FRAUD', likelihood: 3, severity: 4 }).expect(201)).body;

    const plan = {
      title: 'Kiểm tra chiết khấu bán hàng', adHoc: true, area: 'Bán hàng', unitSeat: 'HOME-SAL-02', relatedSeats: ['HOME-PMO-03'],
      purpose: 'Đánh giá việc tuân thủ chính sách chiết khấu', basis: 'Quy chế bán hàng 2027\nKế hoạch kiểm soát năm 2027', method: 'BOTH',
      scope: 'Hợp đồng mua bán có chiết khấu\nPhê duyệt chiết khấu ngoài chính sách', startOn: addDays(today, 7), endOn: addDays(today, 9),
      dataFrom: '2026-01-01', dataTo: '2026-09-30', leaderId: leader.id, memberIds: [member.id, leader.id], requestedDocs: 'Danh sách hợp đồng có chiết khấu', riskIds: [risk.id], note: 'Làm việc buổi sáng',
    };
    await http().post('/control/checks').set('Cookie', ic).send({ ...plan, relatedSeats: ['HOME-XXX-99'] }).expect(400);
    await http().post('/control/checks').set('Cookie', ic).send({ ...plan, dataTo: '2025-12-31' }).expect(400);
    await http().post('/control/checks').set('Cookie', ic).send({ ...plan, method: 'PHONE' }).expect(400);
    const check = (await http().post('/control/checks').set('Cookie', ic).send(plan).expect(201)).body;
    expect(check).toMatchObject({ method: 'BOTH', leaderId: leader.id, memberIds: [member.id], relatedSeats: ['HOME-PMO-03'], riskIds: [risk.id], planText: '' });

    // L30: the AI drafts from what was declared; IC-01 keeps the edited text.
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(false);
    await http().post('/control/checks/ai-plan').set('Cookie', ic).send(plan).expect(409);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    await http().post('/control/checks/ai-plan').set('Cookie', saleHead).send(plan).expect(403);
    const brief = vi.spyOn(reader, 'brief').mockImplementation(async (input) => {
      expect(input.facts).toContain('Trưởng đoàn: Nguyễn Văn Thử');
      expect(input.facts).toContain('Rủi ro trọng tâm: Chiết khấu vượt thẩm quyền');
      expect(input.facts).toContain('Đơn vị, vị trí liên quan: Chuyên viên Quản lý thiết kế & Kỹ thuật');
      return { purpose: '- Đánh giá tuân thủ chính sách chiết khấu', content: '- Hợp đồng có chiết khấu' };
    });
    const { text } = (await http().post('/control/checks/ai-plan').set('Cookie', ic).send(plan).expect(200)).body;
    expect(brief).toHaveBeenCalledOnce();
    expect(text).toContain('**I. MỤC ĐÍCH, YÊU CẦU**\n- Đánh giá tuân thủ chính sách chiết khấu');
    await http().patch(`/control/checks/${check.id}`).set('Cookie', ic).send({ ...plan, planText: `${text}\n- Bổ sung: đối chiếu sao kê` }).expect(200);

    // L29: the notice reaches the unit, the related seat, the heads of both departments and the team, nobody else.
    await http().post(`/control/checks/${check.id}/notify`).set('Cookie', ic).expect(200);
    for (const u of [seller, saleHeadUser, designer, pmoHeadUser, leader, member]) expect((await inbox(u.id)).map((n) => n.title)).toContain('Thông báo kiểm tra: Kiểm tra chiết khấu bán hàng');
    expect(await inbox(outsiderUser.id)).toEqual([]);
    const seen = (await http().get(`/control/checks/${check.id}`).set('Cookie', pmoHead).expect(200)).body;
    expect(seen).toMatchObject({ canAnswer: false, checklist: [], names: { unit: 'Chuyên viên Kinh doanh & Giao dịch', leader: 'Nguyễn Văn Thử', members: ['Lê Thị Mẫu'], risks: ['Chiết khấu vượt thẩm quyền'] } });
    await http().get(`/control/checks/${check.id}`).set('Cookie', outsider).expect(403);

    const word = await http().get(`/control/checks/${check.id}/docx`).set('Cookie', ic).buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); }).expect(200);
    const printed = docxText(word.body as Buffer);
    for (const t of ['KẾ HOẠCH KIỂM TRA', 'Về việc: Kiểm tra chiết khấu bán hàng', 'Quy chế bán hàng 2027', 'I. MỤC ĐÍCH, YÊU CẦU', 'Bổ sung: đối chiếu sao kê', 'Nguyễn Văn Thử']) expect(printed).toContain(t);
    await http().get(`/control/checks/${check.id}/docx`).set('Cookie', outsider).expect(403);

    // An ad hoc check started without a notice tells them at the start instead.
    const sudden = (await http().post('/control/checks').set('Cookie', ic).send({ ...plan, title: 'Kiểm tra đột xuất quỹ', relatedSeats: [], memberIds: [] }).expect(201)).body;
    await http().post(`/control/checks/${sudden.id}/start`).set('Cookie', ic).expect(200);
    expect((await inbox(saleHeadUser.id)).map((n) => n.title)).toContain('Kiểm tra đột xuất: Kiểm tra đột xuất quỹ');
    expect((await inbox(designer.id)).map((n) => n.title)).not.toContain('Kiểm tra đột xuất: Kiểm tra đột xuất quỹ');
  });
});
