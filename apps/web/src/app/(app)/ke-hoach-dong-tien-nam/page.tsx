import { pageFor } from '@/lib/current-session';
import { YearPlanScreen } from './year-plan-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <YearPlanScreen />;
}
