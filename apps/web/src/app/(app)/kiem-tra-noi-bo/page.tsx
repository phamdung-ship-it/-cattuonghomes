import { pageFor } from '@/lib/current-session';
import { ChecksScreen } from './checks-screen';

export default async function Page() {
  await pageFor('ic.view');
  return <ChecksScreen />;
}
