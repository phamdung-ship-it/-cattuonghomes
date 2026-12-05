import { pageFor } from '@/lib/current-session';
import { UpdatesScreen } from './updates-screen';

export default async function Page() {
  await pageFor();
  return <UpdatesScreen />;
}
