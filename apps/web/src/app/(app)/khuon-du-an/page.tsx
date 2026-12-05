import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { TemplatesScreen } from './templates-screen';

/** Every signed-in person reads the templates; the layout has already sent everyone else to sign in. */
export default async function Page() {
  const session = await currentSession();
  return <TemplatesScreen canEdit={!!session && can(session, 'catalog.projects')} />;
}
