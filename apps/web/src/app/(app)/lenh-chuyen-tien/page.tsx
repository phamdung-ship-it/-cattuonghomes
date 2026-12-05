import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { TransfersScreen } from './transfers-screen';

export default async function Page() {
  const session = await pageFor('fin.pay', 'fin.view');
  return <TransfersScreen canPay={can(session, 'fin.pay')} />;
}
