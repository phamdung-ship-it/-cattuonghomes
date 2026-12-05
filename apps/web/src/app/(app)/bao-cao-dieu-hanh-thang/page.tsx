import { pageFor } from '@/lib/current-session';
import { SalesReportScreen } from '../bao-cao-ban-hang/report-screen';

export default async function Page() {
  await pageFor('sale.reports');
  return <SalesReportScreen month />;
}
