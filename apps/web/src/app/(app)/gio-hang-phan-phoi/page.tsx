import { pageFor } from '@/lib/current-session';
import { AllocationsScreen } from './allocations-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <AllocationsScreen />;
}
