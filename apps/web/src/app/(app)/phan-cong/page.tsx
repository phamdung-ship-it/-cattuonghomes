import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { AssignmentsScreen } from './assignments-screen';

export default async function Page() {
  const session = await pageFor();
  return <AssignmentsScreen canEdit={can(session, 'system.positions')} canFiling={can(session, 'pm.dossier.view') || can(session, 'pm.dossier')} />;
}
