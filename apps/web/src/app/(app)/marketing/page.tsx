import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MarketingScreen } from './marketing-screen';

export default async function Page() {
  const session = await pageFor('sale.view', 'sale.launch');
  return <MarketingScreen canEdit={can(session, 'sale.marketing')} canCheck={can(session, 'sale.launch')} />;
}
