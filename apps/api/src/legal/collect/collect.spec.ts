import { describe, expect, it } from 'vitest';
import { dueSlot } from './collector';
import { decode, failureLabel, isoDay } from './fetch';
import { collectFeed, detect, FEED, numberFromSlug, pickExact, readDetail, readFeed, toDoc } from './gazette';
import { agencyFrom, cleanTitle, docKind, draftKind, readGovernmentList, readMocList, readMojList, sessionOf } from './portals';

const RSS = `<rss><channel>
<item><title>x</title><link>https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-401-2026-nd-cp-470923.htm</link><guid>g1</guid><description><![CDATA[Sửa đổi, bổ sung một số điều của Nghị định số 15/2021/NĐ-CP]]></description><pubDate>Tue, 24 Nov 2026 01:00:00 GMT</pubDate></item>
<item><link>https://congbao.chinhphu.vn/van-ban/cong-van-so-1-2026-vpcp-1.htm</link><guid>g2</guid><description>Công văn</description></item>
<item><link>https://congbao.chinhphu.vn/van-ban/thong-tu-so-12-2026-tt-bxd-55.htm</link><guid>g3</guid><description>Quy định chi tiết</description></item>
</channel></rss>`;

describe('Công báo feed', () => {
  it('reads items and guesses the number from the page address', () => {
    const items = readFeed(RSS);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ guid: 'g1', issuedOn: '2026-11-24' });
    expect(numberFromSlug('nghi-dinh-so-401-2026-nd-cp-470923')).toBe('401/2026/NĐ-CP');
    expect(numberFromSlug('quyet-dinh-so-12-2026-qd-ttg-9')).toBe('12/2026/QĐ-TTg');
    expect(numberFromSlug('quyet-dinh-so-2220-qd-ttg-470965')).toBe('2220/QĐ-TTg');
    expect(numberFromSlug('van-ban-khac')).toBeNull();
  });

  it('reads the effective date and the files of a detail page', () => {
    expect(readDetail('Hiệu lực: 01/01/2027 <a href="https://congbaocdn.chinhphu.vn/a/b.pdf">x</a> <a href="/tai?id=2&amp;file_name=b.docx">w</a>'))
      .toEqual({ effectiveOn: '2027-01-01', pdfUrl: 'https://congbaocdn.chinhphu.vn/a/b.pdf', docxUrl: 'https://congbao.chinhphu.vn/tai?id=2&file_name=b.docx' });
  });

  it('tells what a text does and which text it touches', () => {
    expect(detect('Sửa đổi, bổ sung Nghị định số 15/2021/NĐ-CP', 'DECREE')).toEqual({ detected: 'AMENDS', affects: '15/2021/NĐ-CP' });
    expect(detect('Bãi bỏ một số văn bản', 'DECISION').detected).toBe('REPEALS');
    expect(detect('Thay thế Thông tư 01/2020/TT-BXD', 'CIRCULAR').detected).toBe('REPLACES');
    expect(detect('Quy định chi tiết', 'CONSOLIDATED').detected).toBe('CONSOLIDATES');
    expect(detect('Quy định chi tiết', 'LAW')).toEqual({ detected: 'NEW', affects: '' });
  });

  it('skips letters and known items and keeps an item whose detail page fails', async () => {
    const load = async (url: string) => {
      if (url === FEED) return RSS;
      if (url.includes('thong-tu')) throw new Error('HTTP 503');
      return 'Hiệu lực: 05/12/2026';
    };
    const none = await collectFeed(new Set(), load, 0);
    expect(none.items.map((x) => x.externalId)).toEqual(['g1', 'g3']);
    expect(none).toMatchObject({ skipped: 1, detailErrors: 1 });
    expect(none.items[0]).toMatchObject({ number: '401/2026/NĐ-CP', docType: 'DECREE', effectiveOn: '2026-12-05', detected: 'AMENDS' });
    expect(none.items[1].detailError).toContain('503');
    expect((await collectFeed(new Set(['g1']), load, 0)).items.map((x) => x.externalId)).toEqual(['g3']);
  });

  it('takes an original only when the number matches exactly and one candidate is left', () => {
    const hit = (id: number, so: string, day: string, type: string) => toDoc({ id_van_ban: id, so_ky_hieu: so, ngay_ban_hanh: day, trich_yeu: '', loai_van_ban: type, danh_sach_tep_van_ban: [{ duong_dan: 'https://congbaocdn.chinhphu.vn/x.docx', thu_tu: 1, file_extension: 'docx' }, { duong_dan: 'https://evil.example/x.pdf', thu_tu: 2, file_extension: 'pdf' }] });
    const hits = [hit(1, '43/2013/QH13', '2013-11-26', 'Luật'), hit(2, '43/2013/QH13', '2013-06-21', 'Nghị quyết'), hit(3, '43/2014/QH13', '2014-01-01', 'Luật')];
    expect(hits[0].files).toHaveLength(1);
    expect(pickExact(hits, '43/2013/qh13', '2013-06-21')?.id).toBe(2);
    expect(pickExact(hits, '43/2013/QH13', null, 'Luật')?.id).toBe(1);
    expect(pickExact(hits, '43/2013/QH13')).toBeNull();
    expect(pickExact(hits, '43 / 2014 / QH13')?.id).toBe(3);
  });
});

