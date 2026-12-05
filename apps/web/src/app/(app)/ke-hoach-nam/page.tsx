import { pageFor } from '@/lib/current-session';
import { AnnualPlansScreen } from './annual-plans-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <AnnualPlansScreen />;
}
