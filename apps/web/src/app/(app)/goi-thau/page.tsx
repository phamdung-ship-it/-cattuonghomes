import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { LotsScreen } from './lots-screen';

/** Every signed-in person reads the project's lots; the layout has already sent everyone else to sign in. */
export default async function Page() {
  const session = await currentSession();
  return <LotsScreen canEdit={!!session && can(session, 'catalog.packages')} />;
}
