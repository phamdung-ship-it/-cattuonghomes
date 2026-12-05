import { pageFor } from '@/lib/current-session';
import { RepairsScreen } from './repairs-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <RepairsScreen />;
}
