import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { AccountsScreen } from './accounts-screen';

export default async function AccountsPage() {
  const session = await pageFor('system.accounts', 'system.accounts.view');
  return <AccountsScreen canEdit={can(session, 'system.accounts')} selfId={session.sub} isAdmin={session.admin} />;
}
