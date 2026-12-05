import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { AlertsScreen } from './alerts-screen';

export default async function Page() {
  const session = await pageFor();
  return <AlertsScreen canRun={can(session, 'system.alerts')} />;
}
