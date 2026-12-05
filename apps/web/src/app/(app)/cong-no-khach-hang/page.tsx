import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ReceivablesScreen } from './receivables-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <ReceivablesScreen canLoad={can(session, 'sale.products')} />;
}
