import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { HandoversScreen } from './handovers-screen';

export default async function Page() {
  const session = await pageFor('pm.legal', 'pm.dossier.view', 'pm.legal.view');
  return <HandoversScreen canEdit={can(session, 'pm.legal')} />;
}
