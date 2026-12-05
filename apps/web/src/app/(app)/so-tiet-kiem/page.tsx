import { pageFor } from '@/lib/current-session';
import { SavingsScreen } from './savings-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash');
  return <SavingsScreen />;
}
