import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CustomersScreen } from './customers-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <CustomersScreen canEdit={can(session, 'sale.crm')} />;
}
