import { docxText } from '../src/common/docx';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('legal draft templates and «Thông tin điền mẫu» (SCR-T5-25)', () => {
  it('fills a template from the project, the step and the saved values, refills it and exports Word', async () => {
    const p = ctx.prisma;
    await p.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'xã Tam Đa', search: 'dai hung phat' } });
    await p.legalFillValue.deleteMany({ where: { projectCode: '08' } });
    await p.legalDocTemplate.deleteMany({ where: { code: { in: ['MVB-T1', 'MVB-HO'] } } });
    for (const [key, label, source, sortOrder] of [['du_an', 'Tên dự án', 'DU_AN', 1], ['chu_dau_tu', 'Chủ đầu tư', 'DU_AN', 2], ['co_quan_nhan', 'Cơ quan nhận', 'BUOC', 3], ['nam', 'Năm', 'HE_THONG', 4]] as const) {
      await p.legalDocField.upsert({ where: { key }, create: { key, label, source, sortOrder }, update: { label, source, sortOrder } });
    }
    const t = await p.legalDocTemplate.create({ data: { code: 'MVB-T1', name: 'Văn bản đề nghị', kind: 'CONG_VAN', subject: 'Đề nghị – {du_an}', recipients: ['{co_quan_nhan}'], body: '{chu_dau_tu} là chủ đầu tư dự án {du_an} năm {nam}.', receivers: ['Lưu: VT.'], signerTitle: 'TỔNG GIÁM ĐỐC', fields: ['du_an', 'chu_dau_tu', 'co_quan_nhan', 'nam'], search: 'mvb-t1 van ban de nghi' } });
    const ho = await p.legalDocTemplate.create({ data: { code: 'MVB-HO', name: 'Thông báo cho hộ', kind: 'THONG_BAO', perHousehold: true, search: 'mvb-ho' } });
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const base = '/projects/08/legal-plan/drafts';

    expect((await http().get(`${base}/templates?q=de nghi`).set('Cookie', site).expect(200)).body).toMatchObject({ total: 1, items: [{ code: 'MVB-T1' }] });
    const values = (await http().get(`${base}/fill-values`).set('Cookie', site).expect(200)).body;
    expect(values.map((v: { key: string; suggested: string }) => `${v.key}=${v.suggested}`)).toEqual(['du_an=Đại Hưng Phát', 'chu_dau_tu=']);
    await http().put(`${base}/fill-values`).set('Cookie', site).send({ values: { chu_dau_tu: 'Công ty A' } }).expect(403);
    await http().put(`${base}/fill-values`).set('Cookie', legal).send({ values: { so_cccd: '1' } }).expect(400);
    await http().put(`${base}/fill-values`).set('Cookie', legal).send({ values: { chu_dau_tu: 'Liên danh Đại Hưng Phát' } }).expect(200);

    await http().post(base).set('Cookie', legal).send({ templateId: ho.id }).expect(400);
    const id = (await http().post(base).set('Cookie', legal).send({ templateId: t.id }).expect(201)).body.id;
    let d = (await http().get(base).set('Cookie', legal).expect(200)).body.drafts.find((x: { id: string }) => x.id === id);
    expect(d).toMatchObject({ subject: 'Đề nghị – Đại Hưng Phát', recipients: ['[cần bổ sung: Cơ quan nhận]'], blanks: 1, templateId: t.id });
    expect(d.body).toBe(`Liên danh Đại Hưng Phát là chủ đầu tư dự án Đại Hưng Phát năm ${new Date().getFullYear()}.`);

    await http().put(`${base}/fill-values`).set('Cookie', legal).send({ values: { du_an: 'Nhà ở xã hội ĐHP' } }).expect(200);
    await http().post(`${base}/${id}/refill`).set('Cookie', legal).expect(201);
    d = (await http().get(base).set('Cookie', legal).expect(200)).body.drafts.find((x: { id: string }) => x.id === id);
    expect(d.subject).toBe('Đề nghị – Nhà ở xã hội ĐHP');

    const word = await http().get(`${base}/${id}/docx`).set('Cookie', site).buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); }).expect(200);
    expect(docxText(word.body as Buffer)).toContain('V/v Đề nghị – Nhà ở xã hội ĐHP');

    await http().post(`${base}/${id}/finalize`).set('Cookie', legal).expect(201);
    await http().post(`${base}/${id}/refill`).set('Cookie', legal).expect(409);
  });
});
