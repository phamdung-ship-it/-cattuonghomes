import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { ApprovalsScreen } from './approvals-screen';

export default async function ApprovalsPage() {
  const session = await currentSession();
  return <ApprovalsScreen viewAll={!!session && can(session, 'approval.viewAll')} />;
}
