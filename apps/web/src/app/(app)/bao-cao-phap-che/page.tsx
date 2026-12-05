import { pageFor } from '@/lib/current-session';
import { ReportsScreen } from './reports-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <ReportsScreen />;
}
