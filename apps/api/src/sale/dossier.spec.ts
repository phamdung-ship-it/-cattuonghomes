import { unzipSync, strFromU8 } from 'fflate';
import { docx, DOTS, evalExpr, fitLevel, merge, moneyWords, placeOf, tplKey, unitTemplates, withAnnex, type Tpl } from './dossier';

const data = { map: { ten_kh: 'Nguyễn Văn A', gia_ban: '1,000,000,000', cccd: '' }, nums: { gia_ban: 1_000_000_000, tt4_dot1: null } };

describe('dossier merge', () => {
  it('reads money in Vietnamese words', () => {
    expect(moneyWords(1_215_915_000)).toBe('Một tỷ hai trăm mười lăm triệu chín trăm mười lăm nghìn đồng');
    expect(moneyWords(21_000)).toBe('Hai mươi mốt nghìn đồng');
    expect(moneyWords(105)).toBe('Một trăm linh năm đồng');
    expect(moneyWords(0)).toBe('Không đồng');
  });

  it('evaluates their expressions without eval: round, or, chu', () => {
    const miss = new Set<string>();
    expect(evalExpr('round(gia_ban*0.08)', data.nums, miss)).toBe(80_000_000);
    expect(evalExpr('or(tt4_dot1,round(gia_ban*30/100,0))', data.nums, miss)).toBe(300_000_000);
    expect(miss.size).toBe(0);
    expect(evalExpr('chu(gia_ban/2)', data.nums, miss)).toEqual({ chu: 500_000_000 });
    evalExpr('tt4_dot1+1', data.nums, miss);
    expect([...miss]).toEqual(['tt4_dot1']);
  });

  it('fills fields, suffixes and expressions, and reports every gap instead of leaving it blank', () => {
    const miss = new Set<string>();
    const html = merge('<p>{ten_kh_hoa} · {cccd} · {gia_ban_chu} · {=round(gia_ban*0.08)} · {=tt4_dot1} · {so_hdv} · {ghi_chu|không} <script>x()</script></p>', data, miss);
    expect(html).toBe(`<p>NGUYỄN VĂN A · ${DOTS} · Một tỷ đồng · 80,000,000 · ${DOTS} · ${DOTS} · không </p>`);
    expect([...miss].sort()).toEqual(['cccd', 'so_hdv', 'tt4_dot1']);
  });
});

describe('dossier template choice', () => {
  const t = (code: string, scope: string, extra: Partial<Tpl> = {}): Tpl => ({ code, name: code, kind: 'hop_dong', bo: 'hdmb', scope, bedrooms: null, content: '', ...extra });
  const k = placeOf({ code: 'CTS-K-0205', block: 'K', bedrooms: 2 });

  it('matches a unit to its building, project or every project, and drops other buildings', () => {
    expect(tplKey('CTS-K-MB-02-PLK')).toBe('MB-02-PLK');
    expect(tplKey('TNS-MB-14')).toBe('MB-14');
    expect(fitLevel(t('x', 'CTS-K,CTS-L'), k)).toBe(2);
    expect(fitLevel(t('x', 'CTS'), k)).toBe(1);
    expect(fitLevel(t('x', ''), k)).toBe(0);
    expect(fitLevel(t('x', 'TNS-D'), k)).toBe(-1);
    expect(fitLevel(t('x', 'CTS-OTM.4'), placeOf({ code: 'CTS-OTM4-01', block: 'OTM4', bedrooms: null }))).toBe(2);
  });

  it('keeps the closest template per document, the right pink-book variant, and prints annexes after the HĐMB', () => {
    const all = [t('CTS-MB-02', 'CTS'), t('CTS-K-MB-02', 'CTS-K'), t('CTS-K-MB-02-PLK', 'CTS-K'), t('CTS-K-MB-01', 'CTS-K'), t('TNS-D-MB-02', 'TNS-D'),
      t('CTS-K-SH-901', 'CTS-K', { bo: 'so_hong', name: 'Đơn đăng ký biến động (01 người)' }), t('CTS-K-SH-902', 'CTS-K', { bo: 'so_hong', name: 'Đơn đăng ký biến động (vợ chồng cùng khẩu)' })];
    const fit = unitTemplates(all, k, { count: 1, apartBooks: false, loan: null });
    expect(fit.map((x) => x.code).sort()).toEqual(['CTS-K-MB-01', 'CTS-K-MB-02', 'CTS-K-MB-02-PLK', 'CTS-K-SH-901']);
    expect(withAnnex([fit.find((x) => x.code === 'CTS-K-MB-02')!], fit).map((x) => x.code)).toEqual(['CTS-K-MB-02', 'CTS-K-MB-02-PLK']);
  });

  it('packs one Word section per unit so page numbers restart', () => {
    const files = unzipSync(docx([{ code: 'A-MB-04', name: 'a', html: '<p>1</p>' }, { code: 'A-MB-04', name: 'a', html: '<p>2</p>' }, { code: 'B-MB-04', name: 'b', html: '<p>3</p>' }], 'x.docx', [2, 1]));
    const doc = strFromU8(files['word/document.xml']!);
    expect(doc.match(/<w:sectPr>/g)).toHaveLength(2);
    expect(doc.match(/w:type="page"/g)).toHaveLength(1);
    expect(Object.keys(files).filter((f) => f.endsWith('.htm'))).toHaveLength(3);
  });
});
