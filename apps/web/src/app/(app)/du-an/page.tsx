import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { KhoiScreen } from './khoi-screen';

/** Every signed-in person reads the Khối overview; the layout has already sent everyone else to sign in. */
export default async function Page() {
  const session = await currentSession();
  return <KhoiScreen canEdit={!!session && can(session, 'catalog.projects')} />;
}
