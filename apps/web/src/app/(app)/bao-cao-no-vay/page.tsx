import { pageFor } from '@/lib/current-session';
import { LoanDebtReportScreen } from './loan-debt-report-screen';

export default async function Page() {
  await pageFor();
  return <LoanDebtReportScreen />;
}
