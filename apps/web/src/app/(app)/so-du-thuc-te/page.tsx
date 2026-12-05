import { pageFor } from '@/lib/current-session';
import { ActualBalancesScreen } from './actual-balances-screen';

export default async function Page() {
  await pageFor();
  return <ActualBalancesScreen />;
}
