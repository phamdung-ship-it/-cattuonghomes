import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ConstructionPlanScreen } from './construction-plan-screen';

/** MN-33 of the Khối's QLDA menu: everyone signed in reads the construction lines; PMO-01/04 edit them, site staff record % done. */
export default async function ConstructionPlanPage() {
  const session = await pageFor();
  return <ConstructionPlanScreen canEdit={can(session, 'pm.plan.edit')} canUpdate={can(session, 'pm.progress.update')} />;
}
