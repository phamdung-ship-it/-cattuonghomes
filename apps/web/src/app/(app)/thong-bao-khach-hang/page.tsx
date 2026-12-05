import { pageFor } from '@/lib/current-session';
import { CustomerNoticesScreen } from './customer-notices-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <CustomerNoticesScreen />;
}
