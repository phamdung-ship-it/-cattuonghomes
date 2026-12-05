import { pageFor } from '@/lib/current-session';
import { LeasesScreen } from './leases-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <LeasesScreen />;
}
