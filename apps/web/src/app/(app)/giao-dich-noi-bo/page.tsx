import { pageFor } from '@/lib/current-session';
import { IntercompanyScreen } from './intercompany-screen';

export default async function Page() {
  await pageFor('fin.view', 'fin.cash');
  return <IntercompanyScreen />;
}
