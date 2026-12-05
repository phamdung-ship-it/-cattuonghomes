import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MarketingBanScreen } from './marketing-ban-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <MarketingBanScreen canMarketing={can(session, 'sale.marketing')} canBan={can(session, 'sale.ban')} />;
}
