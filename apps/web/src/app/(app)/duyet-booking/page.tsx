import { pageFor } from '@/lib/current-session';
import { DiscountApprovalsScreen } from './approvals-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <DiscountApprovalsScreen />;
}
