import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { DelegationsScreen } from './delegations-screen';

export default async function DelegationsPage() {
  const session = await pageFor('system.delegations', 'system.delegations.view');
  return <DelegationsScreen canEdit={can(session, 'system.delegations')} />;
}
