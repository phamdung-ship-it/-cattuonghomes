import { pageFor } from '@/lib/current-session';
import { BudgetBalanceScreen } from './budget-balance-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <BudgetBalanceScreen />;
}
