import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CollectPlanScreen } from './collect-plan-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <CollectPlanScreen canEdit={can(session, 'sale.receipts', 'sale.deal')} />;
}
