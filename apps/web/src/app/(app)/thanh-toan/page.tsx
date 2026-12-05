import { pageFor } from '@/lib/current-session';
import { PaymentsScreen } from './payments-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <PaymentsScreen />;
}
