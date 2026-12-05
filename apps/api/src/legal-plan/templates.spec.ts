import { fill, render } from './templates';

describe('legal draft templates', () => {
  it('fills known blanks and marks the rest for the drafter', () => {
    expect(fill('{chu_dau_tu} đề nghị {co_quan_nhan} về {du_an}', { chu_dau_tu: 'Công ty A', du_an: ' ' }, { co_quan_nhan: 'Cơ quan nhận', du_an: 'Tên dự án' }))
      .toBe('Công ty A đề nghị [cần bổ sung: Cơ quan nhận] về [cần bổ sung: Tên dự án]');
    const r = render({ subject: 'Đề nghị – {du_an}', issuer: '', unit: '', number: '', authority: '', recipients: ['{co_quan_nhan}'], bases: [], body: '', receivers: ['Lưu: VT.'], signerTitle: '{chuc_vu_ky}' }, { du_an: 'ĐHP', co_quan_nhan: 'Sở Xây dựng' }, {});
    expect(r).toMatchObject({ subject: 'Đề nghị – ĐHP', recipients: ['Sở Xây dựng'], signerTitle: '[cần bổ sung: chuc_vu_ky]' });
  });
});
