import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { SalePriceScreen } from './sale-price-screen';

export default async function Page() {
  const session = await currentSession();
  return <SalePriceScreen canEdit={!!session && can(session, 'pm.legal')} />;
}
