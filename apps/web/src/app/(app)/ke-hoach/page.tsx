import { can } from '@home/auth';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/current-session';
import { PlanScreen } from './plan-screen';

/** Everyone signed in reads the plan; PMO-04 and PMO-01 edit it, PMO-01 freezes baselines. */
export default async function PlanPage() {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  return <PlanScreen canEdit={can(session, 'pm.plan.edit')} canBaseline={can(session, 'pm.plan.baseline')} />;
}
