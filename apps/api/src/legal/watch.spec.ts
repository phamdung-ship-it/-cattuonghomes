import { describe, expect, it } from 'vitest';
import { alerts, quality, type WatchInput } from './watch';

const empty = (): WatchInput => ({ periods: [], records: [], authorities: [], cases: [], deadlines: [], reviews: [], lawChanges: [], lawTasks: [], library: [], duties: [], entities: [], activities: [], incidents: [], risks: [] });
const T = '2026-12-16';
const NOW = new Date('2026-12-16T03:00:00Z');

describe('legal alerts', () => {
  it('reads duty periods: late is red, returned and near are yellow, a filed one left unchecked is yellow', () => {
    const i = empty();
    const p = { title: 'Báo cáo thuế', periodKey: '2026-12', files: 0, submittedOn: null };
    i.periods = [
      { ...p, id: 'a', dueOn: '2026-12-10', status: 'OPEN' },
      { ...p, id: 'b', dueOn: '2026-12-30', status: 'NEEDS_INFO' },
      { ...p, id: 'c', dueOn: '2026-12-20', status: 'OPEN' },
      { ...p, id: 'd', dueOn: '2027-02-01', status: 'OPEN' },
      { ...p, id: 'e', dueOn: '2026-12-30', status: 'SUBMITTED', submittedOn: '2026-12-10' },
      { ...p, id: 'f', dueOn: '2026-12-30', status: 'SUBMITTED', submittedOn: '2026-12-15' },
    ];
    expect(alerts(i, T, NOW).map((a) => [a.refId, a.rule, a.level])).toEqual([
      ['a', 'PERIOD_LATE', 'RED'],
      ['e', 'PERIOD_UNCHECKED', 'YELLOW'],
      ['c', 'PERIOD_SOON', 'YELLOW'],
      ['b', 'PERIOD_RETURNED', 'YELLOW'],
    ]);
  });

  it('warns 30 days before a licence ends, skips revoked ones, and reds a breach not reported within 72 hours', () => {
    const i = empty();
    const r = { name: 'GP', kind: 'LICENSE', number: '1', issuedOn: '2020-01-01', files: 1, revoked: false };
    i.records = [{ ...r, id: 'old', expiresOn: '2026-12-01' }, { ...r, id: 'soon', expiresOn: '2027-01-10' }, { ...r, id: 'far', expiresOn: '2027-06-01' }, { ...r, id: 'gone', expiresOn: '2026-01-01', revoked: true }];
    i.incidents = [
      { id: 'x', code: 'SC-1', description: 'Lộ danh sách khách', status: 'NEW', detectedAt: '2026-12-12T00:00:00Z', agencyNotifiedAt: null },
      { id: 'y', code: 'SC-2', description: 'Gửi nhầm email', status: 'HANDLING', detectedAt: '2026-12-15T12:00:00Z', agencyNotifiedAt: null },
      { id: 'z', code: 'SC-3', description: 'Đã báo', status: 'NOTIFIED', detectedAt: '2026-12-01T00:00:00Z', agencyNotifiedAt: '2026-12-02T00:00:00Z' },
    ];
    const got = alerts(i, T, NOW);
    expect(got.filter((a) => a.rule.startsWith('RECORD')).map((a) => [a.refId, a.level])).toEqual([['old', 'RED'], ['soon', 'YELLOW']]);
    expect(got.filter((a) => a.rule === 'INCIDENT_UNREPORTED').map((a) => [a.refId, a.level])).toEqual([['x', 'RED'], ['y', 'YELLOW']]);
  });

  it('flags a case still waiting for its assessment or plan past the limit', () => {
    const i = empty();
    i.cases = [
      { id: '1', code: 'VV-1', title: 'A', stage: 'RECEIVED', assessDue: '2026-12-10', planDue: '2026-12-20' },
      { id: '2', code: 'VV-2', title: 'B', stage: 'ASSESSED', assessDue: '2026-12-01', planDue: '2026-12-20' },
      { id: '3', code: 'VV-3', title: 'C', stage: 'EXECUTING', assessDue: '2026-12-01', planDue: '2026-12-05' },
    ];
    expect(alerts(i, T, NOW).map((a) => a.refId)).toEqual(['1']);
  });
});

describe('legal data quality', () => {
  it('lists each gap once per record, and only open records', () => {
    const i = empty();
    i.library = [{ id: 'l', number: '1/2026/NĐ-CP', title: 'X', verified: false, createdOn: '2026-10-01', sourceUrl: '', articles: 0, validTo: '2026-12-01', replaced: false }];
    i.duties = [{ id: 'd', title: 'Báo cáo', basis: '', approved: false, closed: false }, { id: 'c', title: 'Cũ', basis: '', approved: false, closed: true }];
    i.entities = [{ code: 'CTH', name: 'Cát Tường Home', hasRep: false, repsLeft: ['Nguyễn A'] }];
    i.activities = [{ id: 'a', code: 'DL-1', title: 'CRM', kind: 'PERSONAL_DATA', legalBasis: '', sensitive: true, verified: false, licenceUntil: null, retired: false, assessments: 0 }];
    expect(quality(i, T).map((q) => q.check)).toEqual([
      'LAW_UNVERIFIED_LONG', 'LAW_NO_SOURCE', 'LAW_NO_TEXT', 'LAW_ENDED_NO_REPLACEMENT',
      'DUTY_NO_BASIS', 'DUTY_PENDING',
      'ENTITY_NO_REP', 'REP_LEFT',
      'DATA_UNVERIFIED', 'DATA_NO_BASIS', 'DATA_NO_ASSESSMENT',
    ]);
  });

  it('flags a secondary source even once verified, machine or AI reading only until verified', () => {
    const law = { title: 'X', createdOn: '2026-11-20', sourceUrl: 'https://x', articles: 3, validTo: null, replaced: false };
    const i = empty();
    i.library = [
      { ...law, id: 's', number: '1', verified: true, reliability: 'SECONDARY' },
      { ...law, id: 'a', number: '2', verified: false, reliability: 'AI' },
      { ...law, id: 'm', number: '3', verified: true, reliability: 'MACHINE' },
      { ...law, id: 'o', number: '4', verified: true, reliability: 'ORIGINAL' },
    ];
    expect(quality(i, T).filter((q) => q.check === 'LAW_SECONDARY' || q.check === 'LAW_INFERRED').map((q) => q.key)).toEqual(['LAW_SECONDARY:s', 'LAW_INFERRED:a']);
  });
});
