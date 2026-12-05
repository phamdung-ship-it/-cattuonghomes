import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PeriodsScreen } from './periods-screen';

/** Every seat that owns a duty files its periods here; Pháp chế sees and checks them all. */
export default async function Page() {
  const session = await pageFor();
  return <PeriodsScreen canCheck={can(session, 'legal.records')} />;
}
