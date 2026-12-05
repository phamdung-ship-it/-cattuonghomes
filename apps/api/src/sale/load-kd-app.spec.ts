import { describe, expect, it } from 'vitest';
import { fillBlanks, type TheirCustomer } from '../../scripts/load-kd-app';

const theirs: TheirCustomer = {
  name: 'Nguyễn Văn Thử', phone: '0900000001', phone2: '', email: 'thu@example.com', taxCode: '', bankAccount: '', kind: 'tiem_nang',
  stage: 'da_nop_hsmn', source: 'zalo', project: 'CTS', needs: 'Căn 2 ngủ', budget: 900000000, idNo: '001200000001',
  idIssuedOn: '2021-04-01', idIssuedBy: 'Cục CSQLHC', birthDate: null, address: 'Thanh Hoá', units: [],
};

describe('fillBlanks', () => {
  it('fills only what ours lacks and maps their codes', () => {
    const out = fillBlanks({ email: 'giu@example.com', idNo: '', stage: 'NEW', source: 'OTHER', interestProject: null }, theirs);
    expect(out).toMatchObject({ idNo: '001200000001', idIssuedBy: 'Cục CSQLHC', address: 'Thanh Hoá', stage: 'FILED', source: 'ZALO', interestProject: '07', budget: 900000000 });
    expect(out.email).toBeUndefined();
    expect(out.idIssuedOn).toEqual(new Date('2021-04-01'));
  });
  it('keeps a stage or source we already set', () => {
    const out = fillBlanks({ stage: 'SIGNED', source: 'AGENT' }, theirs);
    expect(out.stage).toBeUndefined();
    expect(out.source).toBeUndefined();
  });
});
