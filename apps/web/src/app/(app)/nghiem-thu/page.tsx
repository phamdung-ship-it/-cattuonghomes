import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { InspectionsScreen } from './inspections-screen';

export default async function Page() {
  const session = await pageFor();
  return <InspectionsScreen canRequest={can(session, 'pm.site')} canSign={can(session, 'pm.site.sign')} canOverride={can(session, 'pm.gate.override')} />;
}
