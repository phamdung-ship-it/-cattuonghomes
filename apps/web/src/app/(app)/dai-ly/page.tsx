import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { AgentsScreen } from './agents-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <AgentsScreen canEdit={can(session, 'sale.agents')} canPay={can(session, 'fin.pay')} canBanFile={can(session, 'sale.agents', 'sale.deal')} />;
}
