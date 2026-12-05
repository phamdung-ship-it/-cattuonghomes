import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { RatingsScreen } from './ratings-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <RatingsScreen canConfirm={can(session, 'pm.contracts')} />;
}
