import { pageFor } from '@/lib/current-session';
import { CostOfSalesScreen } from './cost-of-sales-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.budget');
  return <CostOfSalesScreen />;
}
