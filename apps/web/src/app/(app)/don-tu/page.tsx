import { pageFor } from '@/lib/current-session';
import { RequestsScreen } from './requests-screen';

export default async function Page() {
  await pageFor('ops.payroll', 'ops.payroll.view', 'ops.staff', 'ops.staff.view');
  return <RequestsScreen />;
}
