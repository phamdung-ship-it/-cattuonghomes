import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { RefundsScreen } from './refunds-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <RefundsScreen canEdit={can(session, 'sale.deal', 'sale.receipts')} />;
}
