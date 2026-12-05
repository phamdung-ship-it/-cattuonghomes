import { pageFor } from '@/lib/current-session';
import { PlanMonthScreen } from '../ke-hoach-thu-thang/plan-month-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <PlanMonthScreen direction="OUT" />;
}
