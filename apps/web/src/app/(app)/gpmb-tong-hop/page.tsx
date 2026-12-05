import { pageFor } from '@/lib/current-session';
import { ClearanceScreen } from './screen';

export default async function Page() {
  await pageFor('pm.legal', 'pm.contracts.view', 'fin.view', 'pm.legal.view');
  return <ClearanceScreen />;
}
