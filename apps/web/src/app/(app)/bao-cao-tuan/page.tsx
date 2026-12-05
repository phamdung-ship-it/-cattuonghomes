import { can } from '@home/auth';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/current-session';
import { ReportsScreen } from './reports-screen';

export default async function ReportsPage() {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  return <ReportsScreen selfId={session.sub} canApprove={can(session, 'pm.report.approve')} />;
}
