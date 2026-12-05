import { pageFor } from '@/lib/current-session';
import { DashboardScreen } from './dashboard-screen';

export default async function Page() {
  await pageFor('sale.reports');
  return <DashboardScreen />;
}
