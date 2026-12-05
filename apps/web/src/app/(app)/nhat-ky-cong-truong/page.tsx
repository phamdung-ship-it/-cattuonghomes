import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SiteLogScreen } from './site-log-screen';

export default async function Page() {
  const session = await pageFor();
  return <SiteLogScreen canLog={can(session, 'pm.site', 'pm.site.contractor')} canConfirm={can(session, 'pm.site.sign')} />;
}
