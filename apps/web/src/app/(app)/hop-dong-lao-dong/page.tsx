import { pageFor } from '@/lib/current-session';
import { ContractsScreen } from './contracts-screen';

export default async function Page() {
  await pageFor('ops.staff', 'ops.payroll.view', 'ops.staff.view');
  return <ContractsScreen />;
}
