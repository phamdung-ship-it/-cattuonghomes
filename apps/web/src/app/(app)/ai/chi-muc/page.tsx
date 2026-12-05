import { pageFor } from '@/lib/current-session';
import { IndexScreen } from './index-screen';

export default async function Page() {
  await pageFor('system.ai');
  return <IndexScreen />;
}
