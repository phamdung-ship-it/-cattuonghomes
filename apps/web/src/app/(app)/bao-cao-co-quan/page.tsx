import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { StateReportsScreen } from './state-reports-screen';

export default async function Page() {
  const session = await pageFor('pm.progress.update', 'pm.report.approve', 'pm.progress.view', 'pm.report.view');
  return <StateReportsScreen canDraft={can(session, 'pm.progress.update')} canSign={can(session, 'pm.report.approve')} />;
}
