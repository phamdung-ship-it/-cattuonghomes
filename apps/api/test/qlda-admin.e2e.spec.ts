import ExcelJS from 'exceljs';
import { auditSettled } from '../src/audit/audit.interceptor';
import { eventually, useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const parts: Buffer[] = [];
  res.on('data', (c: Buffer) => parts.push(c));
  res.on('end', () => cb(null, Buffer.concat(parts)));
};

beforeEach(async () => {
  await ctx.prisma.$executeRawUnsafe('TRUNCATE "form_template", "std_document", "record_flow", "md_catalog", "code_list", "import_batch", "law_document" CASCADE');
});

/** One approver per step, in order: the engine refuses the same person on two steps. */
async function approve(requestId: string, ...cookies: string[]) {
  for (const c of cookies) await http().post(`/approvals/${requestId}/approve`).set('Cookie', c).send({ note: 'Đồng ý' }).expect(200);
}

describe('QLDA admin and knowledge (SCR-CM-23, SCR-T2-12, SCR-CM-18, SCR-CM-09, SCR-CM-17, SCR-CM-13)', () => {
  it('lists forms by source, hides expired ones, and adds a legal form only after approval', async () => {
    const { cookie: legal, user } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { cookie: phapche } = await signInAs('phapche', ['HOME-ADM-02']);
    await ctx.prisma.formTemplate.createMany({ data: [
      { code: 'BMAU-A', source: 'LEGAL', name: 'Tờ trình thẩm định', kind: 'TO_TRINH', issuingCode: '217/2026/NĐ-CP', tasks: [{ code: 'DA.23', name: 'Thẩm tra' }], search: 'bmau-a to trinh tham dinh' },
      { code: 'BMAU-OLD', source: 'LEGAL', name: 'Mẫu PC11 cũ', validTo: new Date('2026-09-14'), search: 'bmau-old mau pc11 cu' },
      { code: 'STD-BM-01', source: 'HANDBOOK', name: 'Phiếu trình duyệt thiết kế', formNumber: 'BM-01', fields: [{ label: 'Tên dự án', template: '....' }], search: 'std-bm-01 phieu trinh duyet' },
    ] });
    const all = (await http().get('/form-library').set('Cookie', legal).expect(200)).body;
    expect(all).toMatchObject({ total: 2, hiddenExpired: 1, canPropose: true });
    expect(all.sources.find((s: { value: string }) => s.value === 'LEGAL').count).toBe(1);
    expect((await http().get('/form-library?expired=true&q=pc11').set('Cookie', legal).expect(200)).body.items[0]).toMatchObject({ code: 'BMAU-OLD', validity: 'EXPIRED' });
    expect((await http().get('/form-library?task=DA.23').set('Cookie', legal).expect(200)).body.total).toBe(1);

    const law = await ctx.prisma.lawDocument.create({ data: { number: '347/2026/NĐ-CP', title: 'Nghị định PCCC', docType: 'ND', verifiedAt: new Date(), createdById: user.id } });
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const dto = { name: 'Mẫu PC11 mới', lawId: law.id, kind: 'DON_DE_NGHI', reason: 'Nghị định mới thay mẫu' };
    await http().post('/form-library/proposals').set('Cookie', site).send(dto).expect(403);
    const p = (await http().post('/form-library/proposals').set('Cookie', legal).send(dto).expect(201)).body;
    expect((await http().get('/form-library?q=pc11 moi').set('Cookie', legal).expect(200)).body.total).toBe(0);
    await approve(p.requestId, phapche, head);
    expect((await http().get('/form-library?q=pc11 moi').set('Cookie', legal).expect(200)).body.items[0]).toMatchObject({ issuingCode: '347/2026/NĐ-CP', validity: 'VALID' });
  });

  it('reads the handbook by section, finds requirements without accents and lists the checklist', async () => {
    const { cookie } = await signInAs('thietke', ['HOME-PMO-03']);
    await ctx.prisma.stdDocument.create({ data: { code: 'CT-DS-2026-V01', title: 'Sổ tay Tiêu chuẩn Thiết kế Cát Tường' } });
    const root = await ctx.prisma.stdSection.create({ data: { id: '00000000-0000-4000-8000-000000000001', documentCode: 'CT-DS-2026-V01', code: 'I', kind: 'CHUONG', sortOrder: 1, title: 'Quy hoạch', pageFrom: 20, pageTo: 30 } });
    const s = await ctx.prisma.stdSection.create({ data: { id: '00000000-0000-4000-8000-000000000002', documentCode: 'CT-DS-2026-V01', code: 'I.1', kind: 'MUC', parentId: root.id, sortOrder: 2, title: 'Mật độ xây dựng', pageFrom: 21, pageTo: 22, body: 'Chỉ tiêu quy hoạch' } });
    await ctx.prisma.stdRequirement.create({ data: { id: '00000000-0000-4000-8000-000000000003', sectionId: s.id, code: 'I.1-01', itemName: 'Mật độ', level: 'BAT_BUOC', marker: '★', content: 'Mật độ xây dựng thuần ≤ 40%', refCodes: ['QCVN 01:2021'], pageFrom: 21, pageTo: 21, search: 'i.1-01 mat do mat do xay dung thuan' } });
    await ctx.prisma.stdChecklistItem.create({ data: { id: '00000000-0000-4000-8000-000000000004', sectionId: s.id, code: 'CL-I-01', chapter: 'I', itemNo: 1, content: 'Kiểm tra mật độ', refCodes: [], page: 160 } });

    const h = (await http().get('/handbook').set('Cookie', cookie).expect(200)).body;
    expect(h.counts).toMatchObject({ sections: 2, requirements: 1, checklist: 1 });
    const sec = (await http().get('/handbook/sections/I.1').set('Cookie', cookie).expect(200)).body;
    expect(sec).toMatchObject({ parent: { code: 'I' }, requirements: [{ code: 'I.1-01', level: 'BAT_BUOC' }], checklist: [{ code: 'CL-I-01' }], citation: expect.stringContaining('mục I.1') });
    await http().get('/handbook/sections/ZZ').set('Cookie', cookie).expect(404);
    expect((await http().get('/handbook/requirements?q=mat do').set('Cookie', cookie).expect(200)).body).toMatchObject({ total: 1, items: [{ section: { code: 'I.1' } }] });
    expect((await http().get('/handbook/checklist').set('Cookie', cookie).expect(200)).body).toMatchObject({ total: 1, chapters: [{ value: 'I', count: 1 }] });
  });

  it('changes a record flow only through RECORD_FLOW and keeps the old version in its history', async () => {
    const { cookie: it } = await signInAs('it', ['HOME-ADM-04']);
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: boss } = await signInAs('giamdoc', ['HOME-BOD-01']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    await ctx.prisma.recordFlow.create({ data: { code: 'T3_THANH_TOAN', name: 'Đề nghị thanh toán', module: 'T3', hasMoney: true, entryRoles: ['HOME-PMO-04'], steps: [{ no: 1, name: 'Kiểm tra', roles: ['HOME-FIN-02'], deadline: 3, unit: 'NGAY_LAM_VIEC' }], approverRole: 'HOME-PMO-01', escalation: 'GDDA>LD', ruleCode: 'PAYMENT', search: 't3_thanh_toan de nghi thanh toan' } });
    const list = (await http().get('/record-flows?money=true').set('Cookie', site).expect(200)).body;
    expect(list).toMatchObject({ total: 1, canPropose: false, items: [{ code: 'T3_THANH_TOAN', ruleCode: 'PAYMENT' }] });
    expect((await http().get('/record-flows/T3_THANH_TOAN').set('Cookie', site).expect(200)).body.rule).toMatchObject({ code: 'PAYMENT' });

    const change = { entryRoles: ['HOME-PMO-04'], steps: [{ name: 'Kiểm tra', roles: ['HOME-FIN-02'], deadline: 2, unit: 'NGAY_LAM_VIEC' }], approverRole: 'HOME-PMO-01', escalation: 'GDDA>LD', reason: 'Rút hạn kiểm tra' };
    await http().post('/record-flows/T3_THANH_TOAN/proposals').set('Cookie', site).send(change).expect(403);
    await http().post('/record-flows/T3_THANH_TOAN/proposals').set('Cookie', it).send({ ...change, steps: [{ name: 'Kiểm tra', roles: ['HOME-XXX-99'] }] }).expect(400);
    const p = (await http().post('/record-flows/T3_THANH_TOAN/proposals').set('Cookie', it).send(change).expect(201)).body;
    await http().post('/record-flows/T3_THANH_TOAN/proposals').set('Cookie', it).send(change).expect(409);
    await http().post(`/approvals/${p.requestId}/approve`).set('Cookie', legal).send({}).expect(200);
    await http().post(`/approvals/${p.requestId}/approve`).set('Cookie', boss).send({}).expect(200);
    const f = (await http().get('/record-flows/T3_THANH_TOAN').set('Cookie', site).expect(200)).body;
    expect(f).toMatchObject({ version: 2, steps: [{ deadline: 2 }], history: [{ version: 1 }], proposal: null });
  });

  it('indexes the shared catalogues and filters their values by reference date', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    await ctx.prisma.mdCatalog.create({ data: { code: 'MD-06', name: 'Cơ quan (có lịch sử)', owner: 'Pháp chế', expectedMain: 33 } });
    await ctx.prisma.codeList.create({ data: { code: 'LCQ', mdCode: 'MD-06', name: 'Loại cơ quan' } });
    await ctx.prisma.codeItem.createMany({ data: [
      { listCode: 'LCQ', code: 'LCQ-SO', name: 'Sở', search: 'lcq-so so' },
      { listCode: 'LCQ', code: 'LCQ-CU', name: 'Phòng cấp huyện', validTo: new Date('2025-06-30'), search: 'lcq-cu phong cap huyen' },
    ] });
    const idx = (await http().get('/md-catalogs').set('Cookie', cookie).expect(200)).body;
    expect(idx[0]).toMatchObject({ code: 'MD-06', lists: 1, items: 2 });
    expect((await http().get('/md-catalogs/MD-06').set('Cookie', cookie).expect(200)).body.total).toBe(2);
    expect((await http().get('/md-catalogs/MD-06?on=2026-11-28').set('Cookie', cookie).expect(200)).body.items.map((i: { code: string }) => i.code)).toEqual(['LCQ-SO']);
    await http().get('/md-catalogs/MD-99').set('Cookie', cookie).expect(404);
  });

  it('exports a catalogue and loads it back, updating known codes and adding new ones (L46)', async () => {
    const { cookie } = await signInAs('adm', ['HOME-ADM-04']);
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    await ctx.prisma.mdCatalog.create({ data: { code: 'MD-06', name: 'Cơ quan', owner: 'Pháp chế' } });
    await ctx.prisma.codeList.create({ data: { code: 'LCQ', mdCode: 'MD-06', name: 'Loại cơ quan' } });
    await ctx.prisma.codeItem.create({ data: { listCode: 'LCQ', code: 'LCQ-SO', name: 'Sở', sortOrder: 1, search: 'lcq-so so' } });
    const file = (await http().get('/md-catalogs/MD-06/import/template').set('Cookie', pmo).buffer(true).parse(binary as never).expect(200)).body as Buffer;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    expect(ws.getRow(2).getCell(2).value).toBe('LCQ-SO');
    ws.getRow(2).getCell(3).value = 'Sở chuyên ngành';
    ws.addRow(['lcq', 'LCQ-UB', 'Ủy ban nhân dân', '', '', '01/07/2025', '', 'Luật TCCQĐP']);
    ws.addRow(['XYZ', 'X-1', 'Sai bảng']);
    ws.addRow(['LCQ', 'LCQ-UB', 'Trùng mã']);
    const edited = Buffer.from(await wb.xlsx.writeBuffer());
    await http().post('/md-catalogs/MD-06/import/preview').set('Cookie', pmo).attach('file', edited, 'md.xlsx').expect(403);
    const rows = (await http().post('/md-catalogs/MD-06/import/preview').set('Cookie', cookie).attach('file', edited, 'md.xlsx').expect(200)).body.rows;
    expect(rows.map((r: { status: string }) => r.status)).toEqual(['ok', 'ok', 'error', 'error']);
    const done = (await http().post('/md-catalogs/MD-06/import/commit').set('Cookie', cookie).field('rows', '2,3,4').attach('file', edited, 'md.xlsx').expect(200)).body;
    expect(done).toMatchObject({ created: 2, failed: [{ row: 4 }] });
    const items = await ctx.prisma.codeItem.findMany({ where: { listCode: 'LCQ' }, orderBy: { sortOrder: 'asc' } });
    expect(items.map((i) => [i.code, i.name, i.sortOrder])).toEqual([['LCQ-SO', 'Sở chuyên ngành', 1], ['LCQ-UB', 'Ủy ban nhân dân', 2]]);
    expect(items[1]!.validFrom?.toISOString().slice(0, 10)).toBe('2025-07-01');
    expect((await http().get('/md-catalogs/MD-06?q=uy ban').set('Cookie', pmo).expect(200)).body.total).toBe(1);
  });

  it('writes an import batch only once it is approved', async () => {
    const { cookie: it } = await signInAs('it', [], { systemAdmin: true });
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const blank = (await http().get('/data-templates/03/file').set('Cookie', it).buffer(true).parse(binary as never).expect(200)).body as Buffer;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(blank as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Dữ liệu')!;
    for (let i = 2; i <= ws.rowCount; i++) ws.getRow(i).values = [];
    ws.getRow(2).values = ['ZZ', 'Nhóm thử', 'Có', null, null];
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    const before = await ctx.prisma.standardItem.count();

    const b = (await http().post('/data-templates/03/batches').set('Cookie', it).attach('file', file, '03.xlsx').expect(201)).body;
    expect(await ctx.prisma.standardItem.count()).toBe(before);
    const row = (await http().get(`/import-batches/${b.id}`).set('Cookie', it).expect(200)).body;
    expect(row).toMatchObject({ code: expect.stringMatching(/^LO-\d{4}-0001$/), status: 'PENDING', rowsRead: 1, created: 1, writtenAt: null });
    await approve(b.requestId, head);
    expect(await ctx.prisma.standardItem.count()).toBe(before + 1);
    const done = (await http().get('/import-batches?mine=true').set('Cookie', it).expect(200)).body;
    expect(done.items[0]).toMatchObject({ status: 'APPROVED', writtenAt: expect.any(String) });
    expect(done.items[0].file).toBeUndefined();
  });

  it('logs the record, project and field names of a write and filters by them', async () => {
    const { cookie } = await signInAs('it', ['HOME-ADM-04']);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án thử' }).expect(201);
    await http().patch('/parameters/TS-KHONG-CO').set('Cookie', cookie).send({ value: '5' }).expect(404);
    await auditSettled();
    const rows = await eventually(() => http().get('/audit-log?entity=projects').set('Cookie', cookie).then((r) => r.body), (b) => b.total >= 1);
    expect(rows.items[0]).toMatchObject({ entity: 'projects', fields: expect.arrayContaining(['code', 'name']) });
    expect(rows.entities.map((e: { value: string }) => e.value)).toEqual(expect.arrayContaining(['projects', 'parameters']));
    expect((await http().get('/audit-log?entity=parameters&result=denied').set('Cookie', cookie).expect(200)).body.total).toBe(1);
    const x = await http().get('/audit-log/xlsx?entity=projects').set('Cookie', cookie).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    await http().get('/audit-log').set('Cookie', site).expect(403);
  });

  it('groups full search results by kind and pages one kind', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án Thử Nghiệm' }).expect(201);
    await ctx.prisma.formTemplate.create({ data: { code: 'BMAU-T', source: 'LEGAL', name: 'Mẫu thử nghiệm', search: 'bmau-t mau thu nghiem' } });
    const r = (await http().get('/search/all?q=thu nghiem').set('Cookie', cookie).expect(200)).body;
    expect(r.groups.map((g: { kind: string }) => g.kind)).toEqual(expect.arrayContaining(['Dự án', 'Mẫu biểu']));
    expect((await http().get('/search/all?q=thu nghiem&kind=Mẫu biểu').set('Cookie', cookie).expect(200)).body.groups).toHaveLength(1);
    expect((await http().get('/search/all?q=t').set('Cookie', cookie).expect(200)).body.total).toBe(0);
  });

  it('draws a contract sample, refuses its creator as checker, and closes only when every field is checked', async () => {
    const { cookie: maker } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: checker } = await signInAs('phapche2', ['HOME-ADM-02']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    await http().post('/projects').set('Cookie', maker).send({ code: '11', name: 'Dự án thử' }).expect(403);
    await ctx.prisma.project.create({ data: { code: '11', name: 'Dự án thử' } });
    for (let i = 1; i <= 8; i++) await ctx.prisma.contract.create({ data: { projectCode: '11', number: `HĐ-${i}`, name: 'Tư vấn', contractor: 'Công ty A', value: String(i * 1000), status: 'ACTIVE' } });
    await http().post('/contract-sample-audits').set('Cookie', site).send({ project: '11' }).expect(403);
    const a = (await http().post('/contract-sample-audits').set('Cookie', maker).send({ project: '11' }).expect(201)).body;
    const d = (await http().get(`/contract-sample-audits/${a.id}`).set('Cookie', maker).expect(200)).body;
    expect(d).toMatchObject({ population: 8, required: 5 });
    expect(d.lines.filter((l: { mandatory: boolean }) => l.mandatory).map((l: { contract: { number: string } }) => l.contract.number)).toEqual(expect.arrayContaining(['HĐ-8', 'HĐ-7', 'HĐ-6']));
    const ok = { partyA: 'OK', taxCode: 'OK', signedOn: 'OK', signer: 'OK' };
    await http().patch(`/contract-sample-audits/${a.id}/lines/${d.lines[0].id}`).set('Cookie', maker).send(ok).expect(403);
    await http().patch(`/contract-sample-audits/${a.id}/lines/${d.lines[0].id}`).set('Cookie', checker).send({ ...ok, signer: 'WRONG' }).expect(400);
    await http().post(`/contract-sample-audits/${a.id}/close`).set('Cookie', checker).expect(400);
    for (const l of d.lines) await http().patch(`/contract-sample-audits/${a.id}/lines/${l.id}`).set('Cookie', checker).send(ok).expect(200);
    await http().post(`/contract-sample-audits/${a.id}/close`).set('Cookie', checker).expect(200);
    await http().patch(`/contract-sample-audits/${a.id}/lines/${d.lines[0].id}`).set('Cookie', checker).send(ok).expect(409);
  });

  it('lists the laws our records cite with their validity today', async () => {
    const { cookie, user } = await signInAs('phaply', ['HOME-PMO-02']);
    await ctx.prisma.lawDocument.create({ data: { number: '105/2025/NĐ-CP', title: 'Nghị định PCCC cũ', docType: 'ND', validTo: new Date('2026-09-14'), createdById: user.id } });
    await ctx.prisma.formTemplate.create({ data: { code: 'BMAU-PC11', source: 'LEGAL', name: 'Mẫu PC11', issuingCode: '105/2025/NĐ-CP' } });
    await ctx.prisma.formTemplate.create({ data: { code: 'BMAU-X', source: 'LEGAL', name: 'Mẫu X', issuingCode: '999/2026/NĐ-CP' } });
    const r = (await http().get('/law-citations').set('Cookie', cookie).expect(200)).body;
    expect(r.ended).toBe(1);
    expect(r.items[0]).toMatchObject({ number: '105/2025/NĐ-CP', state: 'ENDED', where: 'Kho mẫu biểu' });
    const missing = (await http().get('/law-citations?q=999/2026').set('Cookie', cookie).expect(200)).body;
    expect(missing.items).toEqual([expect.objectContaining({ state: 'UNKNOWN', stateLabel: 'Chưa có trong danh mục' })]);
  });

  it('flags people holding both the director and the QLDA head seats in the access review', async () => {
    const { cookie } = await signInAs('it', ['HOME-ADM-04']);
    await signInAs('kiemnhiem', ['HOME-BOD-01', 'HOME-PMO-01']);
    const r = (await http().get('/access-review').set('Cookie', cookie).expect(200)).body;
    expect(r.multi).toEqual([expect.objectContaining({ username: 'kiemnhiem', conflict: true })]);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    await http().get('/access-review').set('Cookie', site).expect(403);
    expect((await http().get('/me').set('Cookie', site).expect(200)).body.holdings).toEqual([expect.objectContaining({ code: 'HOME-PMO-05', current: true })]);
  });
});
