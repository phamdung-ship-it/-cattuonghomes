import { pageFor } from '@/lib/current-session';
import { BudgetSummaryScreen } from './budget-summary-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <BudgetSummaryScreen />;
}
