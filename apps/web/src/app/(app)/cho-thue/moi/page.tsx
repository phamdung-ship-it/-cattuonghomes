import { pageFor } from '@/lib/current-session';
import { LeaseForm } from '../lease-form';

export default async function Page() {
  await pageFor('sale.lease');
  return <LeaseForm />;
}
