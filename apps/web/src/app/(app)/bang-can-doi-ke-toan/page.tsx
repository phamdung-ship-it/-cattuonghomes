import { pageFor } from '@/lib/current-session';
import { BalanceSheetsScreen } from './balance-sheets-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <BalanceSheetsScreen />;
}
