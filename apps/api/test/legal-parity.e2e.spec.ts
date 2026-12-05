import ExcelJS from 'exceljs';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function library(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Theo dõi tuân thủ');
  ws.getRow(1).values = ['STT', 'BÁO CÁO', 'CSPL', 'Loại Báo cáo', '', '', '', '', 'Hạn nộp', 'Bộ phận thực hiện', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10'];
  ws.mergeCells('D1:H1');
  ws.getRow(2).values = ['', '', '', 'Tháng', 'Quý', '6 tháng', 'Năm', 'Khác'];
  for (const c of ['A', 'B', 'C', 'I', 'J', 'K', 'L', 'M', 'N', 'O']) ws.mergeCells(`${c}1:${c}2`);
  ws.getRow(3).values = ['1', 'Báo cáo thuế GTGT', 'Luật Quản lý thuế', 'x', '', '', '', '', 'ngày 20 của tháng tiếp theo', 'Kế toán', '', '', 'Đã nộp: 19/08'];
  ws.getRow(4).values = ['', '', '', '', 'x', '', '', '', 'ngày 30 của tháng tiếp theo'];
  for (const c of ['A', 'B', 'C', 'J']) ws.mergeCells(`${c}3:${c}4`);
  ws.getRow(5).values = ['2', 'Báo cáo theo yêu cầu', 'Luật Đầu tư', '', 'x', '', '', '', 'Khi có yêu cầu'];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('legal parity, third wave', () => {
  // The shared harness does not empty these registers; the codes and law numbers below are fixed.
  beforeEach(() => ctx.prisma.$executeRawUnsafe('TRUNCATE "law_document", "legal_impact", "compliance_object", "compliance_event", "compliance_report", "personal_certificate" CASCADE'));

  it('imports a duty with its second deadline and filed history; approval opens the history as received and the rest after it', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const file = await library();
    const preview = (await http().post('/legal/compliance-import/preview').set('Cookie', legal).attach('file', file, 'thu-vien.xlsx').expect(200)).body.rows;
    expect(preview).toHaveLength(2);
    expect(preview[0]).toMatchObject({ status: 'ok', labels: { content: 'Báo cáo thuế GTGT · 2 mốc · 1 kỳ đã nộp kế thừa' } });
    // The deadline is never guessed: the row is refused until the cell is fixed.
    expect(preview[1].status).toBe('error');
    expect((await http().post('/legal/compliance-import/commit').set('Cookie', legal).attach('file', file, 'thu-vien.xlsx').field('rows', '1,2').expect(200)).body).toMatchObject({ created: 1, failed: [{ row: 2 }] });

    const duty = await ctx.prisma.complianceTask.findFirstOrThrow({ where: { title: 'Báo cáo thuế GTGT' } });
    expect((duty.schedules as { cycle: string }[]).map((s) => s.cycle)).toEqual(['MONTHLY', 'QUARTERLY']);
    expect(await ctx.prisma.compliancePeriod.count({ where: { taskId: duty.id } })).toBe(0);
    await http().post(`/legal/duties/${duty.id}/approve`).set('Cookie', head).expect(200);
    const periods = await ctx.prisma.compliancePeriod.findMany({ where: { taskId: duty.id }, orderBy: { dueOn: 'asc' } });
    expect(periods.find((p) => p.periodKey === '2026-M07')).toMatchObject({ status: 'SUBMITTED', inherited: true });
    expect(periods.find((p) => p.periodKey === '2026-M10')).toMatchObject({ status: 'OPEN', inherited: false });
    expect(periods.some((p) => p.periodKey === '2026-M09' || p.periodKey === '2026-Q3')).toBe(false);
  });

  it('opens an event period on the duties that follow the event, once per event, for the right kind of object', async () => {
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { user: owner } = await signInAs('ktt', ['HOME-FIN-01']);
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Cát Tường' } });
    const project = (await http().post('/legal/compliance-objects').set('Cookie', head).send({ kind: 'PROJECT', name: 'Dự án A', entityCode: 'CT' }).expect(201)).body;
    const site = (await http().post('/legal/compliance-objects').set('Cookie', head).send({ kind: 'FACILITY', name: 'Toà B', entityCode: 'CT' }).expect(201)).body;
    const base = { kind: 'REPORT', recurrence: 'IRREGULAR', ownerSeat: 'HOME-FIN-01', objectKind: 'PROJECT', triggerEvents: ['PROJECT_CHANGE'] };
    await http().post('/legal/duties').set('Cookie', head).send({ ...base, title: 'Báo cáo điều chỉnh', schedules: [{ cycle: 'MONTHLY', dueDay: 15, monthsAfter: 1 }] }).expect(400);
    const duty = (await http().post('/legal/duties').set('Cookie', head).send({ ...base, title: 'Báo cáo điều chỉnh dự án', schedules: [{ cycle: 'IRREGULAR', daysAfter: 10 }] }).expect(201)).body;

    expect((await http().post('/legal/compliance-events').set('Cookie', head).send({ kind: 'PROJECT_CHANGE', objectId: site.id, occurredOn: '2026-11-20', description: 'Điều chỉnh toà B' }).expect(201)).body.periods).toBe(0);
    const logged = (await http().post('/legal/compliance-events').set('Cookie', head).send({ kind: 'PROJECT_CHANGE', objectId: project.id, occurredOn: '2026-11-20', description: 'Điều chỉnh chủ trương' }).expect(201)).body;
    expect(logged.periods).toBe(1);
    const period = await ctx.prisma.compliancePeriod.findFirstOrThrow({ where: { taskId: duty.id } });
    expect(period).toMatchObject({ periodKey: logged.code, objectId: project.id, status: 'OPEN' });
    expect(period.dueOn.toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(await ctx.prisma.notification.count({ where: { userId: owner.id, title: { startsWith: 'Phát sinh kỳ' } } })).toBe(1);
    expect((await http().get('/legal/compliance-events').set('Cookie', head).expect(200)).body.items[0]).toMatchObject({ kindLabel: 'Điều chỉnh dự án', object: 'Dự án A', periods: 1 });
  });

  it('keeps the duty basis picked from the library, its escalation seat and own template', async () => {
    const { cookie: head, user } = await signInAs('tphc', ['HOME-ADM-01']);
    const law = await ctx.prisma.lawDocument.create({ data: { number: '145/2020/NĐ-CP', title: 'Nghị định hướng dẫn Bộ luật Lao động', docType: 'DECREE', createdById: user.id, provisions: { create: [{ ord: 1, label: 'Điều 4', content: 'Báo cáo sử dụng lao động' }] } }, include: { provisions: true } });
    const duty = { title: 'Báo cáo lao động', kind: 'REPORT', recurrence: 'YEARLY', dueOn: '2026-12-05', ownerSeat: 'HOME-ADM-02', escalationSeat: 'HOME-ADM-04', reminderSubject: 'Nhắc riêng: {nghia_vu}', reminderBody: 'Kính gửi {phu_trach}, hạn {han}.' };
    await http().post('/legal/duties').set('Cookie', head).send({ ...duty, basisRefs: [{ lawId: law.id, provisionId: law.provisions[0]!.id }] }).expect(400);
    await ctx.prisma.lawDocument.update({ where: { id: law.id }, data: { verifiedAt: new Date(), verifiedById: user.id } });
    const r = (await http().post('/legal/duties').set('Cookie', head).send({ ...duty, basisRefs: [{ lawId: law.id, provisionId: law.provisions[0]!.id }] }).expect(201)).body;
    const d = (await http().get(`/legal/duties/${r.id}`).set('Cookie', head).expect(200)).body;
    expect(d.basisRefs).toEqual([expect.objectContaining({ label: 'Điều 4, 145/2020/NĐ-CP' })]);
    expect(d).toMatchObject({ escalationSeat: 'HOME-ADM-04', reminderSubject: 'Nhắc riêng: {nghia_vu}' });
    expect(d.owner).toContain(' · ');
    // The impact search finds the duty through the picked text, not only through its number written in the basis.
    const related = (await http().get(`/legal/impacts/related?lawId=${law.id}`).set('Cookie', head).expect(200)).body;
    expect(related.map((x: { kind: string }) => x.kind)).toContain('DUTY');
  });

  it('takes a verified certificate as licence evidence and still needs a second person to check it', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const lic = await ctx.prisma.legalRecord.create({ data: { kind: 'LICENSE', name: 'Chứng chỉ năng lực xây dựng', conditions: { create: [{ title: 'Chỉ huy trưởng hạng II', evidenceRequired: 'Chứng chỉ hành nghề' }] } }, include: { conditions: true } });
    const cid = lic.conditions[0]!.id;
    const cert = (await http().post('/legal/certificates').set('Cookie', legal).send({ holderName: 'Nguyễn Văn A', certType: 'Chứng chỉ hành nghề chỉ huy trưởng hạng II', certNo: 'HN-01', validTo: '2028-01-01' }).expect(201)).body;
    const ev = (await http().post(`/legal/licences/conditions/${cid}/evidence`).set('Cookie', legal).send({ certificateId: cert.id }).expect(201)).body;
    await http().post(`/legal/licences/evidence/${ev.id}/check`).set('Cookie', head).send({ result: 'VALID' }).expect(409);
    await http().post(`/legal/certificates/${cert.id}/verify`).set('Cookie', head).expect(200);
    await http().post(`/legal/licences/evidence/${ev.id}/check`).set('Cookie', legal).send({ result: 'VALID' }).expect(403);
    await http().post(`/legal/licences/evidence/${ev.id}/check`).set('Cookie', head).send({ result: 'VALID' }).expect(200);
    await http().post(`/legal/licences/conditions/${cid}/status`).set('Cookie', legal).send({ status: 'MET' }).expect(200);
    await http().delete(`/legal/certificates/${cert.id}`).set('Cookie', legal).expect(409);
    // Editing the certificate clears its verification, and the condition no longer stands on it.
    await http().patch(`/legal/certificates/${cert.id}`).set('Cookie', legal).send({ holderName: 'Nguyễn Văn A', certType: 'Chứng chỉ hành nghề chỉ huy trưởng hạng II', validTo: '2028-01-01' }).expect(200);
    const detail = (await http().get(`/legal/licences/${lic.id}`).set('Cookie', legal).expect(200)).body;
    expect(detail.conditions[0].state).toBe('EVIDENCE_EXPIRED');
  });

  it('issues a compliance report whose figures stay as issued', async () => {
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    await http().post('/legal/duties').set('Cookie', head).send({ title: 'Báo cáo tài chính năm', kind: 'REPORT', recurrence: 'ONCE', dueOn: '2026-12-20', ownerSeat: 'HOME-ADM-02' }).expect(201);
    const issued = (await http().post('/legal/compliance-reports').set('Cookie', head).send({ from: '2026-12-01', to: '2026-12-31' }).expect(201)).body;
    await http().post('/legal/duties').set('Cookie', head).send({ title: 'Công bố thông tin', kind: 'DISCLOSURE', recurrence: 'ONCE', dueOn: '2026-12-22', ownerSeat: 'HOME-ADM-02' }).expect(201);
    const list = (await http().get('/legal/compliance-reports').set('Cookie', head).expect(200)).body.items;
    expect(list).toEqual([expect.objectContaining({ code: issued.code, total: 1 })]);
    await http().get(`/legal/compliance-reports/${issued.id}/docx`).set('Cookie', head).expect(200).expect('Content-Type', /officedocument/);
  });

  it('re-versions a confirmed impact assessment and finds templates and internal documents that cite the law', async () => {
    const { cookie: legal, user } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const law = await ctx.prisma.lawDocument.create({ data: { number: '96/2024/QH15', title: 'Luật Kinh doanh bất động sản', docType: 'LAW', createdById: user.id } });
    await ctx.prisma.contractTemplate.create({ data: { code: 'HDMB', kind: 'SPA', name: 'Hợp đồng mua bán căn hộ', body: 'Căn cứ Luật Kinh doanh bất động sản số 96/2024/QH15' } });
    await ctx.prisma.letter.create({ data: { direction: 'OUT', kind: 'REGULATION', number: '01/2026/QC-HOME', issuedOn: new Date('2026-01-05'), numberedAt: new Date(), counterpart: 'Nội bộ', subject: 'Quy chế bán hàng', body: 'Căn cứ 96/2024/QH15', createdById: user.id } });
    const kinds = (await http().get(`/legal/impacts/related?lawId=${law.id}`).set('Cookie', legal).expect(200)).body.map((x: { kind: string }) => x.kind).sort();
    expect(kinds).toEqual(['LETTER', 'TEMPLATE']);

    const { id } = (await http().post('/legal/impacts').set('Cookie', legal).send({ title: 'Luật KDBĐS 2024', lawId: law.id, source: '96/2024/QH15', changeSummary: 'Thay đổi điều kiện bán', withRelated: true }).expect(201)).body;
    const items = (await http().get(`/legal/impacts/${id}`).set('Cookie', legal).expect(200)).body.items as { id: string; kind: string }[];
    await http().patch(`/legal/impacts/items/${items.find((i) => i.kind === 'LETTER')!.id}`).set('Cookie', legal).send({ status: 'SKIPPED' }).expect(200);
    await http().patch(`/legal/impacts/items/${items.find((i) => i.kind === 'TEMPLATE')!.id}`).set('Cookie', legal).send({ status: 'CONFIRMED' }).expect(200);
    await http().post(`/legal/impacts/${id}/revise`).set('Cookie', legal).expect(409);
    await http().post(`/legal/impacts/${id}/submit`).set('Cookie', legal).expect(200);
    await http().post(`/legal/impacts/${id}/confirm`).set('Cookie', head).expect(200);
    await http().patch(`/legal/impacts/${id}`).set('Cookie', legal).send({ title: 'Luật KDBĐS 2024', source: '96/2024/QH15', changeSummary: 'Sửa' }).expect(409);
    expect((await http().post(`/legal/impacts/${id}/revise`).set('Cookie', legal).expect(200)).body.versionNo).toBe(2);
    const v2 = (await http().get(`/legal/impacts/${id}`).set('Cookie', legal).expect(200)).body;
    expect(v2).toMatchObject({ status: 'DRAFT', versionNo: 2, confirmedBy: null, history: [expect.objectContaining({ versionNo: 1 })] });
    expect(v2.items.map((i: { kind: string; status: string }) => [i.kind, i.status])).toEqual([['TEMPLATE', 'PROPOSED']]);
  });
});
