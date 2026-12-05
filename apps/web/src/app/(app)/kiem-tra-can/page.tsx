import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { UnitChecksScreen } from './unit-checks-screen';

export default async function Page() {
  const session = await pageFor();
  return <UnitChecksScreen canCheck={can(session, 'pm.site')} />;
}
