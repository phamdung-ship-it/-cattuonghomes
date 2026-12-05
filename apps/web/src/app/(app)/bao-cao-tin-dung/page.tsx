import { pageFor } from '@/lib/current-session';
import { CreditReportScreen } from './credit-report-screen';

export default async function Page() {
  await pageFor();
  return <CreditReportScreen />;
}
