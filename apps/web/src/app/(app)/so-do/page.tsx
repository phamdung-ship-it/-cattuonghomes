import { pageFor } from '@/lib/current-session';
import { TitlesScreen } from './titles-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <TitlesScreen />;
}
