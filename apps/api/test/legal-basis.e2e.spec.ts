import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('legal basis of a compliance duty', () => {
  it('offers a text just added from the duty form, marked unchecked, after the checked ones', async () => {
    const { cookie, user } = await signInAs('phapche', ['HOME-ADM-02']);
    await ctx.prisma.lawDocument.create({ data: { number: '01/2020/NĐ-CP', title: 'Nghị định mẫu đã xác minh', docType: 'DECREE', verifiedAt: new Date(), createdById: user.id } });
    const opts = (await http().get('/legal/law-picker/options').set('Cookie', cookie).expect(200)).body;
    expect(opts.types).toContainEqual({ value: 'DECREE', label: 'Nghị định' });
    expect(opts.issuers).toContain('Chính phủ');

    const { id } = (await http().post('/legal/laws').set('Cookie', cookie).send({ number: '99/2026/NĐ-CP', title: 'Nghị định mẫu mới', docType: 'DECREE', issuer: 'Chính phủ', issuedOn: null }).expect(201)).body;
    const picked = (await http().get('/legal/law-picker?q=nghi dinh mau').set('Cookie', cookie).expect(200)).body;
    expect(picked).toEqual([
      { value: expect.any(String), label: '01/2020/NĐ-CP — Nghị định mẫu đã xác minh' },
      { value: id, label: '99/2026/NĐ-CP — Nghị định mẫu mới (chưa xác minh)' },
    ]);
  });
});
