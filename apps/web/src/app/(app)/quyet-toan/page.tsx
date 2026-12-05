import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SettlementsScreen } from './settlements-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view', 'fin.view');
  return <SettlementsScreen canEdit={can(session, 'pm.contracts')} canProject={can(session, 'pm.contracts', 'fin.budget')} />;
}
