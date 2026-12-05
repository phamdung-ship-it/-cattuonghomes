import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { KpiSetScreen } from './kpi-set-screen';

export default async function Page() {
  const session = await pageFor();
  return <KpiSetScreen canEdit={can(session, 'ops.bsc')} />;
}
