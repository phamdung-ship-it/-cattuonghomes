import { can } from '@home/auth';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/current-session';
import { ReportScreen } from './report-screen';

export default async function ReportPage({ params }: { params: Promise<{ project: string; week: string }> }) {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  const { project, week } = await params;
  return <ReportScreen project={project} week={week} selfId={session.sub} canUpdate={can(session, 'pm.progress.update')} canApprove={can(session, 'pm.report.approve')} />;
}
