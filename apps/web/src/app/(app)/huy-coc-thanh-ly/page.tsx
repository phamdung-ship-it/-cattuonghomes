import { pageFor } from '@/lib/current-session';
import { TerminationsScreen } from './terminations-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <TerminationsScreen />;
}
