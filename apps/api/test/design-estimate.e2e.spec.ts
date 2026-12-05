import { BimWorker } from '../src/bim/worker';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const approveAll = async (requestId: string, cookies: string[]) => { for (const c of cookies) await http().post(`/approvals/${requestId}/approve`).set('Cookie', c).send({}).expect(200); };

async function project() {
  await ctx.prisma.project.create({ data: { code: '07', name: 'Cát Tường Smart', shortName: 'CTS', search: 'cat tuong smart' } });
}

describe('design dossiers, the drawing catalogue and the change workflow (SCR-T2)', () => {
  it('keeps Revs, checks removal, pastes a catalogue and lifts a halt once every drawing is adjusted', async () => {
    await project();
    const { cookie: design } = await signInAs('tk', ['HOME-PMO-03']);
    const { cookie: head } = await signInAs('gdda', ['HOME-PMO-01']);
    const { cookie: sale } = await signInAs('kd', ['HOME-SAL-02']);

    await http().post('/projects/07/design-dossiers').set('Cookie', sale).send({ name: 'x' }).expect(403);
    const d = (await http().post('/projects/07/design-dossiers').set('Cookie', design).send({ name: 'Kiến trúc nhà A', discipline: 'KIEN_TRUC', step: 'TK_TRIEN_KHAI' }).expect(201)).body;
    expect(d.code).toBe('TKH-CTS-0001');
    const rev = (await http().post(`/design-dossiers/${d.id}/revs`).set('Cookie', design).send({ label: 'Rev 0' }).expect(201)).body;
    await http().post(`/design-dossiers/${d.id}/revs`).set('Cookie', design).send({ label: 'Rev 0' }).expect(409);
    expect((await http().get(`/design-dossiers/${d.id}`).set('Cookie', sale).expect(200)).body).toMatchObject({ nextLabel: 'Rev 1', revs: [{ label: 'Rev 0', status: 'DRAFTING' }] });

    const paste = 'Số hiệu\tTên\tBộ môn\tRev\tNgày\nKT-101\tMặt bằng tầng 1\tKiến trúc\t0\t02/10/2026\nKT-102\tMặt đứng\tMộc\t0\t3-10-2026\n';
    const preview = (await http().post('/drawings/paste').set('Cookie', design).send({ project: '07', text: paste, dossierId: d.id }).expect(201)).body;
    expect(preview.errors).toBe(1);
    expect(preview.rows[1].errors).toEqual(['Bộ môn «Mộc» không có trong danh mục', 'Ngày phải dạng dd/mm/yyyy']);
    await http().post('/drawings/paste').set('Cookie', design).send({ project: '07', text: paste, apply: true }).expect(400);
    const ok = (await http().post('/drawings/paste').set('Cookie', design).send({ project: '07', text: paste.replace('Mộc\t0\t3-10-2026', 'Kiến trúc\t0\t03/10/2026'), dossierId: d.id, apply: true }).expect(201)).body;
    expect(ok.written).toBe(2);

    expect((await http().get(`/design-dossiers/${d.id}/removal-check`).set('Cookie', sale).expect(200)).body.blocking).toEqual(['2 bản vẽ']);
    await http().delete(`/design-dossiers/${d.id}`).set('Cookie', design).expect(400);
    await http().delete(`/design-revs/${rev.id}`).set('Cookie', design).expect(200);

    const cat = (await http().get('/projects/07/drawing-catalogue').set('Cookie', sale).expect(200)).body as { code: string; id: string }[];
    const [k1, k2] = cat;
    const change = (await http().post('/design-changes').set('Cookie', design).send({ projectCode: '07', title: 'Đổi cầu thang', drawingIds: [k1!.id, k2!.id] }).expect(201)).body;
    await http().patch(`/design-changes/${change.id}/record`).set('Cookie', design).send({ location: 'Trục 3-4', legalAnswers: [{ yes: false }, { yes: true }, { yes: false }, { yes: false }] }).expect(200);
    await http().post(`/design-changes/${change.id}/classify`).set('Cookie', design).send({ kind: 'MAJOR' }).expect(403);
    await http().post(`/design-changes/${change.id}/classify`).set('Cookie', head).send({ kind: 'MINOR' }).expect(400);
    await http().post(`/design-changes/${change.id}/classify`).set('Cookie', head).send({ kind: 'MAJOR' }).expect(201);
    await http().post(`/design-changes/${change.id}/halt`).set('Cookie', head).expect(201);
    await http().post(`/drawings/${k1!.id}/revisions`).set('Cookie', design).send({ revision: '1', kind: 'ADJUST' }).expect(400);
    await http().post(`/drawings/${k1!.id}/revisions`).set('Cookie', design).send({ revision: '1', kind: 'ADJUST', changeId: change.id }).expect(409);

    await ctx.prisma.designChange.update({ where: { id: change.id }, data: { status: 'APPROVED' } });
    await http().post(`/drawings/${k1!.id}/revisions`).set('Cookie', design).send({ revision: '1', kind: 'ADJUST', changeId: change.id }).expect(201);
    let board = (await http().get('/projects/07/design-change-board').set('Cookie', sale).expect(200)).body;
    expect(board[change.id]).toMatchObject({ needed: 2, adjusted: 1, stage: 'HALTED' });
    await http().post(`/design-changes/${change.id}/close`).set('Cookie', design).expect(409);
    await http().post(`/drawings/${k2!.id}/revisions`).set('Cookie', design).send({ revision: '1', kind: 'ADJUST', changeId: change.id }).expect(201);
    expect(await ctx.prisma.designChange.findUniqueOrThrow({ where: { id: change.id } })).toMatchObject({ halted: false, haltLift: 'AUTO' });
    board = (await http().get('/projects/07/design-change-board').set('Cookie', sale).expect(200)).body;
    expect(board[change.id]).toMatchObject({ adjusted: 2, stage: 'OPEN' });
    await http().post(`/design-changes/${change.id}/close`).set('Cookie', design).expect(201);
    const after = (await http().get('/projects/07/drawing-catalogue').set('Cookie', sale).expect(200)).body;
    expect(after[0]).toMatchObject({ revision: '1', revisionKind: 'ADJUST', changes: { total: 1, shown: 1 } });
  });

  it('lets only the project director approve a brief someone else wrote', async () => {
    await project();
    const { cookie: design } = await signInAs('tk', ['HOME-PMO-03']);
    const { cookie: head } = await signInAs('gdda', ['HOME-PMO-01']);
    const b = (await http().post('/projects/07/design-briefs').set('Cookie', design).send({ step: 'TK_TRIEN_KHAI', name: 'Nhiệm vụ thiết kế nhà A' }).expect(201)).body;
    await http().post(`/design-briefs/${b.id}/approve`).set('Cookie', head).send({}).expect(409);
    await http().post(`/design-briefs/${b.id}/submit`).set('Cookie', design).send({}).expect(201);
    await http().post(`/design-briefs/${b.id}/approve`).set('Cookie', design).send({}).expect(403);
    await http().post(`/design-briefs/${b.id}/return`).set('Cookie', head).send({}).expect(400);
    await http().post(`/design-briefs/${b.id}/approve`).set('Cookie', head).send({}).expect(201);
    await http().post(`/design-briefs/${b.id}/sent`).set('Cookie', design).send({ sentOn: '2026-11-20', sentTo: 'Tư vấn thiết kế' }).expect(201);
    expect((await http().get('/projects/07/design-overview').set('Cookie', design).expect(200)).body.briefs).toMatchObject({ APPROVED: 1, SENT: 1 });
  });
});

