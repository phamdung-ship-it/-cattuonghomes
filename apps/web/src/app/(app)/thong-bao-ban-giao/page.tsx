import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { HandoverNoticesScreen } from './notices-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <HandoverNoticesScreen canEdit={can(session, 'sale.care')} />;
}
