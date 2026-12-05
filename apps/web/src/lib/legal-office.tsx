'use client';

import { toast, type Option, type Tone } from '@home/ui';

export const GROUP_OPTIONS: Option[] = [
  { value: 'A', label: 'Nhóm A – hợp đồng đầu ra' }, { value: 'B', label: 'Nhóm B – hợp đồng đầu vào dự án' },
  { value: 'C', label: 'Nhóm C – hợp đồng vận hành' }, { value: 'D', label: 'Nhóm D – hợp đồng vốn' },
];
export const GROUP_SHORT: Record<string, string> = { A: 'Hợp đồng đầu ra', B: 'Hợp đồng đầu vào dự án', C: 'Hợp đồng vận hành', D: 'Hợp đồng vốn' };

export const REVIEW_LABEL: Record<string, string> = { OPEN: 'Pháp chế đang rà soát', IN_APPROVAL: 'Chờ duyệt ý kiến', RETURNED: 'Trả lại để sửa', CLEARED: 'Đủ điều kiện ký', REJECTED: 'Không chấp thuận', CANCELLED: 'Đã hủy' };
export const REVIEW_TONE: Record<string, Tone> = { OPEN: 'info', IN_APPROVAL: 'warning', RETURNED: 'warning', CLEARED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' };
export const RESULT_OPTIONS: Option[] = [{ value: 'OK', label: 'Đủ điều kiện ký' }, { value: 'OK_WITH_EDITS', label: 'Ký được sau khi sửa' }, { value: 'NOT_OK', label: 'Không nên ký' }];
export const RESULT_LABEL: Record<string, string> = { OK: 'Đủ điều kiện ký', OK_WITH_EDITS: 'Ký được sau khi sửa', NOT_OK: 'Không nên ký' };
export const RISK_OPTIONS: Option[] = [{ value: 'LOW', label: 'Thấp' }, { value: 'MEDIUM', label: 'Trung bình' }, { value: 'HIGH', label: 'Cao' }];
export const RISK_LABEL: Record<string, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' };

export const STAGE_TONE: Record<string, Tone> = { RECEIVED: 'info', ASSESSED: 'info', PLAN_APPROVAL: 'warning', EXECUTING: 'violet', CLOSING: 'warning', CLOSED: 'neutral' };
export const TEMPLATE_TONE: Record<string, Tone> = { DRAFT: 'neutral', IN_APPROVAL: 'warning', ACTIVE: 'success', RETIRED: 'neutral' };

export const todayVn = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/** Runs an action with a success toast, or the API's message as an error toast. */
export async function run(action: () => Promise<unknown>, ok?: string): Promise<boolean> {
  try {
    await action();
    if (ok) toast.success(ok);
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}

/** A row of label and value in a detail panel. */
export function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="shrink-0 text-muted">{label}</span><span className="text-right">{children}</span></div>;
}

export function printText(title: string, body: string) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.title = title;
  w.document.body.innerHTML = `<pre style="font: 14px/1.6 'Times New Roman', serif; white-space: pre-wrap; max-width: 760px; margin: 40px auto">${body.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</pre>`;
  w.print();
}
