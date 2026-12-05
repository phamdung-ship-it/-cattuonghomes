import { pageFor } from '@/lib/current-session';
import { PlanScreen } from './plan-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <PlanScreen />;
}
