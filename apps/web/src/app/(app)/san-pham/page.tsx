import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ProductsScreen } from './products-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <ProductsScreen canEdit={can(session, 'sale.products')} canBook={can(session, 'sale.deal')} canLease={can(session, 'sale.lease')} />;
}
