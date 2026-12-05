import { pageFor } from '@/lib/current-session';
import { AlertsScreen } from './alerts-screen';

export default async function Page() {
  await pageFor('ic.view');
  return <AlertsScreen />;
}
