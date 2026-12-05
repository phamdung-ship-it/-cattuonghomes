import { addMonths } from './licences.controller';
import { describe, expect, it } from 'vitest';
import { plusDays } from './calendar';
import { conditionState, evidenceFacts, expiryOf, statusBlock } from './licences';

const T = '2026-11-27';

describe('licence conditions', () => {
  it('refuses «Đáp ứng» without valid, checked, unexpired evidence', () => {
    expect(statusBlock('MET', [], T)).toMatch(/có tệp chưa phải là đáp ứng/);
    expect(statusBlock('MET', [{ result: 'UNCHECKED', validTo: null }], T)).not.toBeNull();
    expect(statusBlock('MET', [{ result: 'VALID', validTo: '2026-11-01' }], T)).not.toBeNull();
    expect(statusBlock('MET', [{ result: 'VALID', validTo: '2027-01-01' }], T)).toBeNull();
    expect(statusBlock('NOT_MET', [], T)).toBeNull();
  });

  it('shows a met condition whose evidence lapsed as expired evidence', () => {
    expect(conditionState('MET', [{ result: 'VALID', validTo: '2026-11-26' }], T)).toBe('EVIDENCE_EXPIRED');
    expect(conditionState('MET', [{ result: 'VALID', validTo: null }], T)).toBe('MET');
    expect(conditionState('NOT_MET', [], T)).toBe('NOT_MET');
  });

  it('reads the licence expiry state', () => {
    expect(expiryOf(null, false, T, 60, plusDays)).toBe('NO_END');
    expect(expiryOf('2026-12-15', false, T, 60, plusDays)).toBe('SOON');
    expect(expiryOf('2026-11-01', false, T, 60, plusDays)).toBe('EXPIRED');
    expect(expiryOf('2027-12-01', true, T, 60, plusDays)).toBe('REVOKED');
  });
});

describe('a personal certificate as evidence', () => {
  const t = '2026-11-27';
  it('lasts as long as the certificate and counts only while it is verified', () => {
    expect(statusBlock('MET', [evidenceFacts('VALID', null, { validTo: '2027-06-30', verified: true })], t)).toBeNull();
    expect(statusBlock('MET', [evidenceFacts('VALID', '2030-01-01', { validTo: '2026-10-01', verified: true })], t)).not.toBeNull();
    expect(statusBlock('MET', [evidenceFacts('VALID', null, { validTo: '2027-06-30', verified: false })], t)).not.toBeNull();
    expect(conditionState('MET', [evidenceFacts('VALID', null, { validTo: '2026-10-01', verified: true })], t)).toBe('EVIDENCE_EXPIRED');
  });
});

describe('addMonths', () => {
  it('moves by whole months and keeps to the last day of a shorter month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-15', 12)).toBe('2027-11-15');
    expect(addMonths('2026-12-01', 3)).toBe('2027-03-01');
  });
});
