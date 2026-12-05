import { pageFor } from '@/lib/current-session';
import { CashScreen } from './cash-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash');
  return <CashScreen />;
}
