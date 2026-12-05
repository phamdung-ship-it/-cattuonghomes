import { pageFor } from '@/lib/current-session';
import { RatesScreen } from './rates-screen';

export default async function Page() {
  await pageFor('ops.payroll', 'ops.payroll.view');
  return <RatesScreen />;
}
