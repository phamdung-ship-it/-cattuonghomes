import { pageFor } from '@/lib/current-session';
import { LookupScreen } from '../khach-hang/lookup-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <LookupScreen />;
}
