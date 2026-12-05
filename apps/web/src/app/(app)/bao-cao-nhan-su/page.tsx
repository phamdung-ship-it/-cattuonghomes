import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { HrOverview } from './hr-overview';

export default async function Page() {
  const session = await pageFor('ops.staff', 'ops.bsc', 'ops.payroll.view', 'ops.staff.view', 'ops.bsc.view');
  return <HrOverview canDraft={can(session, 'ops.staff')} />;
}
