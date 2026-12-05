import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { BscScreen } from './bsc-screen';

export default async function Page() {
  const session = await pageFor();
  return <BscScreen canRun={can(session, 'ops.bsc')} canRate={can(session, 'ops.rating')} />;
}
