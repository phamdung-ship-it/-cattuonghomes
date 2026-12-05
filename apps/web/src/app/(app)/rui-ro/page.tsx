import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { RisksScreen } from './risks-screen';

export default async function Page() {
  const session = await pageFor();
  return <RisksScreen canEdit={can(session, 'pm.risks')} />;
}
