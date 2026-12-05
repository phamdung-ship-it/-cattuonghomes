import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ScheduleScreen } from './schedule-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <ScheduleScreen canReceive={can(session, 'sale.receipts')} canPlan={can(session, 'sale.receipts', 'sale.deal')} />;
}
