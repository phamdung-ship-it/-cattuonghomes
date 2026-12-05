import { pageFor } from '@/lib/current-session';
import { LoanTxScreen } from './transactions-screen';

export default async function Page() {
  await pageFor();
  return <LoanTxScreen />;
}
