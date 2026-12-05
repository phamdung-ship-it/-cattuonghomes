import { describe, expect, it } from 'vitest';
import { eventPeriods, type EventDuty } from './events';

const duty = (over: Partial<EventDuty> = {}): EventDuty => ({
  id: 'd1', triggerEvents: ['PROJECT_CHANGE'], objectKind: 'PROJECT', entityCode: null, internalLeadDays: 5,
  schedules: [{ code: 'L1', cycle: 'MONTHLY', dueDay: 15, monthsAfter: 1 }, { code: 'B1', cycle: 'IRREGULAR', daysAfter: 10 }], ...over,
});
const event = { id: 'e1', code: 'SK-0001', kind: 'PROJECT_CHANGE', objectId: 'o1', objectKind: 'PROJECT', entityCode: 'CT', occurredOn: '2026-11-20' };

describe('event periods', () => {
  it('opens one period on the irregular schedule, due from the event day', () => {
    expect(eventPeriods(event, [duty()])).toEqual([{ taskId: 'd1', periodKey: 'SK-0001', scheduleCode: 'B1', dueOn: '2026-11-30', internalDueOn: '2026-11-25', objectId: 'o1', eventId: 'e1' }]);
  });

  it('keeps to the kind, the object kind and the entity of the duty', () => {
    expect(eventPeriods({ ...event, kind: 'INCIDENT' }, [duty()])).toEqual([]);
    expect(eventPeriods({ ...event, objectKind: 'FACILITY' }, [duty()])).toEqual([]);
    expect(eventPeriods(event, [duty({ objectKind: null })])).toEqual([]);
    expect(eventPeriods({ ...event, objectId: null, objectKind: null }, [duty({ objectKind: null })])).toHaveLength(1);
    expect(eventPeriods(event, [duty({ entityCode: 'OTHER' })])).toEqual([]);
    expect(eventPeriods(event, [duty({ schedules: [{ code: 'L1', cycle: 'MONTHLY', dueDay: 15, monthsAfter: 1 }] })])).toEqual([]);
  });

  it('never sets the internal due date before the event', () => {
    expect(eventPeriods(event, [duty({ schedules: [{ code: 'B1', cycle: 'IRREGULAR', daysAfter: 2 }] })])[0]).toMatchObject({ dueOn: '2026-11-22', internalDueOn: '2026-11-20' });
  });
});
