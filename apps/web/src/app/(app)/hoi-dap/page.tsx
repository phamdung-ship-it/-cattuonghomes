import { pageFor } from '@/lib/current-session';
import { AskScreen } from './ask-screen';

export default async function Page() {
  await pageFor();
  return <AskScreen />;
}
