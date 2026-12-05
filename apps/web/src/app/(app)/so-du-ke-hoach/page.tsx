import { pageFor } from '@/lib/current-session';
import { PlanOpeningsScreen } from './plan-openings-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <PlanOpeningsScreen />;
}
