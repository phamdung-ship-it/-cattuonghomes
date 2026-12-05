import { pageFor } from '@/lib/current-session';
import { BulletinsScreen } from './bulletins-screen';

export default async function Page() {
  await pageFor();
  return <BulletinsScreen />;
}
