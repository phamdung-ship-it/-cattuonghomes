import { pageFor } from '@/lib/current-session';
import { ComposeScreen } from './compose-screen';

export default async function Page() {
  await pageFor();
  return <ComposeScreen />;
}
