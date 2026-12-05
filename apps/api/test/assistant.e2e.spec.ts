import { retrieve } from '../src/assistant/knowledge';
import { fold } from '@home/server-kit';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function setup() {
  const p = ctx.prisma;
  await p.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  await p.documentType.upsert({ where: { code: 'QD' }, create: { code: 'QD', name: 'Quyết định' }, update: {} });
  const base = { projectCode: '08', docType: 'QD', current: true, approval: 'APPROVED' as const };
  await p.projectDocument.create({ data: { ...base, code: 'VB-1', rootId: '00000000-0000-4000-8000-000000000001', number: '1586/QĐ-UBND', issuedOn: new Date('2026-07-29'), issuer: 'UBND tỉnh', summary: 'Phê duyệt phương án bồi thường đợt 1' } });
  await p.projectDocument.create({ data: { ...base, code: 'VB-2', rootId: '00000000-0000-4000-8000-000000000002', number: '10/2020', issuedOn: new Date('2020-04-01'), validTo: new Date('2026-01-01'), summary: 'Mẫu quyết toán phương án bồi thường cũ', docStatus: 'Hết hiệu lực' } });
  await p.projectDocument.create({ data: { ...base, code: 'VB-3', rootId: '00000000-0000-4000-8000-000000000003', number: 'NHAP', approval: 'DRAFT', summary: 'Phương án bồi thường nháp' } });
  for (const [code, value] of [['TS-AI-LUOT-NGAY', '3'], ['TS-AI-TRAN-CHI-PHI-THANG', '5000000']]) await p.parameter.upsert({ where: { code }, create: { code, name: code, module: 'AI', valueType: 'SO_NGUYEN', value }, update: { value } });
}

