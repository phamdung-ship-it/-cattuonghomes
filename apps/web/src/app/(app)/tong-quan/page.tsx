import { pageFor } from '@/lib/current-session';
import { FrontScreen } from './front-screen';

export default async function Page() {
  await pageFor();
  return <FrontScreen />;
}
