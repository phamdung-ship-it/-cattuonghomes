import { pageFor } from '@/lib/current-session';
import { MattersScreen } from './matters-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <MattersScreen />;
}
