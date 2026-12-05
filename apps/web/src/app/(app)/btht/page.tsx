import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CompensationScreen } from './compensation-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <CompensationScreen canEdit={can(session, 'pm.payments')} />;
}
