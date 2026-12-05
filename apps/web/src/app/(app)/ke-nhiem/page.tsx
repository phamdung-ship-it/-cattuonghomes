import { pageFor } from '@/lib/current-session';
import { SuccessionScreen } from './succession-screen';

export default async function Page() {
  await pageFor('ops.rating', 'ops.bsc', 'ops.bsc.view');
  return <SuccessionScreen />;
}
