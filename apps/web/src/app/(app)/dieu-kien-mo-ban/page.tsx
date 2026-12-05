import { pageFor } from '@/lib/current-session';
import { NoticesScreen } from './notices-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <NoticesScreen />;
}
