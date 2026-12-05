import { pageFor } from '@/lib/current-session';
import { ControlReportScreen } from './report-screen';

export default async function Page() {
  await pageFor('ic.view');
  return <ControlReportScreen />;
}
