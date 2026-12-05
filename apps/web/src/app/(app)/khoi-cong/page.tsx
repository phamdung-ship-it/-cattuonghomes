import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { StartScreen } from './start-screen';

export default async function Page() {
  const session = await pageFor();
  return <StartScreen canPrepare={can(session, 'pm.start')} canOrder={can(session, 'pm.start.order')} approver={!!session.admin || session.positions.includes('HOME-BOD-01')} />;
}
