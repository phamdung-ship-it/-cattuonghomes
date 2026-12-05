import { gridMark } from '../src/ops/payroll.controller';
import { contractState } from '../src/ops/staff.controller';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { http, signInAs } = useApp();

describe('HCNS lists across the staff: labour contracts, requests, annual leave', () => {
  it('tells a contract in force from one replaced, lapsed, ended or not yet started', () => {
    const t = '2026-11-30';
    const old = { startsOn: '2025-01-01', endsOn: '2025-12-31' }, cur = { startsOn: '2026-01-01', endsOn: '2026-12-20' }, next = { startsOn: '2027-01-01', endsOn: null };
    expect(contractState(old, [old, cur, next], null, t)).toEqual({ state: 'REPLACED', daysLeft: null, ending: false });
    expect(contractState(cur, [old, cur, next], null, t)).toEqual({ state: 'ACTIVE', daysLeft: 20, ending: true });
    expect(contractState(next, [old, cur, next], null, t).state).toBe('UPCOMING');
    expect(contractState(old, [old], null, t).state).toBe('LAPSED');
    expect(contractState(cur, [cur], '2026-11-15', t).state).toBe('ENDED');
    expect(contractState({ startsOn: '2026-01-01', endsOn: null }, [], null, t)).toEqual({ state: 'ACTIVE', daysLeft: null, ending: false });
  });

  it('marks a grid day: approved leave over a punch, off-site punch, blank without either', () => {
    expect(gridMark([{ offSite: false }], ['ANNUAL_LEAVE'])).toBe('P');
    expect(gridMark([{ offSite: true }], [])).toBe('✓*');
    expect(gridMark([], [])).toBe('');
    expect(gridMark([], ['CORRECTION'])).toBe('✓');
  });

  it('lists every contract, every request of the month and each person’s leave to HR only', async () => {
    const today = vnDay(new Date());
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: ksCookie, user: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await signInAs('pm', ['HOME-PMO-01']);

    await http().post(`/staff/${ks.id}/contracts`).set('Cookie', hr).send({ kind: 'FIXED', number: '01/HĐLĐ', signedOn: '2025-03-01', startsOn: '2025-03-05', endsOn: addDays(today, -40) }).expect(201);
    await http().post(`/staff/${ks.id}/contracts`).set('Cookie', hr).send({ kind: 'INDEFINITE', number: '02/HĐLĐ', signedOn: addDays(today, -39), startsOn: addDays(today, -39) }).expect(201);
    const contracts = (await http().get('/staff/contracts').set('Cookie', hr).expect(200)).body;
    expect(contracts.filter((c: { userId: string }) => c.userId === ks.id).map((c: { number: string; state: string }) => [c.number, c.state])).toEqual([['02/HĐLĐ', 'ACTIVE'], ['01/HĐLĐ', 'REPLACED']]);
    expect(contracts[0]).toMatchObject({ name: expect.any(String), kind: 'INDEFINITE' });
    await http().get('/staff/contracts').set('Cookie', ksCookie).expect(403);

    let from = addDays(today, 10);
    while ([0, 6].includes(new Date(`${from}T00:00:00Z`).getUTCDay())) from = addDays(from, 1);
    await http().post('/attendance/requests').set('Cookie', ksCookie).send({ kind: 'ANNUAL_LEAVE', fromDay: from, toDay: from, reason: 'Việc gia đình' }).expect(201);
    const month = (await http().get(`/attendance/requests?month=${from.slice(0, 7)}`).set('Cookie', hr).expect(200)).body;
    expect(month.rows.find((r: { userId: string }) => r.userId === ks.id)).toMatchObject({ kind: 'ANNUAL_LEAVE', fromDay: from, status: 'PENDING', reason: 'Việc gia đình', handler: expect.stringContaining('(') });
    await http().get('/attendance/requests').set('Cookie', ksCookie).expect(403);

    const leave = (await http().get(`/staff/leave-balances?year=${from.slice(0, 4)}`).set('Cookie', hr).expect(200)).body;
    const mine = leave.rows.find((r: { userId: string }) => r.userId === ks.id);
    expect(mine).toMatchObject({ year: Number(from.slice(0, 4)) });
    expect(mine.left).toBe(mine.entitled + mine.carried - mine.used);
    expect(mine.used).toBeGreaterThanOrEqual(1);
    await http().get('/staff/leave-balances').set('Cookie', ksCookie).expect(403);
    const y = from.slice(0, 4);
    await http().put(`/staff/${ks.id}/leave-adjustments/${y}`).set('Cookie', hr).send({ usedBefore: 2, adjust: 1 }).expect(400);
    await http().put(`/staff/${ks.id}/leave-adjustments/${y}`).set('Cookie', ksCookie).send({ usedBefore: 2, adjust: 0 }).expect(403);
    const fixed = (await http().put(`/staff/${ks.id}/leave-adjustments/${y}`).set('Cookie', hr).send({ usedBefore: 2, adjust: 1, reason: 'Thưởng phép' }).expect(200)).body;
    expect(fixed.left).toBe(mine.left - 2 + 1);

    const list = (await http().get('/staff').set('Cookie', hr).expect(200)).body;
    expect(list[0]).toHaveProperty('birthMonth');
  });
});
