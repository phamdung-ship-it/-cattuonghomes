import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { RatingScreen } from './rating-screen';

export default async function Page() {
  const session = await pageFor();
  return <RatingScreen canRate={can(session, 'ops.rating')} canRun={can(session, 'ops.bsc')} />;
}
