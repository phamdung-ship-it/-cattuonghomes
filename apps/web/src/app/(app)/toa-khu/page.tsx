import { pageFor } from '@/lib/current-session';
import { BuildingsScreen } from './buildings-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <BuildingsScreen />;
}
