import { ConflictException } from '@nestjs/common';
import type { ApprovalsService } from '../approvals/approvals.service';
import type { AuthService } from '../auth/auth.service';

/** The Khối's sales approvals (dac-ta KD §12.2), sent through the approval engine so they reach «Chờ tôi duyệt». */
export const SALE_RULE = {
  notice: 'SALE_NOTICE',
  collectPlan: 'SALE_COLLECT_PLAN',
  customerNotice: 'SALE_CUSTOMER_NOTICE',
  contractSign: 'SALE_CONTRACT_SIGN',
} as const;

export const APPENDIX_RULE: Record<string, string> = { '': 'SALE_APPENDIX', HEAD_SALES: 'SALE_APPENDIX', BLOCK_DIRECTOR: 'SALE_APPENDIX_BOD', CHAIRMAN: 'SALE_APPENDIX_BOARD' };

/** Whether this person may decide the request's current step now: seats held today, delegations included. */
export async function mayDecide(approvals: ApprovalsService, auth: AuthService, requestId: string | null, me: string) {
  if (!requestId) return false;
  return !!(await approvals.waitingOn(requestId, me, await auth.positionsOf(me)))?.canDecide;
}

/** A record's own «Duyệt» / «Trả lại» buttons decide its request in the engine, under the engine's rules. */
export function decideOn(approvals: ApprovalsService, requestId: string | null, me: string, approve: boolean, note?: string) {
  if (!requestId) throw new ConflictException('Bản ghi chưa được trình duyệt.');
  return approvals.decide(requestId, me, approve, note);
}
