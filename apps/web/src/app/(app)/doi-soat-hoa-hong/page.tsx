import { pageFor } from '@/lib/current-session';
import { CommissionEntriesScreen } from './commission-entries-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <CommissionEntriesScreen />;
}
