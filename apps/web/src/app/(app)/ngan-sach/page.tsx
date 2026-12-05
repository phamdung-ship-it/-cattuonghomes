import { pageFor } from '@/lib/current-session';
import { BudgetsScreen } from './budgets-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.budget');
  return <BudgetsScreen />;
}
