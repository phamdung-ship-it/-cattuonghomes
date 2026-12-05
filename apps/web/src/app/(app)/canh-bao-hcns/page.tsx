import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { AlertsScreen } from './alerts-screen';

export default async function Page() {
  const session = await pageFor('ops.assets', 'ops.assets.view', 'ops.staff', 'ops.payroll', 'ops.payroll.view', 'ops.staff.view');
  return <AlertsScreen staff={can(session, 'ops.staff', 'ops.payroll.view')} />;
}
