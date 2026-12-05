import { pageFor } from '@/lib/current-session';
import { ActionsScreen } from './actions-screen';

// Everyone tracks the recommendations owned by the seats they hold; the API decides which those are.
export default async function Page() {
  await pageFor();
  return <ActionsScreen />;
}
