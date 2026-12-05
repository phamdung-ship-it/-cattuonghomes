import { pageFor } from '@/lib/current-session';
import { ReviewScreen } from './screen';

export default async function Page() {
  await pageFor('system.positions', 'system.positions.view');
  return <ReviewScreen />;
}
