import { zipSync, strToU8 } from 'fflate';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IntakeService } from '../src/intake/intake.service';
import { DocumentReader, type ReadInput, type Reading } from '../src/intake/reader';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const dir = mkdtempSync(join(tmpdir(), 'intake-'));
process.env.FILES_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sure = (r: Partial<Reading>): Reading => ({
  docType: 'UNKNOWN', typeConfidence: 0.99, title: '', number: '', issuedOn: '', issuer: '', signed: true, lotCode: '', stepCode: '', folderIndex: -1, folderConfidence: 0.99, fields: [], summary: '', ...r,
});

describe('papers in, data out (spec 16)', () => {
  it('reads what lands in the inbox, files the sure ones and queues the rest for their owners', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', shortName: 'DHP', search: '08' } });
    await ctx.prisma.work.create({ data: { code: '08.09', projectCode: '08', name: 'Hạ tầng kỹ thuật' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G07', name: 'Hạ tầng kỹ thuật', startMonth: 2, endMonth: 46 } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: design } = await signInAs('thietke', ['HOME-PMO-03']);
    const tree = (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body;
    const works = tree.folders.find((f: { name: string; parentId: string }) => f.name === 'Chi phí xây dựng');
    await http().post('/dossier/08/folders').set('Cookie', pmo).send({ parentId: works.id, name: 'G07 - Hạ tầng kỹ thuật' }).expect(201);
    const inbox = tree.folders.find((f: { code: string; parentId: string | null }) => f.code === '00' && !f.parentId);

    const intake = ctx.app.get(IntakeService);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const at = (input: ReadInput, end: string) => input.folders.findIndex((f) => f.split(' — ')[0]!.endsWith(end));
    vi.spyOn(reader, 'read').mockImplementation(async (input) => {
      const reading = (): Reading => {
        if (input.fileName === 'qd-khlcnt.pdf') {
          return sure({ docType: 'SELECTION_PLAN', title: 'Phê duyệt kế hoạch lựa chọn nhà thầu gói G07', number: '15/QĐ-ĐHP', issuedOn: '2026-11-10', issuer: 'Liên danh Đại Hưng Phát – Thành Đông', lotCode: 'G07', stepCode: '1.1', folderIndex: at(input, 'G07 - Hạ tầng kỹ thuật / 01 Pháp lý nội bộ'), fields: [{ key: 'lotPrice', value: '180000000000', confidence: 0.97, page: 2 }, { key: 'method', value: 'Đấu thầu rộng rãi', confidence: 0.9, page: 2 }] });
        }
        if (input.fileName === 'cong-van-den.pdf') return sure({ docType: 'LETTER', title: 'Giấy mời họp', number: '195/CV-TNMT', issuedOn: '2026-11-02', folderIndex: at(input, '06.1 Văn bản đến'), fields: [{ key: 'sender', value: 'Phòng Tài nguyên', confidence: 0.98, page: 1 }] });
        if (input.fileName === 'hop-dong-g07.pdf') return sure({ docType: 'CONTRACT', signed: false, title: 'Thi công hạ tầng kỹ thuật', number: '12/2026/HĐXD', issuedOn: '2026-11-12', lotCode: 'G07', stepCode: '2.1', folderIndex: at(input, 'G07 - Hạ tầng kỹ thuật / 05 Hợp đồng và phụ lục'), fields: [{ key: 'contractor', value: 'Công ty Hạ tầng A', confidence: 0.99, page: 1 }, { key: 'value', value: '175000000000', confidence: 0.99, page: 3 }] });
        if (input.fileName === 'ban-ve.pdf') return sure({ docType: 'DRAWING', title: 'Mặt bằng tầng 1', number: 'KT-101', issuedOn: '2026-11-05', folderIndex: at(input, '02.4 Thiết kế bản vẽ thi công'), fields: [{ key: 'discipline', value: 'Kiến trúc', confidence: 0.99, page: 1 }, { key: 'revision', value: 'B', confidence: 0.99, page: 1 }] });
        if (input.fileName === 'loi.pdf') throw new Error('Dịch vụ đọc tài liệu trả lỗi 500.');
        return sure({ docType: 'UNKNOWN', typeConfidence: 0.2 });
      };
      return { reading: reading(), models: ['light', 'sharp'], usage: { inputTokens: 1000, outputTokens: 100 } };
    });
    const drop = (name: string, body = name, hint?: string) => {
      const req = http().post('/files').set('Cookie', pmo).field('ownerType', 'dossier').field('ownerId', inbox.id);
      if (hint) req.field('hint', hint);
      return req.attach('file', Buffer.from(body), name).expect(201);
    };
    const drain = async () => { while (await intake.processNext()); };
    const list = async () => (await http().get('/intake/08').set('Cookie', pmo).expect(200)).body;

    await drop('qd-khlcnt.pdf');
    await drop('cong-van-den.pdf', 'cong van', '1. Thu hồi đất+ GPMB');
    await drop('hop-dong-g07.pdf');
    await drop('ban-sao.pdf', 'cong van');
    await drop('khong-ro.pdf');
    await drain();
    let l = await list();
    // The letter was sure and needs nobody, so it is filed and renamed; its copy is refused as a duplicate.
    expect(l.counts).toEqual({ WAITING: 1, FILED: 1, DRAFT: 1, DUPLICATE: 1, UNCLASSIFIED: 1 });
    expect(l.items.find((i: { status: string }) => i.status === 'FILED')).toMatchObject({ name: 'cong-van-den.pdf', savedAs: 'DHP_DA_06.1_Cong-van-den_195-cv-tnmt_2026-11-02.pdf' });
    expect(l.items.find((i: { status: string }) => i.status === 'DUPLICATE').reasons[0]).toContain('06.1');
    // The inbox row says what was read and where it goes: filed papers where they went, waiting ones where the reader proposes.
    expect(l).toMatchObject({ received: 5, autoFiled: 1, inbox: expect.any(String) });
    expect(l.items.find((i: { status: string }) => i.status === 'FILED')).toMatchObject({ auto: true, folder: expect.stringContaining('06.1') });
    expect(l.items.find((i: { status: string }) => i.status === 'WAITING')).toMatchObject({ lotCode: 'G07', stepCode: '1.1', read: expect.arrayContaining(['Hình thức lựa chọn nhà thầu']) });
    expect((await http().get('/intake/08?only=auto').set('Cookie', pmo).expect(200)).body.items).toHaveLength(1);
    // What the reader filed reaches the register too: the letter in, kept out of the office's numbering and queue.
    expect(await ctx.prisma.letter.findFirst({ where: { projectCode: '08', number: '195/CV-TNMT' } })).toMatchObject({ direction: 'IN', counterpart: 'Phòng Tài nguyên', status: 'CLOSED', seq: null });

    // A decision always waits for its data owner, however sure the reader is.
    const plan = l.items.find((i: { status: string }) => i.status === 'WAITING');
    expect(plan.reasons).toEqual(['Cần kiểm tra: Hình thức lựa chọn nhà thầu.']);
    // It already sits in the folder the reader chose, and stays pointed there when a contract adds folders above it.
    const planItem = await ctx.prisma.intakeItem.findUniqueOrThrow({ where: { id: plan.id } });
    const planFolder = (await ctx.prisma.storedFile.findFirstOrThrow({ where: { documentId: planItem.documentId, latest: true } })).ownerId;
    expect(planFolder).not.toBe(inbox.id);
    expect(plan.folder).toContain('G07 - Hạ tầng kỹ thuật / 01 Pháp lý nội bộ');
    await ctx.prisma.contract.create({ data: { projectCode: '08', number: '00/2026/HĐTV', name: 'Tư vấn A', contractor: 'Tư vấn A', value: '1', status: 'ACTIVE', kind: 'CONSULTING' } });
    expect((await list()).items.find((i: { id: string }) => i.id === plan.id).folder).toBe(plan.folder);
    const detail = (await http().get(`/intake/item/${plan.id}`).set('Cookie', qs).expect(200)).body;
    expect(detail.choice).toMatchObject({ docType: 'SELECTION_PLAN', lotCode: 'G07', stepCode: '1.1', number: '15/QĐ-ĐHP' });
    expect(detail.confidence).toEqual({ lotPrice: 0.97, method: 0.9 });
    const send = { ...detail.choice, fields: { ...detail.choice.fields, method: 'Chào hàng cạnh tranh' } };
    await http().post(`/intake/item/${plan.id}/confirm`).set('Cookie', design).send(send).expect(403);
    await http().post(`/intake/item/${plan.id}/confirm`).set('Cookie', qs).send(send).expect(200);
    await http().post(`/intake/item/${plan.id}/confirm`).set('Cookie', qs).send(send).expect(409);
    expect(await ctx.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: '08', code: 'G07' } } })).toMatchObject({ planDecisionRef: '15/QĐ-ĐHP' });
    // Legal papers go to the document register as drafts, no longer to the old legal list.
    expect(await ctx.prisma.projectDocument.findFirst({ where: { projectCode: '08', number: '15/QĐ-ĐHP' } })).toMatchObject({ docType: 'LVB-QD', approval: 'DRAFT', source: 'Hộp nạp tài liệu', code: 'VB-08-00001' });
    expect(await ctx.prisma.legalDocument.count({ where: { projectCode: '08', number: '15/QĐ-ĐHP' } })).toBe(0);
    await http().post(`/intake/item/${plan.id}/unfile`).set('Cookie', qs).expect(200);
    expect(await ctx.prisma.projectDocument.count({ where: { projectCode: '08', number: '15/QĐ-ĐHP' } })).toBe(0);
    await http().post(`/intake/item/${plan.id}/confirm`).set('Cookie', qs).send(send).expect(200);
    const filed = await ctx.prisma.intakeItem.findUniqueOrThrow({ where: { id: plan.id } });
    expect(filed.corrections).toEqual({ 'fields.method': { read: 'Đấu thầu rộng rãi', kept: 'Chào hàng cạnh tranh' } });

    // Unsigned, the contract is only a draft; once a person files it, the book gets the contract.
    const draft = l.items.find((i: { status: string }) => i.status === 'DRAFT');
    const contract = (await http().get(`/intake/item/${draft.id}`).set('Cookie', qs).expect(200)).body.choice;
    await http().post(`/intake/item/${draft.id}/confirm`).set('Cookie', qs).send(contract).expect(200);
    expect(await ctx.prisma.contract.findFirst({ where: { projectCode: '08', number: '12/2026/HĐXD' } })).toMatchObject({ kind: 'CONSTRUCTION', lotCode: 'G07', status: 'ACTIVE', contractor: 'Công ty Hạ tầng A' });

    // A paper the reader did not recognise goes to the trash, and a person can still file it.
    const unknown = l.items.find((i: { status: string }) => i.status === 'UNCLASSIFIED');
    const trash = await ctx.prisma.dossierFolder.findFirstOrThrow({ where: { projectCode: '08', parentId: null, code: '99' } });
    const unknownItem = await ctx.prisma.intakeItem.findUniqueOrThrow({ where: { id: unknown.id } });
    expect(await ctx.prisma.storedFile.findFirst({ where: { documentId: unknownItem.documentId, latest: true } })).toMatchObject({ ownerId: trash.id });
    const leaves = (await http().get(`/intake/item/${unknown.id}`).set('Cookie', pmo).expect(200)).body.options.folders;
    await http().post(`/intake/item/${unknown.id}/confirm`).set('Cookie', pmo).send({ docType: 'MINUTES', folderId: leaves.find((f: { path: string }) => f.path.startsWith('06 Văn bản đi đến, báo cáo / 06.3')).id, title: 'Biên bản họp', number: '', issuer: '', fields: {} }).expect(200);
    expect((await list()).accuracy).toEqual(expect.arrayContaining([expect.objectContaining({ docType: 'LETTER', filed: 1, auto: 1, corrected: 0 })]));

    const life = (await http().get('/projects/08/lots/G07/life').set('Cookie', pmo).expect(200)).body;
    expect(life).toMatchObject({ done: 2, total: 15, current: 1 });
    expect(life.stages[0].steps.find((s: { code: string }) => s.code === '1.1')).toMatchObject({ state: 'done', closedOn: '2026-11-10', papers: [expect.objectContaining({ number: '15/QĐ-ĐHP' })] });
    expect(life.stages[0].steps.find((s: { code: string }) => s.code === '1.2').state).toBe('waiting');
    expect(life.stages[1].steps[0]).toMatchObject({ code: '2.1', state: 'done' });
    expect(life.stages[5].steps[0].state).toBe('later');

    // A drawing read from the records is listed as a draft sheet; unfiling takes it off again.
    await drop('ban-ve.pdf');
    await drain();
    expect(await ctx.prisma.drawing.findFirst({ where: { projectCode: '08', code: 'KT-101' } })).toMatchObject({ revision: 'B', discipline: 'Kiến trúc', status: 'DRAFT', origin: 'FILE' });
    const sheet = (await list()).items.find((i: { name: string }) => i.name === 'ban-ve.pdf');
    await http().post(`/intake/item/${sheet.id}/unfile`).set('Cookie', pmo).expect(200);
    expect(await ctx.prisma.drawing.count({ where: { projectCode: '08', code: 'KT-101' } })).toBe(0);

    // A vendor error is tried again, then left for a person.
    await drop('loi.pdf');
    await drain();
    l = await list();
    expect(l.items.find((i: { name: string }) => i.name === 'loi.pdf')).toMatchObject({ status: 'FAILED', error: 'Dịch vụ đọc tài liệu trả lỗi 500.' });

    // An archive is unpacked in the inbox, one paper per file, its folders kept as the hint; archives inside are left out.
    const zip = zipSync({ 'Hồ sơ PLDA/1. Quy hoạch/QĐ 158.pdf': strToU8('qd 158'), 'Hồ sơ PLDA/ban-ve.rar': strToU8('x') });
    const up = (await http().post('/intake/08/archive').set('Cookie', pmo).attach('file', Buffer.from(zip), 'ho-so.zip').expect(201)).body;
    expect(up).toEqual({ added: 1, skipped: ['Hồ sơ PLDA/ban-ve.rar'] });
    expect(await ctx.prisma.intakeItem.findFirst({ where: { hint: 'Hồ sơ PLDA/1. Quy hoạch' } })).toMatchObject({ status: 'QUEUED' });
    await http().post('/intake/08/archive').set('Cookie', pmo).attach('file', Buffer.from('x'), 'ho-so.rar').expect(400);
  });

  it('refuses a second copy in its project even when another project holds the same bytes, and never files one twice', async () => {
    for (const code of ['08', '09']) await ctx.prisma.project.create({ data: { code, name: `Dự án ${code}`, search: code } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const intake = ctx.app.get(IntakeService);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    vi.spyOn(reader, 'read').mockImplementation(async (input) => ({
      reading: sure({ docType: 'LETTER', title: 'Giấy mời họp', number: '195/CV-TNMT', issuedOn: '2026-11-02', folderIndex: input.folders.findIndex((f) => f.split(' — ')[0]!.endsWith('06.1 Văn bản đến')), fields: [{ key: 'sender', value: 'Sở TNMT', confidence: 0.99, page: 1 }] }),
      models: ['light'], usage: { inputTokens: 1, outputTokens: 1 },
    }));
    const drop = async (project: string, name: string) => {
      const inbox = (await http().get(`/dossier/${project}`).set('Cookie', pmo).expect(200)).body.folders.find((f: { code: string; parentId: string | null }) => f.code === '00' && !f.parentId);
      await http().post('/files').set('Cookie', pmo).field('ownerType', 'dossier').field('ownerId', inbox.id).attach('file', Buffer.from('cung mot ban'), name).expect(201);
      while (await intake.processNext());
    };
    const list = async (p: string) => (await http().get(`/intake/${p}`).set('Cookie', pmo).expect(200)).body.items as { id: string; name: string; status: string }[];

    // The same bytes filed in project 09 first: once the only twin looked at, it hid the copy already in 08.
    await drop('09', 'cv-09.pdf');
    await drop('08', 'cv-lan-1.pdf');
    await drop('08', 'cv-lan-2.pdf');
    expect(Object.fromEntries((await list('08')).map((i) => [i.name, i.status]))).toEqual({ 'cv-lan-1.pdf': 'FILED', 'cv-lan-2.pdf': 'DUPLICATE' });

    // A copy left waiting from before is still refused when someone confirms it.
    const copy = (await list('08')).find((i) => i.status === 'DUPLICATE')!;
    await ctx.prisma.intakeItem.update({ where: { id: copy.id }, data: { status: 'WAITING' } });
    const first = (await list('08')).find((i) => i.status === 'FILED')!;
    const choice = (await http().get(`/intake/item/${first.id}`).set('Cookie', pmo).expect(200)).body.choice;
    const res = await http().post(`/intake/item/${copy.id}/confirm`).set('Cookie', pmo).send(choice).expect(409);
    expect(res.body.message).toContain('đã được lưu thành');
  });

  it('files together the waiting papers that raised no doubt, and leaves the doubtful ones for a person', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Dự án 08', search: '08' } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const intake = ctx.app.get(IntakeService);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    vi.spyOn(reader, 'read').mockImplementation(async (input) => {
      const n = input.fileName.includes('sao-ke-2') ? 2 : input.fileName.includes('mo-ho') ? 3 : 1;
      return {
        reading: sure({ docType: 'ACCOUNTING', title: `Sao kê ${n}`, number: `SK-${n}`, issuedOn: '2026-11-02', typeConfidence: n === 3 ? 0.6 : 0.99, folderIndex: input.folders.findIndex((f) => f.startsWith('07 ')), fields: [] }),
        models: ['light'], usage: { inputTokens: 1, outputTokens: 1 },
      };
    });
    const inbox = (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body.folders.find((f: { code: string; parentId: string | null }) => f.code === '00' && !f.parentId);
    for (const name of ['sao-ke-1.pdf', 'sao-ke-2.pdf', 'mo-ho.pdf']) await http().post('/files').set('Cookie', pmo).field('ownerType', 'dossier').field('ownerId', inbox.id).attach('file', Buffer.from(name), name).expect(201);
    while (await intake.processNext());
    const waiting = (await http().get('/intake/08?status=WAITING').set('Cookie', pmo).expect(200)).body.items as { id: string; name: string; reasons: string[] }[];
    expect(waiting).toHaveLength(3);
    const r = (await http().post('/intake/confirm-many').set('Cookie', pmo).send({ ids: waiting.map((i) => i.id) }).expect(200)).body;
    expect(r.done).toBe(2);
    expect(r.skipped).toEqual([expect.objectContaining({ id: waiting.find((i) => i.name === 'mo-ho.pdf')!.id })]);
    const after = (await http().get('/intake/08').set('Cookie', pmo).expect(200)).body.items as { name: string; status: string }[];
    expect(Object.fromEntries(after.map((i) => [i.name, i.status]))).toEqual({ 'sao-ke-1.pdf': 'FILED', 'sao-ke-2.pdf': 'FILED', 'mo-ho.pdf': 'WAITING' });
  });

  it('warns on a rescan of a filed payment and refuses to count its money twice', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Dự án 08', search: '08' } });
    await ctx.prisma.contract.create({ data: { projectCode: '08', number: 'HĐ-01', name: 'Thi công', kind: 'CONSULTING', contractor: 'Nhà thầu A', value: '1000000000', status: 'ACTIVE' } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01', 'HOME-PMO-04']);
    const intake = ctx.app.get(IntakeService);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    vi.spyOn(reader, 'read').mockImplementation(async (input) => ({
      reading: sure({ docType: 'PAYMENT', title: 'Thanh toán đợt 1', number: 'ĐNTT-01', issuedOn: '2026-11-02', folderIndex: input.folders.findIndex((f) => f.split(' — ')[0]!.endsWith('07.1 Thanh toán')),
        fields: [['contractNumber', 'HĐ-01'], ['period', '1'], ['amount', '200000000'], ['paidOn', '2026-11-05']].map(([key, value]) => ({ key: key as never, value: value!, confidence: 0.99, page: 1 })) }),
      models: ['light'], usage: { inputTokens: 1, outputTokens: 1 },
    }));
    const inbox = (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body.folders.find((f: { code: string; parentId: string | null }) => f.code === '00' && !f.parentId);
    const file = async (name: string, body: string) => {
      await http().post('/files').set('Cookie', pmo).field('ownerType', 'dossier').field('ownerId', inbox.id).attach('file', Buffer.from(body), name).expect(201);
      while (await intake.processNext());
      const item = (await http().get('/intake/08').set('Cookie', pmo).expect(200)).body.items.find((i: { name: string }) => i.name === name);
      const detail = (await http().get(`/intake/item/${item.id}`).set('Cookie', pmo).expect(200)).body;
      return { item, choice: { ...detail.choice, folderId: detail.choice.folderId || detail.options.folders[0].id } };
    };
    const first = await file('tt-dot-1.pdf', 'ban scan 1');
    await http().post(`/intake/item/${first.item.id}/confirm`).set('Cookie', pmo).send(first.choice).expect(200);
    const paid = async () => (await ctx.prisma.contract.findFirstOrThrow({ where: { number: 'HĐ-01' } })).paid.toFixed(0);
    expect(await paid()).toBe('200000000');

    // Other bytes, same paper: the hash check misses it, its number does not.
    const again = await file('tt-dot-1-scan-lai.pdf', 'ban scan 2');
    expect(again.item.status).toBe('WAITING');
    expect(again.item.reasons.join(' ')).toContain('Đã nạp hồ sơ thanh toán');
    const res = await http().post(`/intake/item/${again.item.id}/confirm`).set('Cookie', pmo).send(again.choice).expect(409);
    expect(res.body.message).toContain('ghi số tiền hai lần');
    expect(await paid()).toBe('200000000');

    // The rescan was a mistake: it leaves the inbox and its bytes are hidden, nothing else moves.
    await http().delete(`/intake/item/${again.item.id}`).set('Cookie', pmo).expect(200);
    expect(await ctx.prisma.intakeItem.findUnique({ where: { id: again.item.id } })).toBeNull();
    await http().delete(`/intake/item/${first.item.id}`).set('Cookie', pmo).expect(409);

    // «Huỷ nạp» takes back exactly what the paper added and returns it to the inbox, named as dropped.
    await http().post(`/intake/item/${first.item.id}/unfile`).set('Cookie', pmo).expect(200);
    expect(await paid()).toBe('0');
    const back = await ctx.prisma.intakeItem.findUniqueOrThrow({ where: { id: first.item.id } });
    expect(back.status).toBe('WAITING');
    expect((await ctx.prisma.storedFile.findFirstOrThrow({ where: { documentId: back.documentId, latest: true } })).name).toBe('tt-dot-1.pdf');
    await http().post(`/intake/item/${first.item.id}/unfile`).set('Cookie', pmo).expect(409);
    // Corrected, it files again once, and counts once.
    await http().post(`/intake/item/${first.item.id}/confirm`).set('Cookie', pmo).send(first.choice).expect(200);
    expect(await paid()).toBe('200000000');
  });

  it('places papers dropped for the whole Khối in their project by folder, name or content, else asks a person', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Dự án Khu nhà ở xã hội Thụy Hòa', displayName: 'Đại Hưng Phát', search: '08' } });
    await ctx.prisma.project.create({ data: { code: '09', name: 'Khu nhà ở công nhân Yên Trung', displayName: 'Yên Trung', search: '09' } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const intake = ctx.app.get(IntakeService);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    vi.spyOn(reader, 'read').mockResolvedValue({ reading: sure({ docType: 'UNKNOWN', typeConfidence: 0.2 }), models: ['light'], usage: { inputTokens: 1, outputTokens: 1 } });
    const project = vi.spyOn(reader, 'project').mockImplementation(async (input) => ({ code: input.fileName === 'scan-002.pdf' ? '09' : '08', confidence: input.fileName === 'scan-002.pdf' ? 0.98 : 0.5, models: ['light'], usage: { inputTokens: 1, outputTokens: 1 } }));
    const drop = (name: string, hint = '') => http().post('/files').set('Cookie', pmo).field('ownerType', 'intake').field('ownerId', 'khoi').field('hint', hint).attach('file', Buffer.from(name), name).expect(201);
    const owner = async (name: string) => (await ctx.prisma.intakeItem.findFirst({ where: { documentId: (await ctx.prisma.storedFile.findFirstOrThrow({ where: { name } })).documentId } }))!;

    // The folder says DHP: placed at once, without the reader.
    await drop('qd-phe-duyet.pdf', 'Hồ sơ_PLDA_DHP_121126/1. Pháp lý');
    expect((await owner('qd-phe-duyet.pdf')).projectCode).toBe('08');
    expect((await ctx.prisma.storedFile.findFirstOrThrow({ where: { name: 'qd-phe-duyet.pdf' } })).ownerType).toBe('dossier');
    // Nothing in the name: the reader looks; sure, it places it; unsure, a person picks.
    await drop('scan-002.pdf');
    await drop('scan-001.pdf');
    while (await intake.processNext());
    expect(project).toHaveBeenCalledTimes(2);
    expect((await owner('scan-002.pdf')).projectCode).toBe('09');
    const lost = await owner('scan-001.pdf');
    expect(lost).toMatchObject({ projectCode: null, status: 'UNCLASSIFIED' });

    const khoi = (await http().get('/intake/khoi').set('Cookie', pmo).expect(200)).body;
    expect(khoi.items.map((i: { projectCode: string | null }) => i.projectCode).sort()).toEqual(['08', '09', null]);
    const view = (await http().get(`/intake/item/${lost.id}`).set('Cookie', pmo).expect(200)).body;
    expect(view).toMatchObject({ projectCode: null, canConfirm: false, canAssign: true });
    await http().post(`/intake/item/${lost.id}/project`).set('Cookie', pmo).send({ projectCode: '09' }).expect(200);
    expect(await owner('scan-001.pdf')).toMatchObject({ projectCode: '09', status: 'QUEUED' });
    expect((await http().get('/intake/09').set('Cookie', pmo).expect(200)).body.items).toHaveLength(2);

    // A zip for the Khối sorts each entry by its own folder.
    const zip = zipSync({ 'Yên Trung/hd.pdf': strToU8('hd'), 'Đại Hưng Phát/bb.pdf': strToU8('bb') });
    await http().post('/intake/khoi/archive').set('Cookie', pmo).attach('file', Buffer.from(zip), 'ho-so.zip').expect(201);
    expect((await owner('hd.pdf')).projectCode).toBe('09');
    expect((await owner('bb.pdf')).projectCode).toBe('08');
  });
  it('stops reading once the month\'s AI budget is spent and tells the AI admin, until the cap is raised', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', shortName: 'DHP', search: '08' } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const { cookie: it_, user: admin } = await signInAs('it', ['HOME-ADM-04']);
    await http().put('/ai-settings/cap').set('Cookie', pmo).send({ monthlyTokens: 1000 }).expect(403);
    expect((await http().put('/ai-settings/cap').set('Cookie', it_).send({ monthlyTokens: 1000 }).expect(200)).body).toMatchObject({ monthlyTokens: 1000, usedTokens: 0 });
    await ctx.prisma.aiCall.create({ data: { code: 'LT-1', task: 'READ', model: 'light', status: 'OK', inputTokens: 900, outputTokens: 200 } });
    const intake = ctx.app.get(IntakeService);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const read = vi.spyOn(reader, 'read').mockResolvedValue({ reading: sure({ docType: 'MINUTES', folderIndex: 0 }), models: ['light'], usage: { inputTokens: 1, outputTokens: 1 } });
    const inbox = (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body.folders.find((f: { code: string; parentId: string | null }) => f.code === '00' && !f.parentId);
    await http().post('/files').set('Cookie', pmo).field('ownerType', 'dossier').field('ownerId', inbox.id).attach('file', Buffer.from('bb'), 'bien-ban.pdf').expect(201);

    expect(await intake.processNext()).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(await ctx.prisma.intakeItem.findFirst({ where: { projectCode: '08' } })).toMatchObject({ status: 'QUEUED' });
    expect(await ctx.prisma.notification.count({ where: { userId: admin.id, link: '/cau-hinh-ai' } })).toBe(1);

    await http().put('/ai-settings/cap').set('Cookie', it_).send({ monthlyTokens: 5000 }).expect(200);
    expect(await intake.processNext()).toBe(true);
    expect(read).toHaveBeenCalledOnce();
  });
  it('files an old dossier by the Khối\'s own index without calling the AI', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', shortName: 'DHP', search: '08' } });
    const { cookie: pmo, user } = await signInAs('pmo', ['HOME-PMO-01']);
    const folders = (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body.folders as { id: string; code: string | null; parentId: string | null }[];
    const read = vi.spyOn(ctx.app.get(DocumentReader), 'read');
    const intake = ctx.app.get(IntakeService);
    const legal = folders.find((f) => f.code === '01.1.04')!;
    const files = (async function* () { yield { path: 'PLDA/2. Quy hoạch/QĐ 158.pdf', data: Buffer.from('a') }; yield { path: 'PLDA/khac.pdf', data: Buffer.from('b') }; })();
    expect(await intake.addToInbox('08', files, user.id, { folderOf: (p) => (p.endsWith('QĐ 158.pdf') ? legal.id : undefined), read: false })).toMatchObject({ added: 2 });
    expect(await ctx.prisma.storedFile.count({ where: { ownerId: legal.id } })).toBe(1);
    expect(await ctx.prisma.storedFile.count({ where: { ownerId: folders.find((f) => f.code === '00' && !f.parentId)!.id } })).toBe(1);
    expect(await ctx.prisma.intakeItem.count()).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });
});
