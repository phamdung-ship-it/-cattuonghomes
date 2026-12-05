import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PayoutsScreen } from './payouts-screen';

export default async function Page() {
  const session = await pageFor('fin.pay', 'fin.view');
  return <PayoutsScreen canPay={can(session, 'fin.pay')} />;
}
