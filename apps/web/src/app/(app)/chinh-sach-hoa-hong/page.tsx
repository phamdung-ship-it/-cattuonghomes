import { pageFor } from '@/lib/current-session';
import { CommissionPoliciesScreen } from './policies-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <CommissionPoliciesScreen />;
}
