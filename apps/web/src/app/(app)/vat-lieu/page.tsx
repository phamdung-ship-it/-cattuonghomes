import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MaterialsScreen } from './materials-screen';

export default async function Page() {
  const session = await pageFor();
  return <MaterialsScreen me={session.sub} canRecord={can(session, 'pm.site')} canConfirm={can(session, 'pm.site.sign')} />;
}
