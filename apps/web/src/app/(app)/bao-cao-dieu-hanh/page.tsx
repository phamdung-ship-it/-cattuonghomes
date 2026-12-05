import { pageFor } from '@/lib/current-session';
import { ExecReportScreen } from './exec-report-screen';

export default async function Page() {
  await pageFor('ops.meetings', 'ops.meetings.view');
  return <ExecReportScreen />;
}
