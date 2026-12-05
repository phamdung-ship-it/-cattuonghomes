import { reconcile } from '../alerts/generator';
import { WorkCalendar } from '../schedule/calendar';
import { phaseLight } from './milestones.service';
import { isoWeek, legalDeadline, lineProblems, milestoneState, type MilestoneIn } from './rules';

const m = (over: Partial<MilestoneIn> = {}): MilestoneIn => ({
  applicable: true, status: 'NOT_STARTED', critical: false, plannedOn: null, forecastOn: null, actualOn: null, noForecastReason: '',
  commitmentOn: null, legalDeadline: null, prerequisitesOpen: false, updated: true, proof: false, ...over,
});
const today = '2026-11-28';

describe('milestone colour (BR-119)', () => {
  it('reads not applicable, done and outside the window first', () => {
    expect(milestoneState(m({ applicable: false }), today).color).toBe('NOT_APPLICABLE');
    expect(milestoneState(m({ status: 'DONE', actualOn: '2026-01-02' }), today)).toMatchObject({ color: 'DONE', text: 'Hoàn thành 02/01/2026' });
    expect(milestoneState(m({ plannedOn: '2027-06-01' }), today).color).toBe('NOT_DUE');
  });

  it('turns red past 30 days of slip or a critical milestone past its date, yellow on any slip', () => {
    expect(milestoneState(m({ plannedOn: '2026-12-01', forecastOn: '2027-01-15', status: 'IN_PROGRESS' }), today)).toMatchObject({ color: 'RED', slip: 45, rule: '4a' });
    expect(milestoneState(m({ plannedOn: '2026-11-20', critical: true, status: 'IN_PROGRESS', forecastOn: '2026-11-30' }), today)).toMatchObject({ color: 'RED', rule: '4b' });
    expect(milestoneState(m({ plannedOn: '2026-12-10', forecastOn: '2026-12-15', status: 'IN_PROGRESS' }), today)).toMatchObject({ color: 'YELLOW', rule: '5a' });
    expect(milestoneState(m({ plannedOn: '2026-12-03' }), today)).toMatchObject({ color: 'YELLOW', rule: '5b' });
    expect(milestoneState(m({ plannedOn: '2026-12-20', forecastOn: '2026-12-20', status: 'IN_PROGRESS' }), today).color).toBe('GREEN');
    expect(milestoneState(m({ status: 'IN_PROGRESS' }), today).color).toBe('NO_DATA');
  });

  it('turns red past a legal deadline', () => {
    expect(milestoneState(m({ status: 'IN_PROGRESS', plannedOn: '2027-01-30', forecastOn: '2027-01-30', legalDeadline: '2026-11-01' }), today)).toMatchObject({ color: 'RED', rule: '4c', overdueLegal: true });
  });
});

describe('milestone helpers', () => {
  it('counts legal clocks in months, working or calendar days', () => {
    const cal = new WorkCalendar([1, 2, 3, 4, 5]);
    expect(legalDeadline('2026-01-31', 1, 'THANG', cal)).toBe('2026-03-03');
    expect(legalDeadline('2026-11-27', 2, 'NGAY_LAM_VIEC', cal)).toBe('2026-12-01');
    expect(legalDeadline(null, 2, 'NGAY_LICH', cal)).toBeNull();
  });

  it('checks a batch line as the customer does', () => {
    const cur = { status: 'NOT_STARTED' as const, forecastOn: '2026-12-01', actualStartOn: null, actualOn: null, proofId: null };
    const line = { unchanged: false, status: 'DONE' as const, forecastOn: null, actualStartOn: null, actualOn: '2026-11-20', proof: false, reason: '', cause: null, noForecastReason: '', reliability: 'VB_GOC' };
    expect(lineProblems(line, cur, 'WEEKLY', today)).toEqual(['Ghi ngày bắt đầu thực tế khi mốc bắt đầu.', 'Mốc hoàn thành cần văn bản chứng minh chính.']);
    expect(lineProblems({ ...line, actualStartOn: '2026-11-01', proof: true }, cur, 'WEEKLY', today)).toEqual([]);
    expect(lineProblems({ ...line, status: 'IN_PROGRESS', actualStartOn: '2026-11-01', forecastOn: '2026-12-20' }, cur, 'WEEKLY', today)).toContain('Chọn nhóm nguyên nhân đổi dự báo.');
    expect(lineProblems({ ...line, status: 'IN_PROGRESS' }, { ...cur, status: 'DONE' }, 'WEEKLY', today)).toContain('Mốc đã hoàn thành chỉ mở lại qua lần cập nhật đột xuất.');
  });

  it('names the ISO week and the worst light of a phase', () => {
    expect(isoWeek('2026-11-28')).toBe('2026-W48');
    expect(isoWeek('2027-01-01')).toBe('2026-W53');
    expect(phaseLight([{ color: 'DONE', applicable: true }, { color: 'YELLOW', applicable: true }, { color: 'GREEN', applicable: true }])).toBe('YELLOW');
    expect(phaseLight([{ color: 'DONE', applicable: true }, { color: 'NOT_APPLICABLE', applicable: false }])).toBe('DONE');
  });

  it('raises new alerts, keeps the open ones and closes those whose condition is gone', () => {
    const open = [{ id: 'a', ruleCode: 'BR-121', dedupeKey: 'm1:RED' }, { id: 'b', ruleCode: 'BR-121', dedupeKey: 'm2:RED' }, { id: 'c', ruleCode: 'BR-999', dedupeKey: 'x' }];
    const found = new Map([['BR-121', [{ key: 'm1:RED', objectKind: 'milestone', objectId: 'm1', objectLabel: 'M1', content: '' }, { key: 'm3:YELLOW', objectKind: 'milestone', objectId: 'm3', objectLabel: 'M3', content: '' }]]]);
    const r = reconcile(open, found);
    expect(r.raise.map((x) => x.c.key)).toEqual(['m3:YELLOW']);
    expect(r.close).toEqual(['b']);
    expect(r.kept).toBe(2);
  });
});
