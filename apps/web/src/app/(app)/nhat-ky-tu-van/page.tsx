import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { ContactLogScreen } from './contact-log-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <ContactLogScreen canLog={can(session, 'sale.crm', 'sale.agent')} />;
}
