
import { pageFor } from '@/lib/current-session';
import { SigningScreen } from './signing-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <SigningScreen />;
}
