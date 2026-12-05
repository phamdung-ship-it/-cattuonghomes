import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ReceiptsScreen } from './receipts-screen';

export default async function Page() {
  const session = await pageFor('sale.receipts', 'sale.view');
  return <ReceiptsScreen canEdit={can(session, 'sale.receipts')} />;
}
