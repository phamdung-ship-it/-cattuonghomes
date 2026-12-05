import { pageFor } from '@/lib/current-session';
import { MinutesScreen } from './minutes-screen';

export default async function Page() {
  await pageFor();
  return <MinutesScreen />;
}
