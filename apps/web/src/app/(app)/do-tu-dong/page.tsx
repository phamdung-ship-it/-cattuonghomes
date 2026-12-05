import { pageFor } from '@/lib/current-session';
import { AutomationScreen } from './automation-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <AutomationScreen />;
}
