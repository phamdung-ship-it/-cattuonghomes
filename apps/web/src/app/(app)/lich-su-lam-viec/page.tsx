import { pageFor } from '@/lib/current-session';
import { WorkHistory } from './work-history';

export default async function Page() {
  await pageFor('ops.staff', 'ops.payroll.view', 'ops.staff.view');
  return <WorkHistory />;
}
