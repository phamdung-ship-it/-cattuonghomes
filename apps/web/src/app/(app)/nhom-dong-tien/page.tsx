import { pageFor } from '@/lib/current-session';
import { CashGroupsScreen } from './cash-groups-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <CashGroupsScreen />;
}
