
import { pageFor } from '@/lib/current-session';
import { AppendicesScreen } from './appendices-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <AppendicesScreen />;
}
