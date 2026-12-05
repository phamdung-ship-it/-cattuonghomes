import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { BoardScreen } from './board-screen';

export default async function Page() {
  const session = await pageFor('sale.view', 'sale.agent');
  return <BoardScreen canBook={can(session, 'sale.deal', 'sale.agent')} canView={can(session, 'sale.view')} canLease={can(session, 'sale.lease')} />;
}