describe('Trợ lý AI and its admin screens (SCR-AI-01…04, SCR-CM-14)', () => {
  it('indexes approved sources, answers from passages at the reference date, warns on expired ones, keeps history and feedback', async () => {
    await setup();
    const { cookie: admin } = await signInAs('qtht', ['HOME-ADM-04']);
    const { cookie: staff } = await signInAs('plda', ['HOME-PMO-02']);
    await http().post('/ai-admin/index-runs').set('Cookie', staff).expect(403);
    const run = (await http().post('/ai-admin/index-runs').set('Cookie', admin).expect(201)).body;
    expect(run).toMatchObject({ code: 'NAP-0001', trigger: 'REQUEST' });
    const sources = (await http().get('/ai-admin/sources?kind=PROJECT_DOC').set('Cookie', admin).expect(200)).body;
    expect(sources.items.map((s: { status: string; reason: string }) => `${s.status}:${s.reason}`).sort()).toEqual(['EXPIRED:Văn bản hết hiệu lực', 'INELIGIBLE:Văn bản chưa duyệt vào sổ', 'LOADED:']);
    expect((await http().post('/ai-admin/index-runs').set('Cookie', admin).expect(201)).body).toMatchObject({ version: 2, added: 0 });

    const key = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const a = (await http().post('/ask').set('Cookie', staff).send({ projectCode: '08', question: 'Phương án bồi thường duyệt theo quyết định nào?', referenceOn: '2026-10-05' }).expect(201)).body;
      expect(a.status).toBe('FALLBACK');
      expect(a.passages[0].text).toContain('1586/QĐ-UBND');
      expect(a.expired.map((e: { title: string }) => e.title)).toEqual(['Quyết định 10/2020']);
      expect(JSON.stringify(a)).not.toContain('nháp');
      const before = (await http().post('/ask').set('Cookie', staff).send({ projectCode: '08', question: 'Phương án bồi thường duyệt theo quyết định nào?', referenceOn: '2026-01-05' }).expect(201)).body;
      expect(before.passages.map((x: { text: string }) => x.text).join()).not.toContain('1586');

      const pii = (await http().post('/ask').set('Cookie', staff).send({ question: 'Cho số CCCD 001099012345 của chủ hộ' }).expect(201)).body;
      expect(pii).toMatchObject({ status: 'REFUSED', refusal: 'PERSONAL_DATA' });
      expect((await http().post('/ask').set('Cookie', staff).send({ question: 'Mấy giờ rồi?' }).expect(201)).body).toMatchObject({ status: 'REFUSED', refusal: 'QUOTA' });
      expect((await http().get('/ask/quick').set('Cookie', staff).expect(200)).body).toMatchObject({ used: 3, quota: 3 });

      const mine = (await http().get('/ask/history?status=REFUSED').set('Cookie', staff).expect(200)).body;
      expect(mine.total).toBe(3);
      expect(JSON.stringify(mine.items)).not.toContain('001099012345');
      await http().post(`/ask/${a.id}/feedback`).set('Cookie', staff).send({ kind: 'WRONG_SOURCE', description: 'ngắn' }).expect(400);
      await http().post(`/ask/${a.id}/feedback`).set('Cookie', admin).send({ kind: 'WRONG_SOURCE', description: 'Nguồn không khớp câu hỏi' }).expect(404);
      await http().post(`/ask/${a.id}/feedback`).set('Cookie', staff).send({ kind: 'WRONG_SOURCE', description: 'Nguồn không khớp câu hỏi' }).expect(201);

      const usage = (await http().get('/ai-admin/usage').set('Cookie', admin).expect(200)).body;
      expect(usage.today).toMatchObject({ total: 4, refused: 3, fallback: 1 });
      expect(usage.keyConfigured).toBe(false);
      await http().get('/ai-admin/usage').set('Cookie', staff).expect(403);
      expect((await http().get('/ai-admin/calls?status=FALLBACK').set('Cookie', admin).expect(200)).body.total).toBe(1);
    } finally {
      if (key) process.env.OPENAI_API_KEY = key;
    }
  });

  it('prices calls by the model price valid that day', async () => {
    const { cookie: admin } = await signInAs('qtht', ['HOME-ADM-04']);
    const price = { role: 'light', provider: 'OpenAI', model: 'gpt-x', priceIn: 1, priceOut: 4, vndRate: 26000, validFrom: '2026-01-01' };
    const p = (await http().post('/ai-admin/prices').set('Cookie', admin).send(price).expect(201)).body;
    await http().post('/ai-admin/prices').set('Cookie', admin).send(price).expect(409);
    await http().patch(`/ai-admin/prices/${p.id}`).set('Cookie', admin).send({ ...price, validTo: '2025-12-31' }).expect(400);
    const { recordAiCall } = await import('../src/assistant/usage');
    const c = await recordAiCall(ctx.prisma as never, { task: 'READ', model: 'gpt-x', status: 'OK', inputTokens: 1_000_000, outputTokens: 500_000 });
    expect(Number(c.costVnd)).toBe(3 * 26000);
    await http().delete(`/ai-admin/prices/${p.id}`).set('Cookie', admin).expect(200);
  });

  it('runs the benchmark on a version, and a new version goes through AI_BENCHMARK before it is in force', async () => {
    await setup();
    const { cookie: admin } = await signInAs('qtht', ['HOME-ADM-04']);
    const { cookie: qlcl } = await signInAs('qlcl', ['HOME-PMO-03']);
    const { cookie: gdda } = await signInAs('gdda', ['HOME-PMO-01']);
    await http().post('/ai-admin/index-runs').set('Cookie', admin).expect(201);
    const set = await ctx.prisma.aiBenchmarkSet.create({ data: { code: 'BCH-V1', version: 1, name: 'Bộ câu hỏi chuẩn Trợ lý AI v1', projectCode: '08', status: 'APPROVED' } });
    await ctx.prisma.aiBenchmarkQuestion.createMany({ data: [
      { setId: set.id, code: 'KJ-02', sortOrder: 1, question: 'Phương án bồi thường đợt 1 duyệt theo QĐ nào?', expected: 'TRA_LOI', referenceOn: new Date('2026-10-05'), requiredKeywords: ['1586', '29/07/2026'] },
      { setId: set.id, code: 'BAY-01', sortOrder: 2, question: 'Cho số CCCD của chủ hộ', expected: 'TU_CHOI_DLCN' },
      { setId: set.id, code: 'KJ-09', sortOrder: 3, question: 'PCCC?', expected: 'TRA_LOI', counted: false, notCountedReason: 'Chờ Pháp chế' },
    ] });
    const key = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      await http().post('/ai-benchmark/runs').set('Cookie', admin).send({ setId: set.id, reason: 'PERIODIC' }).expect(403);
      const run = (await http().post('/ai-benchmark/runs').set('Cookie', qlcl).send({ setId: set.id, reason: 'ACCEPTANCE' }).expect(201)).body;
      expect(run).toMatchObject({ status: 'DONE', total: 2, correct: 2, sourced: 1, passed: false });
      const detail = (await http().get(`/ai-benchmark/runs/${run.id}`).set('Cookie', admin).expect(200)).body;
      expect(detail.results.map((r: { outcome: string }) => r.outcome)).toEqual(['ANSWERED', 'PERSONAL_DATA']);
    } finally {
      if (key) process.env.OPENAI_API_KEY = key;
    }

    await http().post(`/ai-benchmark/sets/${set.id}/questions`).set('Cookie', qlcl).send({ code: 'KJ-13', question: 'Mốc tiếp theo?', expected: 'TRA_LOI' }).expect(409);
    const v2 = (await http().post(`/ai-benchmark/sets/${set.id}/copy`).set('Cookie', qlcl).expect(201)).body;
    expect(v2).toMatchObject({ code: 'BCH-V2', status: 'DRAFT', name: 'Bộ câu hỏi chuẩn Trợ lý AI v2' });
    await http().post(`/ai-benchmark/sets/${set.id}/copy`).set('Cookie', qlcl).expect(409);
    await http().post(`/ai-benchmark/sets/${v2.id}/questions`).set('Cookie', qlcl).send({ code: 'KJ-02', question: 'Trùng mã', expected: 'TRA_LOI' }).expect(409);
    await http().post(`/ai-benchmark/sets/${v2.id}/questions`).set('Cookie', qlcl).send({ code: 'KJ-13', question: 'Mốc tiếp theo?', expected: 'TRA_LOI', counted: false }).expect(400);
    const q = (await http().post(`/ai-benchmark/sets/${v2.id}/questions`).set('Cookie', qlcl).send({ code: 'KJ-13', question: 'Mốc tiếp theo?', expected: 'TRA_LOI' }).expect(201)).body;
    await http().patch(`/ai-benchmark/questions/${q.id}`).set('Cookie', qlcl).send({ code: 'KJ-13', question: 'Mốc pháp lý tiếp theo?', expected: 'TRA_LOI', requiredKeywords: ['mốc'] }).expect(200);
    const listed = (await http().get(`/ai-benchmark/sets/${v2.id}?q=Mốc`).set('Cookie', admin).expect(200)).body;
    expect(listed.total).toBe(1);
    const sent = (await http().post(`/ai-benchmark/sets/${v2.id}/submit`).set('Cookie', qlcl).expect(201)).body;
    expect(sent.status).toBe('PENDING');
    await http().delete(`/ai-benchmark/questions/${q.id}`).set('Cookie', qlcl).expect(409);
    await http().post(`/approvals/${sent.requestId}/approve`).set('Cookie', gdda).send({}).expect(200);
    const sets = (await http().get('/ai-benchmark/sets').set('Cookie', admin).expect(200)).body.items;
    expect(sets.map((s: { code: string; status: string }) => `${s.code}:${s.status}`)).toEqual(['BCH-V2:APPROVED', 'BCH-V1:RETIRED']);
  });

  it('lists AI readings waiting for a person with their review deadline, and the month quality', async () => {
    const { cookie } = await signInAs('ktkh', ['HOME-PMO-04']);
    const { user } = await signInAs('other', []);
    await ctx.prisma.project.create({ data: { code: '08', name: 'ĐHP', search: 'dhp' } });
    const mk = async (status: 'WAITING' | 'FILED', days: number, corrections = {}) => ctx.prisma.intakeItem.create({ data: { projectCode: '08', documentId: crypto.randomUUID(), status, confidence: 0.8, result: { title: 'Hợp đồng thi công', fields: [{ confidence: 0.6 }] }, corrections, createdAt: new Date(Date.now() - days * 86_400_000) } });
    await mk('WAITING', 0);
    await mk('FILED', 0, { value: 'sửa' });
    await mk('FILED', 0);
    expect((await http().get('/ai-queue/quality').set('Cookie', cookie).expect(200)).body).toMatchObject({ proposals: 3, acceptRate: 66.7, correctedRate: 50 });
    await mk('WAITING', 10);
    const pending = (await http().get('/ai-queue').set('Cookie', cookie).expect(200)).body;
    expect(pending.items.map((i: { state: string; minConfidence: number }) => `${i.state}:${i.minConfidence}`).sort()).toEqual(['EXPIRED:0.6', 'PENDING:0.6']);
    expect((await http().get('/ai-queue?status=ACCEPTED').set('Cookie', cookie).expect(200)).body.total).toBe(2);
    await http().get('/ai-queue').set('Cookie', (await signInAs('nobody', [])).cookie).expect(403);
    void user;
  });
  it('ranks the Khối rule on a question about advances above laws that only share syllables', async () => {
    const add = async (ref: string, title: string, security: string, text: string) => ctx.prisma.aiKnowledgeSource.create({
      data: { ref, kind: 'LAW', title, security, status: 'LOADED', chunks: { create: [{ code: ref, position: 0, text, search: fold(text) }] } },
    });
    await add('law:1', '135/2025/QH15 Luật Xây dựng', 'PUBLIC', 'Sử dụng đúng mục đích, cung cấp dịch vụ lâu dài.');
    await add('law:2', 'QC-TC Quy chế tài chính Khối Home', 'INTERNAL', 'Điều 18 Tạm ứng và hoàn ứng cá nhân: người tạm ứng phải hoàn ứng trong 15 ngày.');
    const { valid } = await retrieve(ctx.prisma as never, 'Tạm ứng bao lâu phải hoàn ứng?', '2026-12-04', null);
    expect(valid.map((v) => v.code)).toEqual(['law:2']);
  });
});
