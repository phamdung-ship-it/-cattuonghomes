import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { BanCommissionsScreen } from './ban-commissions-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <BanCommissionsScreen canPrepare={can(session, 'sale.confirm')} />;
}
