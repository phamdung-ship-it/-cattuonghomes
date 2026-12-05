import { pageFor } from '@/lib/current-session';
import { CostAlertsScreen } from './cost-alerts-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <CostAlertsScreen />;
}
