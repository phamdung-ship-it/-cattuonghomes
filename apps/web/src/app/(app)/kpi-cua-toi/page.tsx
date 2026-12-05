import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MyKpiScreen } from './my-kpi-screen';

export default async function Page() {
  const session = await pageFor();
  return <MyKpiScreen me={session.sub} seats={session.positions ?? []} canRun={can(session, 'ops.bsc')} />;
}
