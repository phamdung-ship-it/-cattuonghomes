import { can } from '@home/auth';
import { currentSession } from '@/lib/current-session';
import { HolidaysScreen } from './holidays-screen';

/** Every signed-in person reads the days off; PMO-01 and PMO-04 keep them. */
export default async function Page() {
  const session = await currentSession();
  return <HolidaysScreen canEdit={!!session && can(session, 'catalog.holidays')} />;
}
