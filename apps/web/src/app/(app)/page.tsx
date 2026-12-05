import { can } from '@home/auth';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/current-session';
import { modulesFor } from '@/lib/modules';
import { HomeScreen } from './home-screen';

/** The landing page after sign-in: one's own work first, then the Khối, then a way into each subsystem. */
export default async function Home() {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  return <HomeScreen name={session.name} hasSeat={session.positions.length > 0} finance={can(session, 'fin.view', 'fin.pay', 'fin.budget')} perms={session.perms ?? []} admin={session.admin} modules={modulesFor(session)} />;
}
