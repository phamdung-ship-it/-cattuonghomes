import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { SafetyScreen } from './safety-screen';

export default async function Page() {
  const session = await pageFor();
  return <SafetyScreen canRecord={can(session, 'pm.site')} canStop={can(session, 'pm.site.sign')} />;
}
