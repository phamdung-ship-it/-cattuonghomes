import { describe, expect, it } from 'vitest';
import { OFFICE_JOBS } from '../src/digital-staff/jobs/office';
import type { PrismaService } from '../src/prisma.service';
import { addDays } from '../src/digital-staff/jobs/types';
import { useApp } from './harness';

const today = '2026-12-03';
const now = new Date('2026-12-03T02:00:00Z');
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe('digital staff office duties', () => {
  const { ctx, createUser } = useApp();
  const run = async (key: string) => {
    const job = OFFICE_JOBS.find((j) => j.key === key)!;
    const g = await job.gather({ prisma: ctx.prisma as unknown as PrismaService, today, now });
    return g.findings.map((f) => f.text).join('\n');
  };

  it('gives every staff at least two duties', () => {
    for (const staff of ['HOME-AI-01', 'HOME-AI-04', 'HOME-AI-09', 'HOME-AI-10', 'HOME-AI-11', 'HOME-AI-12']) expect(OFFICE_JOBS.filter((j) => j.staff === staff).length).toBeGreaterThanOrEqual(2);
  });

  it('HOME-AI-01 chases approvals waiting over three days and builds the week with red alerts', async () => {
    const u = await createUser('nv');
    const { code: ruleCode } = await ctx.prisma.approvalRule.findFirstOrThrow();
    const ask = (title: string, createdAt: Date) => ctx.prisma.approvalRequest.create({ data: { ruleCode, docRef: title, title, amount: 5_000_000, ruledAmount: 5_000_000, createdById: u.id, createdAt, steps: { create: [{ order: 0, token: title, positionCode: 'HOME-BOD-01', label: 'Duyệt', status: 'PENDING' }] } } });
    await ask('Hồ sơ cũ', hoursAgo(5 * 24));
    await ask('Hồ sơ mới', hoursAgo(20));
    const sla = await run('approvals-sla');
    expect(sla).toContain('Hồ sơ cũ');
    expect(sla).not.toContain('Hồ sơ mới');

    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.alertRule.upsert({ where: { code: 'BR-TEST' }, update: {}, create: { code: 'BR-TEST', name: 'Quy tắc thử', module: 'T1', level: 'RED' } });
    await ctx.prisma.alert.create({ data: { code: 'CB-1', ruleCode: 'BR-TEST', level: 'RED', projectCode: '08', dedupeKey: 'a', content: 'Mốc khởi công trễ' } });
    await ctx.prisma.alert.create({ data: { code: 'CB-2', ruleCode: 'BR-TEST', level: 'RED', projectCode: '08', dedupeKey: 'b', content: 'Đã xử lý xong', status: 'RESOLVED' } });
    const week = await run('weekly-brief');
    expect(week).toContain('Mốc khởi công trễ');
    expect(week).not.toContain('Đã xử lý xong');
    expect(week).toContain('Chờ Giám đốc Khối duyệt: Hồ sơ mới');
  });

  it('HOME-AI-04 lists duties and contract obligations due within two weeks, open reviews and expiring signing powers', async () => {
    const u = await createUser('pc');
    await ctx.prisma.complianceTask.create({ data: { title: 'Báo cáo giám sát môi trường', dueOn: day(today), periods: { create: [
      { periodKey: 'K1', dueOn: day(addDays(today, 5)) },
      { periodKey: 'K2', dueOn: day(addDays(today, 40)) },
      { periodKey: 'K3', dueOn: day(addDays(today, 2)), status: 'ACCEPTED' },
    ] } } });
    await ctx.prisma.legalReview.create({ data: { code: 'RS-1', subject: 'HĐ thi công', dueOn: day(today), status: 'CLEARED', requestedById: u.id, obligations: [{ content: 'Nộp bảo lãnh thực hiện', dueOn: addDays(today, 3), done: false }, { content: 'Đã xong việc', dueOn: addDays(today, 3), done: true }] } });
    const due = await run('legal-deadlines');
    expect(due).toContain('kỳ K1');
    expect(due).not.toMatch(/kỳ K2|kỳ K3/);
    expect(due).toContain('Nộp bảo lãnh thực hiện');
    expect(due).not.toContain('Đã xong việc');

    await ctx.prisma.legalReview.create({ data: { code: 'RS-2', subject: 'HĐ tư vấn chờ rà', dueOn: day(addDays(today, 1)), requestedById: u.id } });
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty CP Cát Tường' } });
    const poa = (number: string, validTo: string) => ctx.prisma.signingAuthority.create({ data: { code: number, number, entityCode: 'CT', grantor: 'Chủ tịch', granteeName: 'Nguyễn Văn A', scope: 'Ký hợp đồng mua bán', validFrom: day('2026-01-01'), validTo: day(validTo), createdById: u.id } });
    await poa('UQ-SAP-HET', addDays(today, 10));
    await poa('UQ-CON-LAU', addDays(today, 90));
    const queue = await run('legal-queue');
    expect(queue).toContain('RS-2');
    expect(queue).not.toContain('RS-1');
    expect(queue).toContain('UQ-SAP-HET');
    expect(queue).not.toContain('UQ-CON-LAU');
  });

  it('HOME-AI-09 drafts payment reminders per customer without phone numbers and flags tickets open over a day', async () => {
    const sales = await createUser('kd');
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const contract = async (code: string, installments: { no: number; title: string; amount: number; dueOn: Date; paidAmount?: number }[]) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: `U-${code}`, kind: 'Căn hộ', status: 'CONTRACTED' } });
      const customer = await ctx.prisma.saleCustomer.create({ data: { code: `KH-${code}`, name: `Khách ${code}`, phone: '0912345678' } });
      return ctx.prisma.saleContract.create({ data: { code: `HD-${code}`, projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: sales.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: day('2026-06-01'), createdById: sales.id, installments: { create: installments } } });
    };
    const late = await contract('NO', [{ no: 1, title: 'Đợt 1', amount: 300_000_000, dueOn: day(addDays(today, -5)) }, { no: 2, title: 'Đợt 2', amount: 700_000_000, dueOn: day(addDays(today, 30)) }]);
    await contract('DU', [{ no: 1, title: 'Đợt 1', amount: 300_000_000, dueOn: day(addDays(today, 2)), paidAmount: 300_000_000 }]);
    const due = await run('instalment-reminders');
    expect(due).toContain('Khách NO');
    expect(due).toContain('đợt 1');
    expect(due).not.toContain('đợt 2');
    expect(due).not.toContain('Khách DU');
    expect(due).not.toContain('0912345678');

    const ticket = (code: string, createdAt: Date, status: 'OPEN' | 'CLOSED' = 'OPEN') => ctx.prisma.saleTicket.create({ data: { code, customerId: late.customerId, title: `Yêu cầu ${code}`, status, createdAt, respondBy: new Date(createdAt.getTime() + 4 * 3_600_000), resolveBy: new Date(createdAt.getTime() + 72 * 3_600_000) } });
    await ticket('TK-CU', hoursAgo(30));
    await ticket('TK-MOI', hoursAgo(2));
    await ticket('TK-DONG', hoursAgo(100), 'CLOSED');
    const tickets = await run('open-tickets');
    expect(tickets).toContain('TK-CU');
    expect(tickets).toContain('quá hạn phản hồi');
    expect(tickets).not.toMatch(/TK-MOI|TK-DONG/);
  });

  it('HOME-AI-10 sums the week by source and campaign, flags spend without leads and leads nobody called', async () => {
    const u = await createUser('mkt');
    const campaign = (code: string, spent: number) => ctx.prisma.saleCampaign.create({ data: { code, name: `Chiến dịch ${code}`, channel: 'FACEBOOK', spent, fromOn: day('2026-11-01'), toOn: day('2026-12-31'), status: 'APPROVED', createdById: u.id } });
    const c = await campaign('CD-CO-LEAD', 10_000_000);
    await campaign('CD-TON-TIEN', 20_000_000);
    await campaign('CD-CHUA-CHI', 0);
    await ctx.prisma.saleLead.create({ data: { code: 'L-1', name: 'Trần B', source: 'FACEBOOK', campaignId: c.id, status: 'CONVERTED', createdAt: hoursAgo(48) } });
    const funnel = await run('lead-funnel');
    expect(funnel).toContain('Nguồn Facebook: 1 mới, 1 đã liên hệ, 1 chuyển đổi');
    expect(funnel).toContain('CD-TON-TIEN');
    expect(funnel).toContain('chưa có lead nào');
    expect(funnel).not.toContain('CD-CHUA-CHI');

    await ctx.prisma.saleLead.create({ data: { code: 'L-CU', name: 'Lê C', createdAt: hoursAgo(72) } });
    await ctx.prisma.saleLead.create({ data: { code: 'L-MOI', name: 'Phạm D', createdAt: hoursAgo(1) } });
    const idle = await run('idle-leads');
    expect(idle).toContain('L-CU');
    expect(idle).toContain('chưa phân công');
    expect(idle).not.toMatch(/L-MOI|L-1/);
  });

  it('HOME-AI-11 reminds of ending contracts and certificates, late letters and attendance gaps', async () => {
    const a = await createUser('an', { fullName: 'Nguyễn An' });
    const b = await createUser('binh', { fullName: 'Trần Bình' });
    await ctx.prisma.labourContract.create({ data: { userId: a.id, kind: 'FIXED', signedOn: day('2025-12-13'), startsOn: day('2025-12-13'), endsOn: day(addDays(today, 10)) } });
    await ctx.prisma.labourContract.create({ data: { userId: b.id, kind: 'FIXED', signedOn: day('2025-12-13'), startsOn: day('2025-12-13'), endsOn: day(addDays(today, 10)) } });
    await ctx.prisma.labourContract.create({ data: { userId: b.id, kind: 'INDEFINITE', signedOn: day(today), startsOn: day(addDays(today, 11)) } });
    await ctx.prisma.certificate.create({ data: { userId: a.id, name: 'An toàn lao động', expiresOn: day(addDays(today, 5)) } });
    await ctx.prisma.certificate.create({ data: { userId: b.id, name: 'Chỉ huy trưởng', expiresOn: day(addDays(today, 200)) } });
    const dates = await run('staff-dates');
    expect(dates).toContain('Nguyễn An: hợp đồng lao động');
    expect(dates).toContain('An toàn lao động');
    expect(dates).not.toContain('Trần Bình');

    const letter = (subject: string, extra: object) => ctx.prisma.letter.create({ data: { direction: 'IN', issuedOn: day(addDays(today, -3)), counterpart: 'Sở Xây dựng', subject, createdById: a.id, ...extra } });
    await letter('Chưa giao ai', { status: 'NEW', receivedOn: day(addDays(today, -1)) });
    await letter('Đang trong hạn', { status: 'OPEN', replyDue: day(addDays(today, 1)), assigneeId: b.id });
    const letters = await run('late-letters');
    expect(letters).toContain('Chưa giao ai');
    expect(letters).not.toContain('Đang trong hạn');

    const yesterday = day(addDays(today, -1));
    await ctx.prisma.attendancePunch.createMany({ data: [
      { userId: a.id, at: hoursAgo(20), day: yesterday, kind: 'IN' },
      { userId: b.id, at: hoursAgo(20), day: yesterday, kind: 'IN' },
      { userId: b.id, at: hoursAgo(12), day: yesterday, kind: 'OUT' },
    ] });
    const punches = await run('attendance-gaps');
    expect(punches).toContain('Nguyễn An');
    expect(punches).toContain('thiếu giờ ra');
    expect(punches).not.toContain('Trần Bình');
  });

  it('HOME-AI-12 runs the control rules without quoting phone numbers and reports open anomalies and right changes', async () => {
    const partner = (taxCode: string, name: string, phone: string) => ctx.prisma.partner.create({ data: { taxCode, name, role: 'NCC', bank: 'BIDV', accountNo: taxCode, phone, search: name } });
    await partner('0101', 'Công ty Xây dựng Minh An', '0987654321');
    await partner('0102', 'Công ty Vật liệu Phú Gia', '0987654321');
    await partner('0103', 'Công ty Điện Sáng', '0911222333');
    const rules = await run('control-rules');
    expect(rules).toContain('Nhà thầu trùng chủ');
    expect(rules).toContain('Minh An');
    expect(rules).not.toContain('Điện Sáng');
    expect(rules).not.toContain('0987654321');

    const u = await createUser('qt', { fullName: 'Quản trị' });
    await ctx.prisma.controlAnomaly.create({ data: { rule: 'SPLIT', refKey: 'SPLIT:x', title: 'Ba hồ sơ chia nhỏ' } });
    await ctx.prisma.controlAnomaly.create({ data: { rule: 'SPLIT', refKey: 'SPLIT:y', title: 'Đã kết luận', status: 'CLEARED' } });
    await ctx.prisma.accessChange.create({ data: { positionCode: 'HOME-FIN-02', before: { permissions: ['finance.view'], approvalRole: '' }, after: { permissions: ['finance.view', 'finance.pay'], approvalRole: '' }, requestedById: u.id, createdAt: hoursAgo(48) } });
    const report = await run('control-report');
    expect(report).toContain('Ba hồ sơ chia nhỏ');
    expect(report).not.toContain('Đã kết luận');
    expect(report).toContain('thêm finance.pay');
  });
});
