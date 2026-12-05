import { pageFor } from '@/lib/current-session';
import { FilingScreen } from './filing-screen';

/** Every seat that owns a duty files its periods here, Pháp chế included for the duties it owns itself. */
export default async function Page() {
  await pageFor();
  return <FilingScreen />;
}
