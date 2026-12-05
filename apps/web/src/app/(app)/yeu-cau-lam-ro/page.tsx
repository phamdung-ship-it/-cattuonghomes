import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { RfisScreen } from './rfis-screen';

export default async function Page() {
  const session = await pageFor();
  return <RfisScreen me={session.sub} canAsk={can(session, 'pm.site', 'pm.design')} canAnswer={can(session, 'pm.design')} />;
}
