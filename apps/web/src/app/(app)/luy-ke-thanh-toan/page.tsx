import { pageFor } from '@/lib/current-session';
import { CumulativeScreen } from './cumulative-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <CumulativeScreen />;
}
