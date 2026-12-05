import { pageFor } from '@/lib/current-session';
import { RiskCardsScreen } from './risk-cards-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <RiskCardsScreen />;
}
