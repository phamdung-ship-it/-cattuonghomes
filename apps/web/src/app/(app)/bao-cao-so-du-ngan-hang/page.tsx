import { pageFor } from '@/lib/current-session';
import { BankBalanceReportScreen } from './bank-balance-report-screen';

export default async function Page() {
  await pageFor();
  return <BankBalanceReportScreen />;
}
