import { dueOf, plusDays, type Schedule } from './calendar';
import { meetsActivation, type Activation } from './duties';

/** CTG One LOAI_SU_KIEN: what can happen to a project, a site or an entity that a duty must answer. */
export const EVENT_KINDS: Record<string, string> = {
  PROJECT_CHANGE: 'Điều chỉnh dự án', GROUND_BREAKING: 'Khởi công', COMPLETION: 'Hoàn thành / đưa vào sử dụng', ERC_CHANGE: 'Thay đổi đăng ký kinh doanh', INCIDENT: 'Sự cố', OTHER: 'Khác',
};
export const OBJECT_KINDS: Record<string, string> = { PROJECT: 'Dự án', FACILITY: 'Cơ sở' };

export interface EventFacts { id: string; code: string; kind: string; objectId: string | null; objectKind: string | null; entityCode: string | null; occurredOn: string; attributes?: Record<string, unknown> }
export interface EventDuty { id: string; triggerEvents: string[]; objectKind: string | null; entityCode: string | null; schedules: Schedule[]; internalLeadDays: number; entityCodes?: string[]; objectIds?: string[]; activation?: Activation[] }

/**
 * CTG One sinhKyTheoSuKien: an event opens one period on each IRREGULAR schedule of every running duty that names its kind
 * and covers where it happened — a duty kept per project or site follows events on that kind of object, an entity duty
 * only events of the entity itself; a duty bound to one entity hears only that entity's. The due date is the schedule's
 * rule read from the event day. The period key is the event's code, so logging the same event twice opens nothing new.
 */
export function eventPeriods(e: EventFacts, duties: EventDuty[]) {
  return duties.flatMap((d) => {
    if (!d.triggerEvents.includes(e.kind)) return [];
    if (d.objectKind ? e.objectKind !== d.objectKind : !!e.objectId) return [];
    if (d.entityCode && d.entityCode !== e.entityCode) return [];
    if (d.entityCodes?.length && !d.entityCodes.includes(e.entityCode ?? '')) return [];
    if (d.objectIds?.length && !d.objectIds.includes(e.objectId ?? '')) return [];
    if (d.objectKind && !meetsActivation(d.activation, { ...e.attributes, kind: e.objectKind, entityCode: e.entityCode })) return [];
    const irregular = d.schedules.filter((s) => s.cycle === 'IRREGULAR');
    return irregular.map((s) => {
      const due = dueOf(s, { key: e.occurredOn, start: e.occurredOn, end: e.occurredOn });
      const inner = plusDays(due, -(s.internalLeadDays ?? d.internalLeadDays));
      // A short legal deadline («5 ngày kể từ») cannot have an internal one before the event itself.
      return { taskId: d.id, periodKey: irregular.length > 1 ? `${e.code}-${s.code}` : e.code, scheduleCode: s.code, dueOn: due, internalDueOn: inner < e.occurredOn ? e.occurredOn : inner, objectId: e.objectId, eventId: e.id };
    });
  });
}
