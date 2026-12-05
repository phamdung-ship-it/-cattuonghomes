import { pageFor } from '@/lib/current-session';
import { IssuedScreen } from './issued-screen';

export default async function Page() {
  await pageFor();
  return <IssuedScreen />;
}
