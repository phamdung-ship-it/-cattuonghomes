import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { FinanceReportsScreen } from './reports-screen';

export default async function Page() {
  const session = await pageFor('fin.view', 'fin.pay', 'fin.cash');
  return <FinanceReportsScreen canDraft={can(session, 'fin.pay', 'fin.cash')} />;
}