describe('estimates: price books, rule sets and a detailed estimate (SCR-T3)', () => {
  it('imports a price book on dry run, approves it by someone else and prices an estimate', async () => {
    await project();
    await ctx.prisma.priceBook.deleteMany({ where: { code: { startsWith: 'E2E-' } } });
    const { cookie: plan } = await signInAs('kh', ['HOME-PMO-04']);
    const { cookie: legal } = await signInAs('pc', ['HOME-ADM-02']);
    const { cookie: qlcl } = await signInAs('qlcl', ['HOME-PMO-03']);
    const { cookie: head } = await signInAs('gdda', ['HOME-PMO-01']);
    const { cookie: sale } = await signInAs('kd', ['HOME-SAL-02']);

    await http().post('/price-books').set('Cookie', sale).send({ kind: 'NC', name: 'x' }).expect(403);
    const book = (await http().post('/price-books').set('Cookie', plan).send({ kind: 'NC', name: 'Đơn giá nhân công Bắc Ninh', region: 'III', period: '2026-09', validFrom: '2026-10-01' }).expect(201)).body;
    const csv = 'stt_pdf,ten_goc,nhom,bac,vung,don_vi,don_gia,trang_pdf\n1,"Nhân công 3,5/7 nhóm II",II,3.5/7,III,công,250000,3\n';
    const dry = (await http().post(`/price-books/${book.id}/import`).set('Cookie', plan).send({ format: 'NC', csv, region: 'III' }).expect(201)).body;
    expect(dry.rows).toHaveLength(1);
    expect(await ctx.prisma.resourcePrice.count({ where: { bookId: book.id } })).toBe(0);
    await http().post(`/price-books/${book.id}/import`).set('Cookie', plan).send({ format: 'NC', csv, region: 'III', apply: true }).expect(201);
    expect(await ctx.prisma.resourcePrice.findFirstOrThrow({ where: { bookId: book.id } })).toMatchObject({ code: 'N2.35' });
    // T3_BO_GIA: Pháp chế checks, the project director approves, both in «Chờ tôi duyệt».
    const sentBook = (await http().post(`/price-books/${book.id}/submit`).set('Cookie', plan).expect(201)).body;
    await http().post(`/price-books/${book.id}/approve`).set('Cookie', head).send({}).expect(409);
    await approveAll(sentBook.requestId, [legal, head]);
    expect((await http().get('/price-books?kind=NC').set('Cookie', plan).expect(200)).body.items.find((b: { id: string }) => b.id === book.id)).toMatchObject({ status: 'EFFECTIVE' });

    const rates = await ctx.prisma.priceBook.create({ data: { code: 'E2E-HS', kind: 'HS', name: 'Hệ số', status: 'EFFECTIVE', rates: { create: [
      { rateType: 'CHI_PHI_CHUNG', value: 5.8 }, { rateType: 'NHA_TAM', value: 0.9 }, { rateType: 'KL_KHONG_XD', value: 2.5 }, { rateType: 'TNCTTT', base: 'T_GT', value: 5.5 }, { rateType: 'GTGT', base: 'G', value: 10 },
    ] } } });
    const dossier = await ctx.prisma.designDossier.create({ data: { projectCode: '07', code: 'E2E-TK-1', name: 'Kiến trúc nhà A', revs: { create: [{ seq: 0, label: 'Rev 0' }, { seq: 1, label: 'Rev 1' }] } } });
    const e = (await http().post('/projects/07/estimates').set('Cookie', plan).send({ name: 'Dự toán nhà A', dossierId: dossier.id, books: { rate: rates.id, nc: book.id }, lines: [
      { section: 'Kết cấu', code: 'AF.11111', name: 'Bê tông lót móng', unit: 'm3', quantity: 10, manualVl: 900000, manualNc: 250000, manualM: 50000 },
      { section: 'Kết cấu', code: 'AF.99999', name: 'Không có định mức', unit: 'm3', quantity: 1 },
    ] }).expect(201)).body;
    await http().post(`/estimates/${e.id}/submit`).set('Cookie', plan).expect(409);
    const detail = (await http().get(`/estimates/${e.id}`).set('Cookie', plan).expect(200)).body;
    expect(detail.calcStatus).toBe('BLOCKED');
    await http().delete(`/estimates/${e.id}/lines/${detail.lines[1].id}`).set('Cookie', plan).expect(200);
    expect((await http().post(`/estimates/${e.id}/calculate`).set('Cookie', plan).expect(201)).body.status).toBe('OK');
    await http().get(`/estimates/${e.id}/export`).set('Cookie', plan).expect(200).expect('Content-Type', /spreadsheetml/);
    const sentEstimate = (await http().post(`/estimates/${e.id}/submit`).set('Cookie', plan).expect(201)).body;
    await http().post(`/estimates/${e.id}/approve`).set('Cookie', plan).send({}).expect(403);
    expect((await http().get(`/estimates/${e.id}`).set('Cookie', head).expect(200)).body).toMatchObject({ status: 'PENDING', canDecide: false });
    await approveAll(sentEstimate.requestId, [qlcl, head]);
    expect((await http().get('/projects/07/estimates').set('Cookie', sale).expect(200)).body.items[0]).toMatchObject({ status: 'APPROVED', dossier: { name: 'Kiến trúc nhà A', rev: 'Rev 1' } });
    await ctx.prisma.priceBook.deleteMany({ where: { id: { in: [book.id, rates.id] } } });
  });

  it('refuses an estimate from a summary-only read and leaves no empty estimate behind', async () => {
    await project();
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const tag = Date.now().toString(36);
    const model = await ctx.prisma.bimModel.create({ data: { projectCode: '07', code: `MH-${tag}`, name: 'Kết cấu nhà K' } });
    const read = await ctx.prisma.bimRead.create({ data: { modelId: model.id, seq: 1, code: `MH-${tag}-D01`, status: 'DONE' } });
    const set = await ctx.prisma.mappingRuleSet.create({ data: { code: `QT-${tag}`, name: 'Bộ quy tắc thử' } });
    const res = await http().post('/projects/07/estimates/from-model').set('Cookie', qs).send({ name: 'Dự toán kết cấu nhà K', readId: read.id, ruleSetId: set.id }).expect(409);
    expect(res.body.message).toContain('«Đọc lại»');
    expect(await ctx.prisma.estimate.count({ where: { readId: read.id } })).toBe(0);
  });

  it('fails only BIM jobs that outlived the time limit, not those another pod is still running during a deploy', async () => {
    await project();
    const model = await ctx.prisma.bimModel.create({ data: { projectCode: '07', code: 'MH-RST', name: 'Mô hình thử' } });
    const now = new Date();
    const live = await ctx.prisma.bimRead.create({ data: { modelId: model.id, seq: 1, code: 'MH-RST-D01', status: 'RUNNING', startedAt: new Date(now.getTime() - 60_000) } });
    const dead = await ctx.prisma.bimRead.create({ data: { modelId: model.id, seq: 2, code: 'MH-RST-D02', status: 'RUNNING', startedAt: new Date(now.getTime() - 24 * 3600_000) } });
    await ctx.app.get(BimWorker).failOrphans(now);
    expect((await ctx.prisma.bimRead.findUniqueOrThrow({ where: { id: live.id } })).status).toBe('RUNNING');
    expect(await ctx.prisma.bimRead.findUniqueOrThrow({ where: { id: dead.id } })).toMatchObject({ status: 'FAILED', errorCode: 'RESTARTED' });
  });

  it('approves a rule set someone else drafted and locks it', async () => {
    await ctx.prisma.mappingRuleSet.deleteMany({ where: { name: 'E2E quy tắc' } });
    const { cookie: plan } = await signInAs('kh', ['HOME-PMO-04']);
    const { cookie: head } = await signInAs('gdda', ['HOME-PMO-01']);
    const { cookie: qlcl } = await signInAs('qlcl', ['HOME-PMO-03']);
    const s = (await http().post('/rule-sets').set('Cookie', plan).send({ name: 'E2E quy tắc' }).expect(201)).body;
    const rule = { code: 'R1', name: 'Bê tông cột', kind: 'DO', conditions: [{ field: 'cls', op: 'eq', value: 'IfcColumn' }], measure: 'volume_m3', targets: [{ lineKey: 'BT', workName: 'Bê tông cột', share: 0.5 }] };
    await http().post(`/rule-sets/${s.id}/rules`).set('Cookie', plan).send(rule).expect(400);
    await http().post(`/rule-sets/${s.id}/rules`).set('Cookie', plan).send({ ...rule, targets: [{ lineKey: 'BT', workName: 'Bê tông cột', share: 1 }] }).expect(201);
    const sent = (await http().post(`/rule-sets/${s.id}/submit`).set('Cookie', plan).expect(201)).body;
    await http().post(`/rule-sets/${s.id}/approve`).set('Cookie', plan).send({}).expect(403);
    // Rejected in «Chờ tôi duyệt», the set is a draft again and goes back with a new request.
    await http().post(`/approvals/${sent.requestId}/reject`).set('Cookie', qlcl).send({ note: 'Thiếu hệ số hao hụt' }).expect(200);
    expect((await http().get(`/rule-sets/${s.id}`).set('Cookie', plan).expect(200)).body.status).toBe('DRAFT');
    const again = (await http().post(`/rule-sets/${s.id}/submit`).set('Cookie', plan).expect(201)).body;
    await approveAll(again.requestId, [qlcl, head]);
    await http().post(`/rule-sets/${s.id}/rules`).set('Cookie', plan).send({ ...rule, code: 'R2', targets: [] }).expect(409);
    await ctx.prisma.mappingRuleSet.deleteMany({ where: { id: s.id } });
  });
});
