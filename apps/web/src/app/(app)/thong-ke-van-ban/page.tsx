import { pageFor } from '@/lib/current-session';
import { StatsScreen } from './stats-screen';

export default async function Page() {
  await pageFor('legal.view', 'ops.letters', 'ops.letters.view');
  return <StatsScreen />;
}
