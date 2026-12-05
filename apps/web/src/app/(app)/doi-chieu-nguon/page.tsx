import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SourcesScreen } from './sources-screen';

export default async function Page() {
  const session = await pageFor();
  return <SourcesScreen canEdit={can(session, 'pm.plan.edit')} />;
}
