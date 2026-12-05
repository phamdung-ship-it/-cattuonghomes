import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { SiteMachinesScreen } from './site-machines-screen';

/** Every signed-in person reads the catalogue; the layout has already sent everyone else to sign in. */
export default async function Page() {
  const session = await currentSession();
  return <SiteMachinesScreen canEdit={!!session && can(session, 'catalog.machines')} />;
}
