import { pageFor } from '@/lib/current-session';
import { DebtsScreen } from './debts-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.pay');
  return <DebtsScreen />;
}
