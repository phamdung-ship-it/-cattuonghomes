import { pageFor } from '@/lib/current-session';
import { TargetsScreen } from './targets-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <TargetsScreen />;
}
