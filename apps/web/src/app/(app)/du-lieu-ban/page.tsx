import { pageFor } from '@/lib/current-session';
import { BanDataScreen } from './ban-data-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <BanDataScreen />;
}
