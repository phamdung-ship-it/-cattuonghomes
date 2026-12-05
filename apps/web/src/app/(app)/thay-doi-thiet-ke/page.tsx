import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { DesignChangesScreen } from './design-changes-screen';

export default async function Page() {
  const session = await pageFor();
  return <DesignChangesScreen me={session.sub} canEdit={can(session, 'pm.design')} canAppendix={can(session, 'pm.contracts')} canClassify={can(session, 'pm.plan.baseline')} />;
}
