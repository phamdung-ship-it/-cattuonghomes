import { pageFor } from '@/lib/current-session';
import { StockScreen } from './stock-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <StockScreen />;
}
