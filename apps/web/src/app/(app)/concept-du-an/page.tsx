import { can } from '@home/auth';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/current-session';
import { ConceptScreen } from './concept-screen';

/** MN-05 of the Khối's QLDA menu: the frozen versions of the plan, read by everyone; PMO-01 freezes one. */
export default async function ConceptPage() {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  return <ConceptScreen canBaseline={can(session, 'pm.plan.baseline')} />;
}
