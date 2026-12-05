import { pageFor } from '@/lib/current-session';
import { FinanceOverview } from './overview-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.pay', 'fin.budget');
  return <FinanceOverview />;
}
