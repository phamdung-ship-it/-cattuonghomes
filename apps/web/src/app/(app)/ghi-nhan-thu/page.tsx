import { pageFor } from '@/lib/current-session';
import { CashReceiptsScreen } from './cash-receipts-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.pay');
  return <CashReceiptsScreen />;
}
