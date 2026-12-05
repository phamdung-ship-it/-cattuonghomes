import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { NoxhScreen } from './noxh-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <NoxhScreen canEdit={can(session, 'sale.deal')} />;
}
