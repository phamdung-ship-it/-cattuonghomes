import { pageFor } from '@/lib/current-session';
import { InsuranceScreen } from './insurance-screen';

export default async function Page() {
  await pageFor('ops.payroll', 'ops.payroll.view');
  return <InsuranceScreen />;
}
