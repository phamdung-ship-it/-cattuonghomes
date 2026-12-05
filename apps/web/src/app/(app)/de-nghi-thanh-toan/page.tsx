import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PaymentQueueScreen } from './payment-queue-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <PaymentQueueScreen canPay={can(session, 'pm.payments')} />;
}
