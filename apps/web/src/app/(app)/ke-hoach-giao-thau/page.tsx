import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PlanScreen } from './plan-screen';

export default async function Page() {
  const session = await pageFor('pm.contracts.view');
  return <PlanScreen canEdit={can(session, 'pm.contracts')} canPay={can(session, 'pm.payments')} />;
}
