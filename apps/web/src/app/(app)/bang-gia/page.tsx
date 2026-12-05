import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { PricingScreen } from './pricing-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <PricingScreen canRules={can(session, 'sale.rules')} />;
}
