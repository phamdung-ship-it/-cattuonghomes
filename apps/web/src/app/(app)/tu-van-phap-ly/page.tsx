import { pageFor } from '@/lib/current-session';
import { AdviceScreen } from './advice-screen';

/** Anyone may ask Pháp chế; the API shows each person their own requests, Pháp chế all of them. */
export default async function Page() {
  await pageFor();
  return <AdviceScreen />;
}
