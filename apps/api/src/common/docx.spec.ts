import { describe, expect, it } from 'vitest';
import { docxText, textBlocks, writeDocx } from './docx';

describe('writeDocx', () => {
  it('writes a Word file whose text reads back, with escaping and tables', () => {
    const buf = writeDocx({ head: ['CÔNG TY A', 'Địa chỉ'], foot: 'Slogan', blocks: [...textBlocks('QUYẾT ĐỊNH\nĐiều 1. Giá < 5 & > 2'), { kind: 'table', header: true, rows: [['Số', 'Nội dung'], ['1', 'Một']] }] });
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    const text = docxText(buf);
    expect(text).toContain('QUYẾT ĐỊNH');
    expect(text).toContain('Điều 1. Giá < 5 & > 2');
    expect(text).toMatch(/Số\tNội dung/);
  });

  it('marks article lines and capital lines bold', () => {
    const [a, b, c] = textBlocks('Điều 2. Hiệu lực\nTHÔNG BÁO\nnội dung thường');
    expect([a, b, c].map((x) => x.kind === 'p' && x.bold)).toEqual([true, true, false]);
  });

  it('puts the logo in the header, or a framed slot without one', async () => {
    const { unzipSync, strFromU8 } = await import('fflate');
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const withLogo = unzipSync(new Uint8Array(writeDocx({ head: ['A'], logo: { data: png, ext: 'png' }, blocks: [] })));
    expect(withLogo['word/media/logo.png']).toBeDefined();
    expect(strFromU8(withLogo['word/header1.xml']!)).toContain('r:embed="rIdLogo"');
    const slot = unzipSync(new Uint8Array(writeDocx({ head: ['A'], blocks: [] })));
    expect(strFromU8(slot['word/header1.xml']!)).toContain('LOGO');
    expect(slot['word/media/logo.png']).toBeUndefined();
  });

  it('turns a Markdown table into a table and stars into bold, without printing the marks', async () => {
    const blocks = textBlocks('1. THỜI GIAN\n| Buổi | Giờ |\n|---|---|\n| Sáng | 08h00 |\n- **Hồ sơ thường:** công văn');
    expect(blocks.map((b) => b.kind)).toEqual(['p', 'table', 'p']);
    expect(blocks[1]).toMatchObject({ rows: [['Buổi', 'Giờ'], ['Sáng', '08h00']], header: true });
    const { unzipSync, strFromU8 } = await import('fflate');
    const xml = strFromU8(unzipSync(new Uint8Array(writeDocx({ blocks })))['word/document.xml']!);
    expect(xml).not.toContain('|');
    expect(xml).not.toContain('**');
    expect(xml).toContain('<w:b/></w:rPr><w:t xml:space="preserve">Hồ sơ thường:</w:t>');
  });
});
