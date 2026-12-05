import { pageFor } from '@/lib/current-session';
import { PlanMonthScreen } from './plan-month-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <PlanMonthScreen direction="IN" />;
}
