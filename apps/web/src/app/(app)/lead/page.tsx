import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { LeadsScreen } from './leads-screen';

export default async function Page() {
  const session = await pageFor('sale.view', 'sale.agent');
  return <LeadsScreen canEdit={can(session, 'sale.crm', 'sale.agent')} agent={!can(session, 'sale.view')} canScreen={can(session, 'sale.marketing')} canLift={can(session, 'sale.ban')} />;
}
