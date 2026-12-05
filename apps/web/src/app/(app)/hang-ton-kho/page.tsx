import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { StockScreen } from './stock-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <StockScreen canLoad={can(session, 'sale.products')} />;
}
