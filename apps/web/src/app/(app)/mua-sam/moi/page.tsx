import { pageFor } from '@/lib/current-session';
import { PurchaseForm } from './purchase-form';

export default async function Page() {
  await pageFor();
  return <PurchaseForm />;
}
