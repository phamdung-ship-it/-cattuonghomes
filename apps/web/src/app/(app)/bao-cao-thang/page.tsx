import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MonthlyReportScreen } from './monthly-report-screen';

export default async function Page() {
  const session = await pageFor();
  return <MonthlyReportScreen canPublish={can(session, 'pm.report.approve')} canWrite={can(session, 'pm.report.approve', 'pm.progress.update')} />;
}
