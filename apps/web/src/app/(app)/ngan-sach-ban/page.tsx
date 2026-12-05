import { pageFor } from '@/lib/current-session';
import { BanBudgetScreen } from './ban-budget-screen';

export default async function Page() {
  await pageFor('sale.ban', 'sale.confirm', 'fin.view', 'fin.budget');
  return <BanBudgetScreen />;
}
