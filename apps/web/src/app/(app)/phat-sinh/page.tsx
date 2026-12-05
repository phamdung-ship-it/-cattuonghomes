import { pageFor } from '@/lib/current-session';
import { ChangesScreen } from './changes-screen';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <ChangesScreen />;
}
