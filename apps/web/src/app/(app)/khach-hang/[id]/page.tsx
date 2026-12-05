import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { CustomerView } from './customer-view';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await pageFor('sale.view');
  return <CustomerView id={(await params).id} canEdit={can(session, 'sale.crm')} />;
}
