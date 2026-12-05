import { pageFor } from '@/lib/current-session';
import { BanReportScreen } from './ban-report-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <BanReportScreen />;
}
