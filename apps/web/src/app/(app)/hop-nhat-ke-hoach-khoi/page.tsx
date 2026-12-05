import { pageFor } from '@/lib/current-session';
import { ConsolidationScreen } from './consolidation-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash', 'fin.budget');
  return <ConsolidationScreen scope="BLOCK" />;
}
