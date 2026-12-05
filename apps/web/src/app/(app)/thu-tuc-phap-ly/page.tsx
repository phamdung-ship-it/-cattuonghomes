import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { ProceduresScreen } from './procedures-screen';

/** Everyone reads the library; the legal seats keep it current. */
export default async function Page() {
  const session = await currentSession();
  return <ProceduresScreen canEdit={!!session && can(session, 'pm.legal')} />;
}
