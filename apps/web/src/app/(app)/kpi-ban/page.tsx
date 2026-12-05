import { pageFor } from '@/lib/current-session';
import { BanKpiScreen } from './ban-kpi-screen';

export default async function Page() {
  await pageFor('sale.ban', 'sale.confirm');
  return <BanKpiScreen />;
}
