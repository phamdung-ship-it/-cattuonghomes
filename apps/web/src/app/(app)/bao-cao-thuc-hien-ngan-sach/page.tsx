import { pageFor } from '@/lib/current-session';
import { BudgetExecutionScreen } from './budget-execution-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <BudgetExecutionScreen />;
}
