import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { LeaveScreen } from './leave-screen';

export default async function Page() {
  const session = await pageFor('ops.staff', 'ops.payroll.view', 'ops.staff.view');
  return <LeaveScreen canEdit={can(session, 'ops.staff')} />;
}
