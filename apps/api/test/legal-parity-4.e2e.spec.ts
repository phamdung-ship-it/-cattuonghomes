import { DocumentReader } from '../src/intake/reader';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('legal parity, fourth wave', () => {
  // The shared harness does not empty these registers; the codes below are fixed.
  beforeEach(() => ctx.prisma.$executeRawUnsafe('TRUNCATE "law_document", "law_bulletin", "compliance_object", "compliance_event", "legal_condition_def" CASCADE'));
  afterEach(() => vi.restoreAllMocks());

  it('approves a bulletin, then publishes it as a separate step by Pháp chế', async () => {
    const { cookie: legal, user: legalUser } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: other, user: otherUser } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const b = await ctx.prisma.lawBulletin.create({ data: { code: 'BT-2026-0001', title: 'Bản tin tháng 11', items: [{ headline: 'Luật mới', summary: 'Tóm tắt', points: ['Điểm 1'], advice: '' }], createdById: legalUser.id } });
    await http().post(`/legal/bulletins/${b.id}/submit`).set('Cookie', legal).expect(200);
    const { approvalId } = await ctx.prisma.lawBulletin.findUniqueOrThrow({ where: { id: b.id } });
    await http().post(`/approvals/${approvalId}/approve`).set('Cookie', head).send({ note: 'Đồng ý' }).expect(200);

    const approved = (await http().get(`/legal/bulletins/${b.id}`).set('Cookie', legal).expect(200)).body;
    expect(approved).toMatchObject({ status: 'APPROVED', publishedAt: null, can: { publish: true } });
    // Approved is not published: nobody outside Pháp chế reads it or hears of it yet.
    await http().get(`/legal/bulletins/${b.id}`).set('Cookie', other).expect(404);
    expect(await ctx.prisma.notification.count({ where: { userId: otherUser.id } })).toBe(0);

    await http().post(`/legal/bulletins/${b.id}/publish`).set('Cookie', other).expect(403);
    expect((await http().post(`/legal/bulletins/${b.id}/publish`).set('Cookie', legal).expect(200)).body.recipients).toBeGreaterThan(0);
    await http().post(`/legal/bulletins/${b.id}/publish`).set('Cookie', legal).expect(409);
    expect((await http().get(`/legal/bulletins/${b.id}`).set('Cookie', other).expect(200)).body.status).toBe('PUBLISHED');
    expect(await ctx.prisma.notification.count({ where: { userId: otherUser.id, title: 'Bản tin pháp luật: Bản tin tháng 11' } })).toBe(1);
  });

  it('lets the AI read an advice request’s files into the research thread only', async () => {
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Cát Tường' } });
    const { cookie: asker } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: legal, user: legalUser } = await signInAs('phapche', ['HOME-ADM-02']);
    const a = (await http().post('/legal/advice').set('Cookie', asker).send({ question: 'Có được chuyển nhượng hợp đồng trước bàn giao không?', topic: 'REAL_ESTATE', occurredOn: '2026-11-20', wantedBy: '2026-12-05', priority: 'HIGH', facts: 'Khách muốn chuyển nhượng.', entityCode: 'CT' }).expect(201)).body;
    await http().post(`/legal/advice/${a.id}/assign`).set('Cookie', head).send({ assigneeId: legalUser.id }).expect(200);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const brief = vi.spyOn(reader, 'brief').mockResolvedValue({ summary: '- Hợp đồng mua bán số 12', facts: '- Ký 01/03/2026', issues: 'Không có', missing: 'Không có' });
    await http().post(`/legal/advice/${a.id}/read-files`).set('Cookie', legal).expect(409);
    await http().post('/files').set('Cookie', asker).field('ownerType', 'legaladvice').field('ownerId', a.id).attach('file', Buffer.from('Hợp đồng mua bán căn hộ số 12 ký ngày 01/03/2026'), 'hop-dong.txt').expect(201);
    await http().post(`/legal/advice/${a.id}/read-files`).set('Cookie', asker).expect(403);
    const read = (await http().post(`/legal/advice/${a.id}/read-files`).set('Cookie', legal).expect(200)).body;
    expect(read.thread.at(-1)).toMatchObject({ role: 'ai', text: expect.stringContaining('Hợp đồng mua bán số 12') });
    expect(brief.mock.calls[0]![0].parts).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'text', text: expect.stringContaining('số 12 ký ngày') })]));
    // The requester never sees the research.
    expect((await http().get(`/legal/advice/${a.id}`).set('Cookie', asker).expect(200)).body.thread).toEqual([]);
  });

  it('shows the profile verification state and lets only the head verify it', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head, user: headUser } = await signInAs('tphc', ['HOME-ADM-01']);
    await ctx.prisma.legalEntity.createMany({ data: [{ code: 'CT', name: 'Công ty Cát Tường' }, { code: 'HB', name: 'Công ty Hòa Bình' }] });
    await ctx.prisma.legalEntityVersion.create({ data: { entityCode: 'CT', kind: 'PROFILE', key: 'PROFILE', data: { form: 'JSC' }, validFrom: new Date('2026-01-01'), createdById: headUser.id } });
    const states = async () => Object.fromEntries((await http().get('/legal-entities/overview').set('Cookie', head).expect(200)).body.items.map((e: { code: string; profileState: string }) => [e.code, e.profileState]));
    expect(await states()).toEqual({ CT: 'PENDING', HB: 'NONE' });
    await http().post('/legal-entities/CT/verify-profile').set('Cookie', legal).expect(403);
    await http().post('/legal-entities/HB/verify-profile').set('Cookie', head).expect(409);
    await http().post('/legal-entities/CT/verify-profile').set('Cookie', head).expect(200);
    expect(await states()).toEqual({ CT: 'VERIFIED', HB: 'NONE' });
    await ctx.prisma.legalEntityVersion.create({ data: { entityCode: 'CT', kind: 'OFFICER', key: 'o1', data: { role: 'LEGAL_REP', name: 'A' }, validFrom: new Date('2026-02-01'), createdById: headUser.id } });
    expect((await states()).CT).toBe('PENDING');
  });

  it('checks who may sign by the kind of document a grant covers', async () => {
    const { cookie: head, user: headUser } = await signInAs('tphc', ['HOME-ADM-01']);
    const { user: signer } = await signInAs('gdda', ['HOME-SAL-01']);
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Cát Tường' } });
    const grant = { number: '05/2026/UQ', entityCode: 'CT', grantor: 'Chủ tịch', granteeId: signer.id, granteeName: 'gdda', scope: 'Ký hợp đồng mua bán', amountLimit: '1000000000', validFrom: '2026-01-01' };
    await http().post('/signing-authorities').set('Cookie', head).send({ ...grant, docKinds: ['NOPE'] }).expect(400);
    await http().post('/signing-authorities').set('Cookie', head).send({ ...grant, docKinds: ['HOP_DONG'] }).expect(201);
    const check = (q: string) => http().get(`/signing-authorities/check?userId=${signer.id}&entityCode=CT&on=2026-11-27${q}`).set('Cookie', head).expect(200).then((r) => r.body);
    expect(await check('&docKind=HOP_DONG&amount=500000000')).toMatchObject({ ok: true });
    expect(await check('&docKind=QUYET_DINH')).toMatchObject({ ok: false, message: expect.stringContaining('không gồm loại văn bản Quyết định') });
    expect(await check('&docKind=HOP_DONG&amount=2000000000')).toMatchObject({ ok: false, message: expect.stringContaining('vượt hạn mức') });
    expect(headUser.id).toBeTruthy();
  });

  it('picks licence conditions from the shared catalogue for the licence types it names', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: other } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const def = (await http().post('/legal/condition-catalogue').set('Cookie', legal).send({ title: 'Có cán bộ PCCC được huấn luyện', kind: 'MANDATORY', licenceTypes: ['FIRE'], evidenceRequired: 'Giấy chứng nhận huấn luyện', basis: 'NĐ 136/2020', reviewMonths: 12 }).expect(201)).body;
    expect(def.code).toMatch(/^DK-/);
    await http().post('/legal/condition-catalogue').set('Cookie', other).send({ title: 'X', kind: 'MANDATORY', evidenceRequired: 'Y' }).expect(403);
    const fire = await ctx.prisma.legalRecord.create({ data: { kind: 'LICENSE', licenceType: 'FIRE', name: 'Giấy chứng nhận PCCC' } });
    const build = await ctx.prisma.legalRecord.create({ data: { kind: 'LICENSE', licenceType: 'CONSTRUCTION', name: 'Giấy phép xây dựng' } });
    await http().post(`/legal/licences/${build.id}/conditions`).set('Cookie', legal).send({ defId: def.id }).expect(400);
    await http().post(`/legal/licences/${fire.id}/conditions`).set('Cookie', legal).send({ defId: def.id }).expect(201);
    await http().post(`/legal/licences/${fire.id}/conditions`).set('Cookie', legal).send({ defId: def.id }).expect(409);
    const c = await ctx.prisma.legalCondition.findFirstOrThrow({ where: { recordId: fire.id } });
    expect(c).toMatchObject({ defId: def.id, title: 'Có cán bộ PCCC được huấn luyện', evidenceRequired: 'Giấy chứng nhận huấn luyện', status: 'UNASSESSED' });
    expect(c.nextReviewOn).not.toBeNull();
    await http().delete(`/legal/condition-catalogue/${def.id}`).set('Cookie', legal).expect(409);
    expect((await http().get('/legal/condition-catalogue').set('Cookie', legal).expect(200)).body.items[0]).toMatchObject({ used: 1 });
  });

  it('runs the template store: registration, rejection, statutory models and the three-source middle column', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: other } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const body = 'Điều 1. Đối tượng\nBên A cho thuê căn hộ.\nĐiều 2. Giá thuê\nGiá thuê hằng tháng.';
    const reg = (await http().post('/legal/templates/register').set('Cookie', other).send({ group: 'B', kind: Object.keys((await http().get('/legal/templates').set('Cookie', legal)).body.kinds.B)[0], name: 'Mẫu của kinh doanh', body }).expect(201)).body;
    const list = async (store: string, who = legal) => (await http().get(`/legal/templates?store=${store}`).set('Cookie', who).expect(200)).body;
    expect((await list('USER')).items.map((t: { code: string }) => t.code)).toEqual([reg.code]);
    expect((await list('PENDING')).items.map((t: { code: string }) => t.code)).toContain(reg.code);
    expect((await list('', other)).items.map((t: { code: string }) => t.code)).toContain(reg.code);
    const regId = (await ctx.prisma.contractTemplate.findFirstOrThrow({ where: { code: reg.code } })).id;
    await http().post(`/legal/templates/${regId}/reject`).set('Cookie', other).send({ note: 'Không dùng' }).expect(403);
    await http().post(`/legal/templates/${regId}/reject`).set('Cookie', legal).send({ note: 'Trùng mẫu chính thức' }).expect(200);

    const law = await ctx.prisma.lawDocument.create({ data: { number: '96/2024/NĐ-CP', title: 'Nghị định kinh doanh bất động sản', docType: 'DECREE', createdById: (await ctx.prisma.user.findFirstOrThrow()).id, verifiedAt: new Date() } });
    const kind = Object.keys((await list('')).kinds.B)[0];
    const model = (await http().post('/legal/templates').set('Cookie', legal).send({ group: 'B', kind, name: 'Mẫu hợp đồng theo Nghị định 96', body: 'Điều 1. Đối tượng\nTheo mẫu pháp luật.\nĐiều 2. Giá\nTheo mẫu pháp luật.\nĐiều 3. Bàn giao\nTheo mẫu pháp luật.', origin: 'LAW' }).expect(201)).body;
    await http().post(`/legal/templates/${model.id}/submit`).set('Cookie', legal).expect(400);
    await http().patch(`/legal/templates/${model.id}`).set('Cookie', legal).send({ legalFormKind: 'MANDATORY', basisLawId: law.id, basisArticle: 'Phụ lục II' }).expect(200);
    await http().post(`/legal/templates/${model.id}/submit`).set('Cookie', legal).expect(200);
    const { approvalId } = await ctx.prisma.contractTemplate.findUniqueOrThrow({ where: { id: model.id } });
    await http().post(`/approvals/${approvalId}/approve`).set('Cookie', head).send({ note: 'Ban hành' }).expect(200);
    expect((await list('LAW')).items.map((t: { status: string; legalFormLabel: string; basisLaw: string }) => [t.status, t.legalFormLabel, t.basisLaw])).toEqual([['ACTIVE', 'Mẫu bắt buộc', '96/2024/NĐ-CP']]);

    // A later amending text marks the template «needs update».
    const amending = await ctx.prisma.lawDocument.create({ data: { number: '10/2027/NĐ-CP', title: 'Sửa đổi', docType: 'DECREE', issuedOn: new Date(Date.now() + 864e5), createdById: law.createdById } });
    await ctx.prisma.lawRelation.create({ data: { fromId: amending.id, toId: law.id, kind: 'AMENDS' } });
    expect((await list('UPDATE')).items[0]).toMatchObject({ needsUpdate: true, updateReasons: [expect.stringContaining('10/2027/NĐ-CP')] });

    const review = await ctx.prisma.legalReview.create({ data: { code: 'TD-2026-0001', subject: 'Hợp đồng thuê', draft: 'Điều 1. Đối tượng\nBên A cho thuê căn hộ.\nĐiều 2. Giá\nGiá thuê.', requestedById: law.createdById, dueOn: new Date('2026-12-31') } });
    const tw = (await http().post(`/legal/integrated-reviews/${review.id}/three-way`).set('Cookie', legal).send({ basisLawId: law.id }).expect(200)).body;
    expect(tw).toMatchObject({ mode: 'LAW_TEMPLATE', basis: expect.stringContaining('Mẫu pháp luật') });
    expect(tw.rows.some((r: { rule: string | null }) => r.rule?.includes('Theo mẫu pháp luật'))).toBe(true);
  });

  it('versions a standard clause with its risk note', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const c = (await http().post('/legal/clauses').set('Cookie', legal).send({ title: 'Phạt vi phạm', body: 'Phạt 8% giá trị phần vi phạm.', riskNote: 'Vượt 8% bị vô hiệu' }).expect(201)).body;
    await http().patch(`/legal/clauses/${c.id}`).set('Cookie', legal).send({ title: 'Phạt vi phạm', body: 'Phạt 8% giá trị phần nghĩa vụ vi phạm.', riskNote: 'Vượt 8% bị vô hiệu' }).expect(200);
    await http().patch(`/legal/clauses/${c.id}`).set('Cookie', legal).send({ title: 'Phạt vi phạm', topic: 'Phạt vi phạm', body: 'Phạt 8% giá trị phần nghĩa vụ vi phạm.', riskNote: 'Vượt 8% bị vô hiệu' }).expect(200);
    const k = (await http().get('/legal/knowledge').set('Cookie', legal).expect(200)).body.clauses[0];
    expect(k).toMatchObject({ version: 2, riskNote: 'Vượt 8% bị vô hiệu', history: [{ version: 1, body: 'Phạt 8% giá trị phần vi phạm.' }] });
  });

  it('opens a regular period per project meeting the activation rule, and one per entity of a several-entity duty', async () => {
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    await signInAs('ktt', ['HOME-FIN-01']);
    await ctx.prisma.legalEntity.createMany({ data: [{ code: 'CT', name: 'Công ty Cát Tường' }, { code: 'HB', name: 'Công ty Hòa Bình' }] });
    const big = (await http().post('/legal/compliance-objects').set('Cookie', head).send({ kind: 'PROJECT', name: 'Dự án lớn', entityCode: 'CT', attributes: { tong_von_ty: '1200' } }).expect(201)).body;
    await http().post('/legal/compliance-objects').set('Cookie', head).send({ kind: 'PROJECT', name: 'Dự án nhỏ', entityCode: 'CT', attributes: { tong_von_ty: '80' } }).expect(201);
    expect((await http().get('/legal/compliance-objects').set('Cookie', head).expect(200)).body.fields).toEqual(['tong_von_ty']);
    const schedules = [{ cycle: 'QUARTERLY', dueDay: 30, monthsAfter: 1 }];
    await http().post('/legal/duties').set('Cookie', head).send({ title: 'Sai', kind: 'REPORT', recurrence: 'QUARTERLY', ownerSeat: 'HOME-FIN-01', schedules, activation: [{ field: 'tong_von_ty', op: 'GT', value: '1000' }] }).expect(400);
    const perProject = (await http().post('/legal/duties').set('Cookie', head).send({ title: 'Báo cáo giám sát đầu tư', kind: 'REPORT', recurrence: 'QUARTERLY', ownerSeat: 'HOME-FIN-01', schedules, objectKind: 'PROJECT', activation: [{ field: 'tong_von_ty', op: 'GT', value: '1000' }] }).expect(201)).body;
    const periods = await ctx.prisma.compliancePeriod.findMany({ where: { taskId: perProject.id } });
    expect(periods.length).toBeGreaterThan(0);
    expect(new Set(periods.map((p) => p.objectId))).toEqual(new Set([big.id]));
    const { code } = await ctx.prisma.complianceObject.findUniqueOrThrow({ where: { id: big.id } });
    expect(periods.every((p) => p.periodKey.endsWith(` · ${code}`) && p.entityCode === 'CT')).toBe(true);

    const perEntity = (await http().post('/legal/duties').set('Cookie', head).send({ title: 'Báo cáo tài chính', kind: 'REPORT', recurrence: 'QUARTERLY', ownerSeat: 'HOME-FIN-01', schedules, entityCodes: ['CT', 'HB'] }).expect(201)).body;
    const byEntity = await ctx.prisma.compliancePeriod.findMany({ where: { taskId: perEntity.id } });
    expect(new Set(byEntity.map((p) => p.entityCode))).toEqual(new Set(['CT', 'HB']));
    expect(byEntity.length % 2).toBe(0);
  });

  it('keeps Jessica’s notes beside the check, and corrects then re-checks a failed period', async () => {
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: owner } = await signInAs('ktt', ['HOME-FIN-01']);
    const duty = (await http().post('/legal/duties').set('Cookie', head).send({ title: 'Báo cáo thuế', kind: 'REPORT', recurrence: 'ONCE', dueOn: '2026-12-20', ownerSeat: 'HOME-FIN-01', checklist: [{ name: 'Tờ khai', evidenceKind: 'REPORT', required: true }, { name: 'Phụ lục', evidenceKind: 'REPORT', required: true }] }).expect(201)).body;
    const period = await ctx.prisma.compliancePeriod.findFirstOrThrow({ where: { taskId: duty.id } });
    const items = await ctx.prisma.complianceChecklistItem.findMany({ where: { taskId: duty.id }, orderBy: { ord: 'asc' } });
    const sub = (await http().post(`/legal/periods/${period.id}/submit`).set('Cookie', owner).send({ submittedOn: '2026-12-10', itemId: items[0]!.id, receiptNo: 'BN-1', withFiles: true }).expect(200)).body;
    await http().post('/files').set('Cookie', owner).field('ownerType', 'compliancesubmission').field('ownerId', sub.id).attach('file', Buffer.from('Tờ khai thuế quý 4'), 'to-khai.txt').expect(201);

    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    vi.spyOn(reader, 'brief').mockResolvedValue({ c1: 'Không khớp số liệu | Doanh thu khác sổ' });
    await http().post(`/legal/periods/${period.id}/ai-check`).set('Cookie', owner).expect(403);
    await http().post(`/legal/periods/${period.id}/ai-check`).set('Cookie', legal).expect(200);
    const d = (await http().get(`/legal/periods/${period.id}`).set('Cookie', legal).expect(200)).body;
    expect(d.checklist.map((m: { ai: { result: string } | null; result: string | null }) => [m.ai?.result, m.result])).toEqual([['MISMATCH', null], ['MISSING', null]]);

    await http().post(`/legal/periods/${period.id}/corrections`).set('Cookie', legal).send({ action: 'Nộp lại tờ khai đúng số liệu', dueOn: '2027-01-10' }).expect(409);
    await http().post(`/legal/periods/${period.id}/conclude`).set('Cookie', legal).send({ verdict: 'FAILED', note: 'Số liệu không khớp' }).expect(200);
    await http().post(`/legal/periods/${period.id}/corrections`).set('Cookie', legal).send({ action: 'Nộp lại tờ khai đúng số liệu', dueOn: '2020-01-10' }).expect(400);
    const c = (await http().post(`/legal/periods/${period.id}/corrections`).set('Cookie', legal).send({ action: 'Nộp lại tờ khai đúng số liệu', dueOn: '2099-01-10' }).expect(201)).body;
    await http().post(`/legal/corrections/${c.id}/recheck`).set('Cookie', legal).send({ result: 'PASSED', note: 'Đạt rồi' }).expect(409);
    await http().post(`/legal/corrections/${c.id}/report`).set('Cookie', legal).send({ report: 'Đã nộp lại' }).expect(403);
    await http().post(`/legal/corrections/${c.id}/report`).set('Cookie', owner).send({ report: 'Đã nộp tờ khai bổ sung' }).expect(200);
    await http().post(`/legal/corrections/${c.id}/recheck`).set('Cookie', legal).send({ result: 'PASSED', note: 'Số liệu đã khớp' }).expect(200);
    const after = (await http().get(`/legal/periods/${period.id}`).set('Cookie', owner).expect(200)).body;
    expect(after.corrections).toMatchObject([{ status: 'PASSED', statusLabel: 'Tái kiểm tra đạt', report: 'Đã nộp tờ khai bổ sung' }]);
  });

  it('counts letters out and their numbers by the legal entity that prints them', async () => {
    const { cookie: legal, user } = await signInAs('phapche', ['HOME-ADM-02']);
    await ctx.prisma.legalEntity.createMany({ data: [{ code: 'AA', name: 'Công ty Mẫu A' }, { code: 'BB', name: 'Công ty Mẫu B' }] });
    await ctx.prisma.entityLetterhead.create({ data: { entityCode: 'AA', docCode: 'MA', fullName: 'CÔNG TY MẪU A', updatedById: user.id } });
    await ctx.prisma.project.create({ data: { code: '77', name: 'Dự án mẫu', search: 'du an mau', investorCode: 'BB' } });
    const base = { direction: 'OUT' as const, issuedOn: new Date('2026-03-02'), counterpart: 'Đối tác', subject: 'Công văn', createdById: user.id, kind: 'LETTER' as const, year: 2026 };
    await ctx.prisma.letter.create({ data: { ...base, projectCode: '77', number: '01/CV-MB', seq: 1, status: 'CLOSED' } });
    const voided = await ctx.prisma.letter.create({ data: { ...base, projectCode: '77', number: '', status: 'DRAFT' } });
    await ctx.prisma.letterVoidNumber.create({ data: { direction: 'OUT', year: 2026, seq: 2, number: '02/CV-MB', letterId: voided.id, reason: 'Ghi nhầm', voidedById: user.id } });
    await ctx.prisma.letter.create({ data: { ...base, number: '03/CV-MA', seq: 3, status: 'CLOSED' } });

    const s = (await http().get('/legal/letter-stats?year=2026').set('Cookie', legal).expect(200)).body;
    // No project: the entity with the saved letterhead; a project: its investor.
    expect(s.byUnit.map((r: { entity: string; written: number }) => [r.entity, r.written])).toEqual([['Công ty Mẫu A', 1], ['Công ty Mẫu B', 2]]);
    expect(s.numbers).toMatchObject([
      { entity: 'Công ty Mẫu A', kind: 'LETTER', numbered: 1, last: '03/CV-MA', voided: 0 },
      { entity: 'Công ty Mẫu B', kind: 'LETTER', numbered: 1, last: '01/CV-MB', voided: 1 },
    ]);
  });
});
