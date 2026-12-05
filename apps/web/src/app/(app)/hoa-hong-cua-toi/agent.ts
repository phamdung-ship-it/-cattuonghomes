import { can, type AccessClaims } from '@home/auth';

/** A partner-portal account: it confirms its agent's fee lines instead of complaining about its own. */
export const agentOnly = (s: AccessClaims) => can(s, 'sale.agent') && !can(s, 'sale.view');
