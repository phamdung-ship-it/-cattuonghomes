import { pageFor } from '@/lib/current-session';
import { CostControlScreen } from '../cost-control-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <CostControlScreen />;
}
