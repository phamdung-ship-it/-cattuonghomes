import { pageFor } from '@/lib/current-session';
import { DailyReportScreen } from './daily-report-screen';

export default async function Page() {
  await pageFor();
  return <DailyReportScreen />;
}