describe('comment portals', () => {
  it('reads the Government list, open and closed', () => {
    const html = `<table id="grvDocsList"><tr><td class="td-item" align="justify"><div class="link"><a href="x"><span>Dự thảo Nghị định về nhà ở xã hội</span></a></div><a href="du-thao-vbqppl/du-thao-nd-123">l</a><span class="value">01/11/2026</span><span class="value">30/12/2026</span></td></tr></table>
<table id="grvDocsList2"><tr><td class="td-item" align="justify"><div class="link"><span>Dự thảo Luật Đất đai</span></div><a href="du-thao-vbqppl/du-thao-luat-77">l</a><span class="value">01/01/2026</span><span class="value">01/02/2026</span></td></tr></table>`;
    const list = readGovernmentList(html);
    expect(list.map((d) => [d.externalId, d.open, d.commentDue])).toEqual([['123', true, '2026-12-30'], ['77', false, '2026-02-01']]);
    expect(list[0].url).toBe('https://chinhphu.vn/du-thao-vbqppl/du-thao-nd-123');
  });

  it('reads the construction and justice ministry lists', () => {
    expect(readMocList(`<table id="ctl_dgList"><a href='chitietduthao.aspx?iDuThao=55'>Dự thảo Thông tư về x&agrave;y dựng</a></table>`)[0]).toMatchObject({ externalId: '55', agency: 'Bộ Xây dựng', title: 'Dự thảo Thông tư về xày dựng' });
    const moj = readMojList(`<tr> <td><span class="fw-bold">1</span><p class="mb-3 x">Dự thảo Nghị định &#x1EF1;</p><p class="mb-0 otime">Ngày bắt đầu: 02/11/2026 Kết thúc: 2/1/2027</p><a href="/portal/du-thao/chi-tiet/du-thao-ab12.html">x</a></td></tr>`);
    expect(moj[0]).toMatchObject({ externalId: 'ab12', postedOn: '2026-11-02', commentDue: '2027-01-02', title: 'Dự thảo Nghị định ự' });
  });

  it('classifies a draft from its title', () => {
    expect(cleanTitle('Mời bạn đọc góp ý đối với dự thảo Luật Nhà ở (sửa đổi)')).toBe('Dự thảo Luật Nhà ở (sửa đổi)');
    expect(draftKind('Dự thảo Nghị quyết của Quốc hội về thí điểm')).toBe('NA_RESOLUTION');
    expect(draftKind('Hồ sơ dự thảo Thông tư hướng dẫn')).toBe('CIRCULAR');
    expect(draftKind('Bản tổng hợp ý kiến về dự án Nghị định X')).toBe('DECREE');
    expect(draftKind('Dự thảo QCVN 06:2026/BXD')).toBe('STANDARD');
    expect(docKind('Bản tổng hợp, tiếp thu ý kiến')).toBe('COMMENTS');
    expect(docKind('Hồ sơ dự án Luật')).toBe('DOSSIER');
    expect(sessionOf('Trình Quốc hội tại kỳ họp thứ Mười Quốc hội khoá xv')).toBe('Kỳ họp thứ 10 Quốc hội khoá XV');
    expect(agencyFrom('Bộ Tài chính đang dự thảo Nghị định')).toBe('Bộ Tài chính');
  });
});

describe('helpers', () => {
  it('decodes entities, dates and failures', () => {
    expect(decode('Nh&agrave; &#7903; &amp;')).toBe('Nhà ở &');
    expect(isoDay('5/1/2027')).toBe('2027-01-05');
    expect(failureLabel('HTTP 403 x')).toBe('Nguồn từ chối truy cập');
    expect(failureLabel('getaddrinfo ENOTFOUND')).toBe('Không kết nối được');
  });

  it('fires a slot once within its five-minute window, Vietnam time', () => {
    expect(dueSlot(new Date('2026-11-26T23:31:00Z'), ['06:30'])).toBe('2026-11-27T06:30');
    expect(dueSlot(new Date('2026-11-26T23:36:00Z'), ['06:30'])).toBeNull();
    expect(dueSlot(new Date('2026-11-26T23:29:00Z'), ['06:30'])).toBeNull();
  });
});

describe('passed law link', () => {
  it('links a draft to the text it became, never below the bar or before posting', async () => {
    const { passedLaw, passedTitle } = await import('./portals');
    const { similarity } = await import('../three-way');
    expect(passedTitle('Dự thảo Nghị định của Chính phủ quy định chi tiết Luật Nhà ở')).toBe('quy định chi tiết Luật Nhà ở');
    const laws = [
      { id: 'a', docType: 'DECREE', title: 'Quy định chi tiết một số điều của Luật Nhà ở', issuedOn: '2026-10-01' },
      { id: 'b', docType: 'CIRCULAR', title: 'Quy định chi tiết Luật Nhà ở', issuedOn: '2026-10-01' },
      { id: 'c', docType: 'DECREE', title: 'Quy định chi tiết Luật Nhà ở', issuedOn: '2025-01-01' },
    ];
    expect(passedLaw({ kind: 'DECREE', title: 'Dự thảo Nghị định quy định chi tiết một số điều của Luật Nhà ở', postedOn: '2026-05-01' }, laws, similarity)).toBe('a');
    expect(passedLaw({ kind: 'DECREE', title: 'Dự thảo Nghị định về thuế', postedOn: null }, laws, similarity)).toBeNull();
    expect(passedLaw({ kind: 'OTHER', title: 'x', postedOn: null }, laws, similarity)).toBeNull();
  });
});
