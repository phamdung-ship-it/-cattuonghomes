import { pageFor } from '@/lib/current-session';
import { SalesDayScreen } from './sales-day-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <SalesDayScreen name={session.name} />;
}
