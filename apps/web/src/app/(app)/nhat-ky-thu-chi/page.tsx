import { pageFor } from '@/lib/current-session';
import { CashJournalScreen } from './cash-journal-screen';

export default async function Page() {
  await pageFor();
  return <CashJournalScreen />;
}
