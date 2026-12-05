import { pageFor } from '@/lib/current-session';
import { AdjustmentsScreen } from './adjustments-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <AdjustmentsScreen />;
}
