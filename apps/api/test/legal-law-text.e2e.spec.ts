import { strToU8, zipSync } from 'fflate';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const article = (n: number) => `Điều ${n}. Quy định số ${n}\n${'Nội dung của điều luật này được viết dài để vượt giới hạn mặc định của máy chủ. '.repeat(20)}`;

describe('full text of a law', () => {
  it('saves a full text far above 100 kB and reads the text of a Word file', async () => {
    const { cookie } = await signInAs('phapche', ['HOME-ADM-02']);
    const text = Array.from({ length: 150 }, (_, i) => article(i + 1)).join('\n');
    expect(Buffer.byteLength(text)).toBeGreaterThan(300_000);
    const { id } = (await http().post('/legal/laws').set('Cookie', cookie).send({ number: '68/2025/QH15', title: 'Luật mẫu dài', docType: 'LAW', text }).expect(201)).body;
    expect(await ctx.prisma.lawProvision.count({ where: { documentId: id, label: { startsWith: 'Điều' } } })).toBe(150);

    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${['Điều 1. Phạm vi', 'Luật này quy định…', 'Điều 2. Đối tượng', 'Áp dụng với…'].map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
    const docx = Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }));
    const got = (await http().post('/legal/laws/text-from-file').set('Cookie', cookie).attach('file', docx, 'luat.docx').expect(200)).body;
    expect(got.articles).toBe(2);
    expect(got.text).toContain('Điều 2. Đối tượng');
    await http().post('/legal/laws/text-from-file').set('Cookie', cookie).attach('file', Buffer.from('%PDF-1.4'), 'luat.pdf').expect(400);
  });
});
