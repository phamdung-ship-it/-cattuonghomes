import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { DrawingsScreen } from './drawings-screen';

export default async function Page() {
  const session = await pageFor();
  return <DrawingsScreen canEdit={can(session, 'pm.design')} />;
}
