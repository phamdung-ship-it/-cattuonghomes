import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ContractsScreen } from '../hop-dong-ban/contracts-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <ContractsScreen group="lien-ke" canDeal={can(session, 'sale.deal')} canReceive={can(session, 'sale.receipts')} />;
}
