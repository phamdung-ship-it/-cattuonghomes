import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PositionsScreen } from './positions-screen';

export default async function PositionsPage() {
  const session = await pageFor('system.positions', 'system.positions.view');
  return <PositionsScreen canEdit={can(session, 'system.positions')} />;
}
