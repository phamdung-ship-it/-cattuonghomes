import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { LoansTabs } from './loans-tabs';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <LoansTabs canEdit={can(session, 'sale.deal')} />;
}
