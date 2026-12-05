import { pageFor } from '@/lib/current-session';
import { ComplianceScreen } from './compliance-screen';

export default async function Page() {
  await pageFor('ops.staff', 'ops.payroll', 'ops.payroll.view', 'ops.staff.view');
  return <ComplianceScreen />;
}
